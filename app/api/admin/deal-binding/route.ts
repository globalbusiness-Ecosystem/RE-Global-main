import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { isContractId } from '@/lib/escrow-config';
import { isPlatformId } from '@/lib/onchain-link';
import { parseDealId } from '@/lib/deal-id';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { dealOnChain } from '@/lib/chain-deal-server';
import { bindDeal, listBindings } from '@/lib/deal-binding-server';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// GET lists the platform contracts and the deal each one is tied to. POST { platformId, contractId, dealId } ties one to a deal that really exists
// on a listed deal contract (checked on the chain, read only). A tie is written once and never changed. Nothing is sent to the chain.

const HEADERS = { 'Cache-Control': 'no-store' };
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
    const seen = await dealOnChain(contractId, dealId);
    if (seen === 'unreachable') return bad('The network did not answer, try again', 502);
    if (seen === 'not_found') return bad('No deal with this number on that contract', 422);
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
