import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { Asset } from '@stellar/stellar-sdk';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { isContractId, NETWORKS } from '@/lib/escrow-config';
import { isPlatformId } from '@/lib/onchain-link';
import { parseDealId } from '@/lib/deal-id';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { bindDeal, listBindings } from '@/lib/deal-binding-server';
import { readDealNative } from '@/lib/chain-deal-server';
import { checkBinding, type PiFacts } from '@/lib/deal-binding-check';
import { adminDb } from '@/lib/firebase-admin';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// GET lists the platform contracts and the deal each one is tied to. POST { platformId, contractId, dealId } ties one to a deal on a listed deal
// contract, only when its buyer is the wallet that paid on Pi, its amount is what was paid, it is in Pi and the money is in it (see
// lib/deal-binding-check). { action: 'check' } compares and writes nothing. A tie is written once and never changed. Nothing is sent to the chain.

const HEADERS = { 'Cache-Control': 'no-store' };

/** The Pi payment a platform contract was signed for (its id is the payment id). null: Pi knows no such payment. */
async function piPayment(paymentId: string): Promise<PiFacts | 'unreachable'> {
  if (!process.env.PI_API_KEY) return 'unreachable';
  try {
    const res = await fetch(`https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId)}`, { headers: { Authorization: `Key ${process.env.PI_API_KEY}` }, cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (res.status === 404) return null;
    return res.ok ? ((await res.json()) as PiFacts) : 'unreachable';
  } catch {
    return 'unreachable';
  }
}

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, rows: await listBindings() }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/deal-binding] read error:', err);
    return bad('Server error', 500);
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const who = await adminWho(req);
  if (!who) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const platformId = body && typeof body.platformId === 'string' ? body.platformId.trim() : '';
  const contractId = body && typeof body.contractId === 'string' ? body.contractId.trim() : '';
  const dealId = body ? parseDealId(body.dealId) : null;
  if (!isPlatformId(platformId) || !isContractId(contractId) || !dealId) return bad('Invalid request');
  try {
    const entry = (await listDeployed()).find((x) => x.contractId === contractId);
    if (!entry || entry.kind !== 'deal' || entry.status === 'retired') return bad('Not a listed, active deal contract', 422);
    const platform = await adminDb.collection('contracts').doc(platformId).get();
    if (!platform.exists) return bad('Not found', 404);
    const seen = await readDealNative(contractId, dealId);
    if (seen.read !== 'found') return seen.read === 'not_found' ? bad('No deal with this number on that contract', 422) : bad('The network did not answer, try again', 502);
    const payment = await piPayment(platformId);
    if (payment === 'unreachable') return bad('Pi did not answer, try again', 502);
    const check = checkBinding(platform.data() ?? {}, payment, seen.native, Asset.native().contractId(NETWORKS['pi-testnet'].passphrase));
    if (body.action === 'check') return NextResponse.json({ ok: true, check }, { headers: HEADERS });
    if (check.problems.length) return NextResponse.json({ ok: false, error: `The deal does not match this contract: ${check.problems.join(', ')}`, check }, { status: 409, headers: HEADERS });
    const r = await bindDeal(platformId, contractId, dealId, who.name);
    if (r === 'not_found') return bad('Not found', 404);
    if (r === 'locked') return bad('This contract is already tied to a deal and a tie is never changed', 409);
    if (r === 'taken') return bad('This deal belongs to another contract', 409);
    if (r === 'bound') await logAdmin('dealbinding.bind', { platformId, contractId, dealId, by: who.name });
    return NextResponse.json({ ok: true, result: r, rows: await listBindings() }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/deal-binding] error:', err);
    return bad('Server error', 500);
  }
}
