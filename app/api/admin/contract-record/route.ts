import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { adminDb } from '@/lib/firebase-admin';
import { isContractId } from '@/lib/escrow-config';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { buildRecord } from '@/lib/contract-record-server';
import { RECORD_VERSION, type ContractRecord } from '@/lib/contract-record';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// GET ?contractId=      the record of a listed contract as it is now (not saved)
// GET ?contractId=&saved=1   the snapshots saved for it, newest first (a short line each)
// GET ?id=              one saved snapshot, whole
// POST { contractId }   builds the record and saves it as a dated snapshot
// It only reads the network and writes snapshots to our own database. It holds no key and sends nothing to the chain.

const HEADERS = { 'Cache-Control': 'no-store' };
const MAX_JSON = 900_000; // a Firestore document is limited to 1 MB
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });
const unauth = () => NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
const col = () => adminDb.collection('contract_records');

async function listed(contractId: string) {
  return isContractId(contractId) ? (await listDeployed()).find((c) => c.contractId === contractId) ?? null : null;
}

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauth();
  const p = req.nextUrl.searchParams;
  try {
    const id = p.get('id') ?? '';
    if (id) {
      if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return bad('Invalid request');
      const d = await col().doc(id).get();
      if (!d.exists) return bad('Not found', 404);
      return NextResponse.json({ ok: true, id, record: JSON.parse(String(d.data()?.json ?? 'null')) as ContractRecord | null }, { headers: HEADERS });
    }
    const contractId = (p.get('contractId') ?? '').trim();
    const row = await listed(contractId);
    if (!row) return bad('Not a listed contract', 404);
    if (p.get('saved')) {
      const snap = await col().where('contractId', '==', contractId).limit(50).get(); // sorted here: a filter plus an order would need an index
      const rows = snap.docs.map((d) => { const x = d.data(); return { id: d.id, savedAt: String(x.savedAt ?? ''), by: String(x.by ?? ''), deals: Number(x.deals) || 0, open: Number(x.open) || 0, locked: String(x.locked ?? '0') }; });
      rows.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
      return NextResponse.json({ ok: true, rows }, { headers: HEADERS });
    }
    return NextResponse.json({ ok: true, record: await buildRecord(row) }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/contract-record] read error:', err);
    return bad('Server error', 500);
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauth();
  const body = await req.json().catch(() => null);
  const contractId = body && typeof body.contractId === 'string' ? body.contractId.trim() : '';
  try {
    const row = await listed(contractId);
    if (!row) return bad('Not a listed contract', 404);
    const who = await adminWho(req);
    const record = await buildRecord(row);
    const json = JSON.stringify(record);
    if (json.length > MAX_JSON) return bad('The record is too large to save', 413);
    const ref = await col().add({ contractId, savedAt: record.savedAt, by: who?.name ?? '', version: RECORD_VERSION, deals: record.totals.count, open: record.totals.open, locked: record.totals.lockedAmount, json });
    await logAdmin('contractrecord.save', { contractId, id: ref.id, deals: record.totals.count, by: who?.name ?? '' });
    return NextResponse.json({ ok: true, id: ref.id, record }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/contract-record] save error:', err);
    return bad('Server error', 500);
  }
}
