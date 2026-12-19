import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { adminDb } from '@/lib/firebase-admin';
import { isContractId, NETWORKS } from '@/lib/escrow-config';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { inspectSigned, isFinalStatus, isHash } from '@/lib/tx-inspect';
import { readStatus, sendSigned } from '@/lib/tx-submit-server';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// POST { action: 'inspect' | 'send', contractId, xdr }  looks inside a transaction that is ALREADY SIGNED elsewhere; 'send' also passes it to the network.
// GET ?hash=            the network's answer for a transaction sent from here (and our record of it is updated once it is final)
// GET ?contractId=      the latest transactions sent from here for that contract
// This code holds no key and signs nothing: it only checks the signature that is already on the transaction and relays it.
// One transaction is sent once: the record is keyed by the transaction hash.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });
const unauth = () => NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
const col = () => adminDb.collection('tx_submissions');

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauth();
  const body = await req.json().catch(() => null);
  const o = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const contractId = typeof o.contractId === 'string' ? o.contractId.trim() : '';
  const xdrText = typeof o.xdr === 'string' ? o.xdr : '';
  if (!isContractId(contractId) || (o.action !== 'inspect' && o.action !== 'send')) return bad('Invalid request');
  try {
    const row = (await listDeployed()).find((c) => c.contractId === contractId);
    if (!row || row.kind !== 'deal') return bad('Not a listed deal contract', 404);
    const r = inspectSigned(xdrText, contractId, NETWORKS['pi-testnet'].passphrase, Math.floor(Date.now() / 1000));
    if (!r.ok) return NextResponse.json({ ok: true, result: { checked: false, reason: r.reason } }, { headers: HEADERS });
    if (o.action === 'inspect') return NextResponse.json({ ok: true, result: { checked: true, info: r.info } }, { headers: HEADERS });
    if (r.info.unsignedAuth.length) return NextResponse.json({ ok: true, result: { checked: true, info: r.info, sent: false, reason: 'auth_unsigned' } }, { headers: HEADERS });
    const existing = await col().doc(r.info.hash).get();
    if (existing.exists) return NextResponse.json({ ok: true, result: { checked: true, info: r.info, sent: false, reason: 'already_sent', record: existing.data() } }, { headers: HEADERS });
    const who = await adminWho(req);
    const sent = await sendSigned(xdrText);
    if (!sent) return NextResponse.json({ ok: true, result: { checked: true, info: r.info, sent: false, reason: 'unreachable' } }, { headers: HEADERS });
    const record = { contractId, hash: r.info.hash, fn: r.info.fn, source: r.info.source, by: who?.name ?? '', at: new Date().toISOString(), status: sent.status, ledger: null as number | null, error: sent.error };
    if (sent.status !== 'TRY_AGAIN_LATER') await col().doc(r.info.hash).set(record);
    await logAdmin('txsubmit.send', { contractId, hash: r.info.hash, fn: r.info.fn, source: r.info.source, status: sent.status, by: who?.name ?? '' });
    return NextResponse.json({ ok: true, result: { checked: true, info: r.info, sent: sent.status === 'PENDING', reason: sent.status === 'PENDING' ? '' : sent.status, record } }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/tx-submit] error:', err);
    return bad('Server error', 500);
  }
}

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauth();
  const p = req.nextUrl.searchParams;
  try {
    const hash = p.get('hash') ?? '';
    if (hash) {
      if (!isHash(hash)) return bad('Invalid request');
      const d = await col().doc(hash).get();
      if (!d.exists) return bad('Not found', 404);
      const rec = d.data() as Record<string, unknown>;
      if (isFinalStatus(String(rec.status))) return NextResponse.json({ ok: true, record: rec }, { headers: HEADERS });
      const s = await readStatus(hash);
      if (s.read === 'ok' && s.status !== 'NOT_FOUND') { await col().doc(hash).update({ status: s.status, ledger: s.ledger, error: s.error }); return NextResponse.json({ ok: true, record: { ...rec, status: s.status, ledger: s.ledger, error: s.error } }, { headers: HEADERS }); }
      return NextResponse.json({ ok: true, record: rec, unreachable: s.read === 'unreachable' }, { headers: HEADERS });
    }
    const contractId = (p.get('contractId') ?? '').trim();
    if (!isContractId(contractId)) return bad('Invalid request');
    const snap = await col().where('contractId', '==', contractId).limit(50).get(); // sorted here: a filter plus an order would need an index
    const rows = snap.docs.map((x) => x.data());
    rows.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return NextResponse.json({ ok: true, rows: rows.slice(0, 20) }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/tx-submit] read error:', err);
    return bad('Server error', 500);
  }
}
