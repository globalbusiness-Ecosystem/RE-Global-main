import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin-guard';
import { isContractId } from '@/lib/escrow-config';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { readTokenInfo } from '@/lib/token-server';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// POST { contractId, token } reads the caps and the pause switch of a token that a listed deal contract holds. Read only.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const contractId = body && typeof body.contractId === 'string' ? body.contractId.trim() : '';
  const token = body && typeof body.token === 'string' ? body.token.trim() : '';
  if (!isContractId(contractId) || !isContractId(token)) return bad('Invalid request');
  try {
    if (!(await listDeployed()).some((c) => c.contractId === contractId && c.kind === 'deal' && c.status !== 'retired')) return bad('Not a listed, active deal contract', 422);
    const r = await readTokenInfo(contractId, token);
    return NextResponse.json({
      ok: true, contractId, token, read: r.read, listed: r.listed,
      perDeal: r.info ? r.info.perDeal.toString() : null, total: r.info ? r.info.total.toString() : null, paused: r.info ? r.info.paused : null,
      now: Math.floor(Date.now() / 1000), queued: r.queued ? { perDeal: r.queued.perDeal.toString(), total: r.queued.total.toString(), eta: r.queued.eta } : null,
    }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/token-state] error:', err);
    return bad('Server error', 500);
  }
}
