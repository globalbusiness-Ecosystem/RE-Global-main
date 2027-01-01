import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { isAdminRequest } from '@/lib/admin-guard';
import { parsePropertyInput, STATUSES } from '@/lib/admin-property';
import { logAdmin } from '@/lib/admin-audit';
import { hasBuyerRecords, OWNERSHIP_RECORDS } from '@/lib/listing-records-server';
import { totalSharesOf } from '@/lib/share-rules';
import { MIN_SHARES } from '@/lib/partner-listing';
import { SECTIONS, type Section } from '@/lib/property-control';
import { isInstalmentProject, moveListing, syncProjectFromListing, syncProjectToggle } from '@/lib/property-control-server';
import { unitMayShow } from '@/lib/projects-server';

export const dynamic = 'force-dynamic';

const bad = (error: string) => NextResponse.json({ ok: false, error }, { status: 400 });
const unauthorized = () => NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
const serverError = () => NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
const validId = (id: string) => /^[A-Za-z0-9_-]{1,128}$/.test(id);

const iso = (v: any): string | null => v?.toDate?.().toISOString() ?? null;

// All listings (including hidden ones) for the admin panel.
export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  try {
    const snap = await adminDb.collection('properties').get();
    const properties = snap.docs
      .map((d) => {
        const data = d.data();
        return { id: d.id, ...data, createdAt: iso(data.createdAt), updatedAt: iso(data.updatedAt) };
      })
      .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    return NextResponse.json({ ok: true, properties }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[admin/properties] list error:', err);
    return serverError();
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  const b = await req.json().catch(() => null);
  const parsed = parsePropertyInput(b);
  if (!parsed.ok) return bad(parsed.error);

  try {
    // useProperties() orders by createdAt, so a listing without it never shows up.
    const ref = await adminDb
      .collection('properties')
      .add({ ...parsed.doc, createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
    await logAdmin('property.create', { id: ref.id, title: parsed.doc.title });
    return NextResponse.json({ ok: true, id: ref.id });
  } catch (err) {
    console.error('[admin/properties] add error:', err);
    return serverError();
  }
}

// Two shapes:
//   { patch: { hidden?, featured?, status? } }  -> quick toggles (hidden freezes it: off the site and not payable)
//   { move: section }                          -> move to another section
//   { ...fullPropertyFields }                    -> full edit (replaces the listing, keeps createdAt)
export async function PATCH(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  const id = req.nextUrl.searchParams.get('id') ?? '';
  if (!validId(id)) return bad('Invalid id');
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== 'object') return bad('Invalid request');

  const ref = adminDb.collection('properties').doc(id);
  try {
    if (b.move !== undefined) {
      if (!SECTIONS.includes(b.move as Section)) return bad('Invalid section');
      const moved = await moveListing(id, b.move as Section);
      if (!moved.ok) return NextResponse.json({ ok: false, error: moved.error }, { status: moved.status });
      await logAdmin('property.move', { id, section: b.move });
      return NextResponse.json({ ok: true });
    }
    if (b.patch && typeof b.patch === 'object') {
      const update: Record<string, unknown> = {};
      if (typeof b.patch.hidden === 'boolean') update.hidden = b.patch.hidden;
      if (typeof b.patch.featured === 'boolean') update.featured = b.patch.featured;
      if (b.patch.status !== undefined) {
        if (!STATUSES.includes(b.patch.status)) return bad('Invalid status');
        update.status = b.patch.status;
      }
      if (Object.keys(update).length === 0) return bad('Nothing to update');
      // 'admin' marks a freeze by the team, so reinstating a partner does not undo it.
      if (update.hidden === false && (await isInstalmentProject(id))) return bad('instalment_project');
      if (update.hidden === false && !(await unitMayShow(id))) return bad('project_unpublished');
      const refused = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return 'not_found';
        // A property a buyer owns on record cannot be put back on sale.
        if (update.status !== undefined && update.status !== 'sold' && snap.data()?.status === 'sold' && (await hasBuyerRecords(tx, id, OWNERSHIP_RECORDS))) return 'has_sales';
        tx.update(ref, { ...update, ...(update.hidden === true ? { hiddenBy: 'admin' } : {}), updatedAt: Timestamp.now() });
        return null;
      });
      if (refused === 'not_found') return NextResponse.json({ ok: false, error: 'Not found' }, { status: 404 });
      if (refused) return bad(refused);
      await syncProjectToggle(id, update);
      await logAdmin('property.toggle', { id, ...update });
      return NextResponse.json({ ok: true });
    }

    const parsed = parsePropertyInput(b);
    if (!parsed.ok) return bad(parsed.error);
    if (await isInstalmentProject(id)) return bad('instalment_project');
    if (parsed.doc.hidden !== true && !(await unitMayShow(id))) return bad('project_unpublished');
    // Read and write in one transaction: a purchase that lands meanwhile makes this run again instead of being written over.
    const result = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return { error: 'not_found' as const };
      const createdAt = snap.data()?.createdAt ?? Timestamp.now();
      // Keep the sale record (set by a completed purchase) when the admin edits the listing.
      const prev = (snap.data() ?? {}) as Record<string, unknown>;
      const keep: Record<string, unknown> = {};
      for (const k of ['soldTo', 'soldAt', 'soldPaymentId', 'sharesSold', 'partner', 'brochureUrl', 'videoUrl', 'projectId', 'unitCode', 'unitType', 'unitSubtype', 'building', 'floorCode', 'floor', 'unitNumber', 'featuredByProject', 'ownImages', 'ownPlans']) if (prev[k] !== undefined) keep[k] = prev[k];
      // A save that does not mention the flag (an old client) must not erase it.
      if (b.shariah === undefined && prev.shariah === true) keep.shariah = true;
      const shariahNow = (keep.shariah ?? parsed.doc.shariah) === true;
      const shariahChange = shariahNow !== (prev.shariah === true) ? { shariah: shariahNow } : {};
      // An old client that does not know these fields must not erase them.
      for (const k of ['installments', 'customUrl'] as const) if (b[k] === undefined && prev[k] !== undefined) keep[k] = prev[k];
      const sharesSold = Number(prev.sharesSold) || 0;
      if (prev.unitCode !== undefined) {
        keep.areaSqm = parsed.doc.area; // a unit's area is one number
        if (parsed.doc.type === 'tokenized' && !(Number(parsed.doc.totalShares) >= MIN_SHARES)) return { error: 'shares_required' };
        keep.tokenized = parsed.doc.type === 'tokenized'; // the section of a unit decides it
        // Photos or plans changed on this unit stay when the project updates its units.
        const differs = (k: 'image' | 'images' | 'installments', empty: unknown) => JSON.stringify(parsed.doc[k] ?? empty) !== JSON.stringify(prev[k] ?? empty);
        if (differs('image', '') || differs('images', [])) keep.ownImages = true;
        if (differs('installments', [])) keep.ownPlans = true;
      }
      if ((prev.status === 'sold' || sharesSold > 0) && parsed.doc.type !== prev.type) return { error: 'has_sales' };
      // Each investor's part of the property is their shares out of the total, so the total is fixed by the first sale.
      if (sharesSold > 0 && (Number(parsed.doc.totalShares) || 0) !== totalSharesOf(prev)) {
        return { error: `The number of shares cannot change: ${sharesSold} shares are already sold` };
      }
      if (prev.status === 'sold' && parsed.doc.status !== 'sold' && (await hasBuyerRecords(tx, id, OWNERSHIP_RECORDS))) return { error: 'has_sales' };
      // Why it was hidden is remembered while it stays hidden, so reinstating a partner still works.
      if (parsed.doc.hidden === true) keep.hiddenBy = prev.hidden === true ? (prev.hiddenBy ?? 'admin') : 'admin';
      const saved: Record<string, unknown> = { ...parsed.doc, ...keep };
      tx.set(ref, { ...saved, createdAt, updatedAt: Timestamp.now() });
      // The values that change what a buyer pays or owns are logged, old and new.
      const changes = ['price', 'currency', 'payAmountPi', 'totalShares', 'status', 'type']
        .filter((k) => (prev[k] ?? null) !== (saved[k] ?? null))
        .map((k) => `${k}: ${prev[k] ?? '-'} → ${saved[k] ?? '-'}`);
      return { error: null, saved, prev, shariahChange, changes };
    });
    if (result.error === 'not_found') return NextResponse.json({ ok: false, error: 'Not found' }, { status: 404 });
    if (result.error !== null) return bad(result.error);
    const { saved, prev, shariahChange, changes } = result;
    await syncProjectFromListing(id, saved, prev.hidden === true);
    await logAdmin('property.edit', { id, title: parsed.doc.title, ...shariahChange, ...(changes.length ? { changes: changes.join(', ') } : {}) });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[admin/properties] update error:', err);
    return serverError();
  }
}

export async function DELETE(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  const id = req.nextUrl.searchParams.get('id') ?? '';
  if (!validId(id)) return bad('Invalid id');
  try {
    const ref = adminDb.collection('properties').doc(id);
    // A listing somebody bought or booked stays on file: hide it instead. Deleting it would orphan their records,
    // and publishing it again would offer the same shares a second time.
    const sold = await adminDb.runTransaction(async (tx) => {
      const d = (await tx.get(ref)).data();
      if (Number(d?.sharesSold) > 0 || (await hasBuyerRecords(tx, id))) return true;
      tx.delete(ref);
      return false;
    });
    if (sold) return bad('delete_has_sales');
    await logAdmin('property.delete', { id });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[admin/properties] delete error:', err);
    return serverError();
  }
}
