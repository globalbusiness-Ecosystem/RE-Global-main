import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin-guard';
import { isContractId } from '@/lib/escrow-config';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { readSettings } from '@/lib/settings-server';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// POST { contractId } reads who controls that listed contract on the network (arbiters, quorum) and any change waiting out the timelock. Read only.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const contractId = body && typeof body.contractId === 'string' ? body.contractId.trim() : '';
  if (!isContractId(contractId)) return bad('Invalid request');
  try {
    if (!(await listDeployed()).some((c) => c.contractId === contractId && c.status !== 'retired')) return bad('Not a listed, active contract', 422);
    const r = await readSettings(contractId);
    return NextResponse.json({ ok: true, contractId, read: r.read, now: Math.floor(Date.now() / 1000), settings: r.settings }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/contract-settings] error:', err);
    return bad('Server error', 500);
  }
}
