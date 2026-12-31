import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { PROJECT_STATUSES, type ProjectStatus } from '@/lib/partner-projects';
import { projectView } from '@/lib/partner-projects-server';
import { parsePropertyInput } from '@/lib/admin-property';
import { projectPatchFrom, typeOfSection } from '@/lib/property-control';
import { changePartnerProject } from '@/lib/property-control-server';
import { translateListing, type ListingTranslations } from '@/lib/listing-translate-server';
import { COUNTRIES } from '@/lib/legal-profiles';
import { MAX_PARTNER_SHARES, MIN_SHARES, buildListing, hidePatch, isListingSection, isSection, listingIdFor } from '@/lib/partner-listing';

export const dynamic = 'force-dynamic';
export const maxDuration = 120; // publishing translates the text first
const LANGUAGES = ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh'] as const;
const sourceText = (d: any) => ({
  title: String(d.title ?? ''),
  location: [d.address, d.city, COUNTRIES[d.country as keyof typeof COUNTRIES]?.en].filter(Boolean).join(', '),
  description: String(d.description ?? ''),
});

// Translated outside the transaction. A failure never blocks publishing: the listing then shows the partner's own text.
async function translationsFor(d: any): Promise<ListingTranslations | null> {
  try {
    const t = await translateListing(sourceText(d), LANGUAGES, { timeout: 90_000 });
    return Object.keys(t).length ? t : null;
  } catch (err) {
    console.error('[admin/partner-projects] translation failed:', err);
    return null;
  }
}
const unauthorized = () => NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
const NEXT: Record<string, { from: ProjectStatus[]; to: ProjectStatus }> = {
  approve: { from: ['pending'], to: 'approved' },
  request_info: { from: ['pending'], to: 'needs_info' },
  reject: { from: ['pending'], to: 'rejected' },
  hide: { from: ['approved'], to: 'hidden' },
  restore: { from: ['hidden'], to: 'approved' },
};

