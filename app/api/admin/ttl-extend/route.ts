import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { isContractId } from '@/lib/escrow-config';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { StrKey } from '@stellar/stellar-sdk';
import { cleanDays } from '@/lib/ttl';
import { readTtl } from '@/lib/ttl-server';
import { inspectExtend, STROOPS } from '@/lib/ttl-extend';
import { buildExtend } from '@/lib/ttl-extend-server';
import { readBalances } from '@/lib/balances-server';
import { readStatus, sendSigned } from '@/lib/tx-submit-server';
import { isHash } from '@/lib/tx-inspect';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// POST { action: 'build', contractId, days, payer }  an UNSIGNED "keep this contract alive" request that the payer's wallet can sign, with what it costs and what the payer holds
// POST { action: 'send', xdr }                       looks inside a request ALREADY SIGNED in the wallet and, if it is exactly that, sends it
// POST { action: 'status', hash }                    what the network says about a sent request
// This code holds no key and signs nothing. It changes no money, no setting and no code: it only keeps stored entries from being archived.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });
const active = async () => (await listDeployed()).filter((c) => c.status !== 'retired').map((c) => c.contractId);

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const o = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const now = Math.floor(Date.now() / 1000);
  try {
    if (o.action === 'build') {
      const contractId = typeof o.contractId === 'string' ? o.contractId.trim() : '';
      const payer = typeof o.payer === 'string' ? o.payer.trim() : '';
      if (!isContractId(contractId) || !StrKey.isValidEd25519PublicKey(payer)) return bad('Invalid request');
      if (!(await active()).includes(contractId)) return NextResponse.json({ ok: true, result: { built: false, reason: 'not_listed' } }, { headers: HEADERS });
      const t = await readTtl(contractId);
      if (t.read === 'not_found') return NextResponse.json({ ok: true, result: { built: false, reason: 'archived' } }, { headers: HEADERS });
      if (t.read !== 'ok') return NextResponse.json({ ok: true, result: { built: false, reason: 'unreachable' } }, { headers: HEADERS });
      const b = await buildExtend(payer, contractId, t.wasmHash, cleanDays(o.days), now);
      if (!b.ok) return NextResponse.json({ ok: true, result: { built: false, reason: b.reason } }, { headers: HEADERS });
      const w = await readBalances(payer);
      const native = Number(w.balances.find((x) => x.code === 'native')?.amount ?? '0');
      const fee = (Number(b.resourceFee) + Number(1_000_000)) / STROOPS;
      return NextResponse.json({ ok: true, result: { built: true, xdr: b.xdr, hash: b.hash, expiresAt: b.expiresAt, fee, native, enough: native > fee, balances: w.balances } }, { headers: HEADERS });
    }
    if (o.action === 'send') {
      const xdrText = typeof o.xdr === 'string' ? o.xdr : '';
      const r = inspectExtend(xdrText, await active(), now);
      if (!r.ok) return NextResponse.json({ ok: true, result: { sent: false, reason: r.reason } }, { headers: HEADERS });
      const who = await adminWho(req);
      const sent = await sendSigned(xdrText);
      if (!sent) return NextResponse.json({ ok: true, result: { sent: false, reason: 'unreachable', info: r.info } }, { headers: HEADERS });
      await logAdmin('ttl.extend', { hash: r.info.hash, source: r.info.source, contractId: r.info.contractId, days: r.info.days, status: sent.status, error: sent.error, by: who?.name ?? '' });
      const ok = sent.status === 'PENDING';
      return NextResponse.json({ ok: true, result: { sent: ok, reason: ok ? '' : 'rejected', error: sent.error, hash: sent.hash || r.info.hash, info: r.info } }, { headers: HEADERS });
    }
    if (o.action === 'status') {
      const hash = typeof o.hash === 'string' ? o.hash.trim() : '';
      if (!isHash(hash)) return bad('Invalid request');
      return NextResponse.json({ ok: true, result: await readStatus(hash) }, { headers: HEADERS });
    }
    return bad('Invalid request');
  } catch (err) {
    console.error('[admin/ttl-extend] error:', err);
    return bad('Server error', 500);
  }
}
