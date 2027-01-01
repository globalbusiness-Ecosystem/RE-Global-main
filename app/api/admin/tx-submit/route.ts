import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { adminDb } from '@/lib/firebase-admin';
import { isContractId, NETWORKS } from '@/lib/escrow-config';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { inspectSigned, isFinalStatus, isHash, type TxStatus } from '@/lib/tx-inspect';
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
    const who = await adminWho(req);
    const ref = col().doc(r.info.hash);
    const record = { contractId, hash: r.info.hash, fn: r.info.fn, source: r.info.source, by: who?.name ?? '', at: new Date().toISOString(), status: 'PENDING' as TxStatus, ledger: null as number | null, error: '' };
    // The record is claimed BEFORE sending, so a crash or a lost answer never leaves a sent transaction with no trace, and two presses send once.
    const existing = await adminDb.runTransaction(async (tx) => {
      const d = await tx.get(ref);
      if (d.exists && d.data()?.status !== 'TRY_AGAIN_LATER') return d.data();
      tx.set(ref, record);
      return null;
    });
    if (existing) return NextResponse.json({ ok: true, result: { checked: true, info: r.info, sent: false, reason: 'already_sent', record: existing } }, { headers: HEADERS });
    const sent = await sendSigned(xdrText);
    // No answer: it may or may not have arrived. TRY_AGAIN_LATER is not final, so the same signed transaction may be sent again
    // (the network takes it at most once) and the status check still finds it if it did arrive.
    let after = { status: sent?.status ?? ('TRY_AGAIN_LATER' as TxStatus), ledger: null as number | null, error: sent?.error ?? '' };
    // A refusal is believed only if the network does not know the transaction: a second send of a done one is refused too.
    if (sent?.status === 'ERROR') {
      const s = await readStatus(r.info.hash);
      if (s.status === 'SUCCESS' || s.status === 'FAILED') after = { status: s.status, ledger: s.ledger, error: s.error };
    }
    Object.assign(record, after);
    await ref.update(after);
    await logAdmin('txsubmit.send', { contractId, hash: r.info.hash, fn: r.info.fn, source: r.info.source, status: sent ? record.status : 'NO_ANSWER', by: who?.name ?? '' });
    if (!sent) return NextResponse.json({ ok: true, result: { checked: true, info: r.info, sent: false, reason: 'unreachable', record } }, { headers: HEADERS });
    const ok = record.status === 'PENDING' || record.status === 'SUCCESS';
    return NextResponse.json({ ok: true, result: { checked: true, info: r.info, sent: ok, reason: ok ? '' : record.status, record } }, { headers: HEADERS });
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