// ?status=pending|approved|rejected|hidden|draft (all when empty): the partners' projects with counts, newest first.
export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  const draft = req.nextUrl.searchParams.get('draft') ?? '';
  if (draft) return editDraft(draft);
  const status = req.nextUrl.searchParams.get('status') ?? '';
  try {
    const s = await adminDb.collection('partnerProjects').limit(500).get();
    const all = s.docs.map((d: any) => projectView(d.id, d.data()));
    const counts = Object.fromEntries(PROJECT_STATUSES.map((k) => [k, all.filter((p: any) => p.status === k).length]));
    const list = (PROJECT_STATUSES as readonly string[]).includes(status) ? all.filter((p: any) => p.status === status) : all;
    list.sort((a: any, b: any) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    return NextResponse.json({ ok: true, counts, projects: list }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[admin/partner-projects] list error:', err);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}

// ?draft=id: the project in the shape of the admin's property form, for the full edit.
async function editDraft(id: string) {
  if (id.includes('/')) return NextResponse.json({ ok: false, error: 'Bad request' }, { status: 400 });
  try {
    const cur = (await adminDb.collection('partnerProjects').doc(id).get()).data();
    if (!cur) return NextResponse.json({ ok: false, error: 'Not found' }, { status: 404 });
    const listing = (await adminDb.collection('properties').doc(listingIdFor(id)).get()).data() ?? null;
    const section = isSection(cur.section) ? cur.section : 'sale';
    const built = buildListing({ ...cur, section, projectId: id }, { existing: listing, partnerActive: true, payAmountPi: cur.payAmountPi, now: null, preview: true });
    if (!built.ok) return NextResponse.json({ ok: false, error: built.error }, { status: 409 });
    const { createdAt: _c, updatedAt: _u, ...doc } = built.doc;
    return NextResponse.json({ ok: true, property: { ...doc, type: typeOfSection(section) } }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[admin/partner-projects] draft error:', err);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}

// The full edit and the one-click move: the admin's own changes, at any status.
async function control(body: { action: string; section?: unknown; property?: unknown }, id: string) {
  let change: Record<string, unknown>;
  if (body.action === 'move') {
    if (!isSection(body.section)) return NextResponse.json({ ok: false, error: 'Invalid section' }, { status: 400 });
    change = { section: body.section };
  } else {
    const parsed = parsePropertyInput(body.property);
    if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
    change = projectPatchFrom(parsed.doc);
  }
  const done = await changePartnerProject(id, () => change);
  if (!done.ok) return NextResponse.json({ ok: false, error: done.error }, { status: done.status });
  await logAdmin(`partner.project.${body.action}`, { id, ...(body.action === 'move' ? { section: body.section } : { title: String(change.title ?? '').slice(0, 80) }) });
  return NextResponse.json({ ok: true });
}

// { id, action: edit, property } | { id, action: move, section }
// { id, action: approve|request_info|reject|hide|restore, note?, payAmountPi?, section?, totalShares? } - section and totalShares let the admin
// confirm or change where an approval publishes the project. The note is shown to the partner (for example why a project was not approved).
// Approving (or republishing) puts the project on the page of its section; rejecting or hiding takes it off. Both happen in one transaction.
export async function PUT(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  const body = await req.json().catch(() => null);
  const id = typeof body?.id === 'string' && !body.id.includes('/') ? body.id : '';
  if (id && (body?.action === 'edit' || body?.action === 'move')) {
    try {
      return await control(body, id);
    } catch (err) {
      console.error('[admin/partner-projects] control error:', err);
      return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
    }
  }
  const step = typeof body?.action === 'string' ? NEXT[body.action] : undefined;
  if (!id || !step) return NextResponse.json({ ok: false, error: 'Bad request' }, { status: 400 });
  const note = typeof body.note === 'string' ? body.note.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 300) : '';
  if (body.action === 'request_info' && !note) return NextResponse.json({ ok: false, error: 'Say what is missing' }, { status: 400 });
  const givenPi = Number(body.payAmountPi);
  if (body.payAmountPi !== undefined && !(Number.isFinite(givenPi) && givenPi > 0 && givenPi <= 1e9)) return NextResponse.json({ ok: false, error: 'Invalid Pi amount' }, { status: 400 });
  const publishing = step.to === 'approved';
  const section = publishing ? body.section : undefined;
  if (section !== undefined && !isSection(section)) return NextResponse.json({ ok: false, error: 'Invalid section' }, { status: 400 });
  const shares = publishing && body.totalShares !== undefined ? Number(body.totalShares) : undefined;
  if (shares !== undefined && !(Number.isInteger(shares) && shares >= MIN_SHARES && shares <= MAX_PARTNER_SHARES)) return NextResponse.json({ ok: false, error: 'Invalid share count' }, { status: 400 });
  try {
    const ref = adminDb.collection('partnerProjects').doc(id);
    const listingRef = adminDb.collection('properties').doc(listingIdFor(id));
    let translated: { from: string; value: ListingTranslations } | null = null;
    if (publishing) {
      const before = (await ref.get()).data();
      if (before && step.from.includes(before.status) && !before.translations) {
        const from = JSON.stringify(sourceText(before)); // what is about to be translated
        const value = await translationsFor(before);
        if (value) translated = { from, value };
      }
    }
    const result = await adminDb.runTransaction(async (tx: any) => {
      const cur = (await tx.get(ref)).data();
      if (!cur) return { status: 404, error: 'Not found' };
      if (!step.from.includes(cur.status)) return { status: 409, error: 'This step is not allowed from the current status' };
      const listing = await tx.get(listingRef);
      const now = Timestamp.now();
      const patch: Record<string, unknown> = { status: step.to, note, reviewedAt: now };
      if (step.to === 'approved' && !cur.approvedAt) patch.approvedAt = now;
      let listingId: string | null = null;
      // Only use the translation if the partner did not change the text while it was being made.
      const translations = cur.translations ?? (translated && translated.from === JSON.stringify(sourceText(cur)) ? translated.value : null);
      if (publishing && translations) patch.translations = translations;
      // What the admin confirmed wins over what the partner chose.
      const project = { ...cur, translations, section: section ?? cur.section, totalShares: shares ?? cur.totalShares };
      if (section !== undefined) {
        if (section === 'installment' && !(Array.isArray(cur.installments) && cur.installments.length)) return { status: 409, error: 'plan_required' };
        patch.section = section;
        patch.totalShares = section === 'tokenized' ? project.totalShares ?? null : null;
      }
      // Instalment projects, and those sent before sections existed, get no listing: the showcase is where they appear.
      if (publishing && isListingSection(project.section)) {
        const partner = (await tx.get(adminDb.collection('partners').doc(String(cur.owner)))).data();
        const payAmountPi = body.payAmountPi !== undefined ? givenPi : cur.payAmountPi;
        const built = buildListing({ ...project, projectId: id }, { existing: listing.exists ? listing.data() : null, partnerActive: partner?.status === 'approved', payAmountPi, now });
        if (!built.ok) return { status: 409, error: built.error };
        tx.set(listingRef, built.doc);
        if (built.doc.payAmountPi) patch.payAmountPi = built.doc.payAmountPi;
        listingId = listingRef.id;
      } else if (listing.exists) {
        tx.update(listingRef, hidePatch('review', now));
      }
      tx.update(ref, patch);
      return { cur, listingId, section: project.section, translated: !!translations };
    });
    if ('error' in result) return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
    const { cur, listingId, section: published, translated: hasTranslations } = result;
    await logAdmin(`partner.project.${body.action}`, { id, owner: cur.owner, title: String(cur.title ?? '').slice(0, 80), from: cur.status, to: step.to, ...(publishing && published ? { section: published, chosenByPartner: cur.section ?? null } : {}), ...(listingId ? { listingId } : {}) });
    return NextResponse.json({ ok: true, status: step.to, listingId, ...(publishing ? { translated: hasTranslations } : {}) });
  } catch (err) {
    console.error('[admin/partner-projects] update error:', err);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}
