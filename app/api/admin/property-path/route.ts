import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { expectedKind, parseLink, type PathProperty } from '@/lib/property-path';
import { listLinks, setLink } from '@/lib/property-chain-server';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// GET gives the facts the road needs (properties, who has an owner on record, which contract each is tied to); the road itself is worked out in the screen.
// POST { propertyId, contractId | null } ties a property to a listed contract of the right kind, or removes the tie. It sends nothing to the chain.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const [props, owners, links] = await Promise.all([
      adminDb.collection('properties').get(),
      adminDb.collection('property_owners').select().get(), // ids only: no owner name ever leaves the server here
      listLinks(),
    ]);
    const properties: PathProperty[] = props.docs.map((d) => {
      const x = d.data();
      return { id: d.id, title: String(x.title ?? ''), type: String(x.type ?? ''), status: String(x.status ?? ''), price: num(x.price), totalShares: num(x.totalShares), sharesSold: num(x.sharesSold) };
    });
    return NextResponse.json({ ok: true, properties, owners: owners.docs.map((d) => d.id), links }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/property-path] read error:', err);
    return bad('Server error', 500);
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const who = await adminWho(req);
  if (!who) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const link = parseLink(body);
  if (!link.ok) return bad('Invalid request');
  try {
    const prop = await adminDb.collection('properties').doc(link.propertyId).get();
    if (!prop.exists) return bad('Property not found', 404);
    if (link.contractId) {
      const c = await adminDb.collection('deployed_contracts').doc(link.contractId).get();
      if (!c.exists) return bad('This contract is not in the list of deployed contracts', 404);
      const d = c.data() ?? {};
      if (d.status === 'retired') return bad('This contract is retired');
      if (d.kind !== expectedKind(String(prop.data()?.type ?? ''))) return bad('This contract is not the kind this property needs', 409);
    }
    await setLink(link.propertyId, link.contractId, who.name);
    await logAdmin('propertypath.link', { propertyId: link.propertyId, contractId: link.contractId, by: who.name });
    return NextResponse.json({ ok: true, links: await listLinks() }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/property-path] error:', err);
    return bad('Server error', 500);
  }
}
