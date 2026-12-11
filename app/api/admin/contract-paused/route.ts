import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin-guard';
import { isContractId } from '@/lib/escrow-config';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { readPaused } from '@/lib/paused-server';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// POST { contractId } reads whether that listed contract is paused right now. Read only: pausing and resuming are quorum-signed commands run on the arbiters' devices.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const contractId = body && typeof body.contractId === 'string' ? body.contractId.trim() : '';
  if (!isContractId(contractId)) return bad('Invalid request');
  try {
    if (!(await listDeployed()).some((c) => c.contractId === contractId && c.status !== 'retired')) return bad('Not a listed, active contract', 422);
    const r = await readPaused(contractId);
    return NextResponse.json({ ok: true, contractId, read: r.read, paused: r.paused }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/contract-paused] error:', err);
    return bad('Server error', 500);
  }
}
