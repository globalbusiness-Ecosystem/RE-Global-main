import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin-guard';
import { isContractId } from '@/lib/escrow-config';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { readTtl } from '@/lib/ttl-server';
import { daysLeft, levelOf } from '@/lib/ttl';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// GET lists the listed contracts that are not retired (no network). GET ?contractId=C... or POST { contractId } reads how long that contract's settings and code will live.
// Read only on every side. Extending is done from your own computer with scripts/ttl-extend.mjs, never from here.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });
const unauth = () => NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

async function answer(contractId: string) {
  if (!isContractId(contractId)) return bad('Invalid request');
  try {
    if (!(await listDeployed()).some((c) => c.contractId === contractId && c.status !== 'retired')) return bad('Not a listed, active contract', 422);
    const r = await readTtl(contractId);
    const part = (t: typeof r.instance) => (t ? { days: daysLeft(t), level: levelOf(daysLeft(t)) } : null);
    return NextResponse.json({ ok: true, contractId, read: r.read, wasmHash: r.wasmHash, instance: part(r.instance), code: part(r.code) }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/ttl] error:', err);
    return bad('Server error', 500);
  }
}

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauth();
  const one = req.nextUrl.searchParams.get('contractId');
  if (one !== null) return answer(one.trim());
  try {
    const rows = (await listDeployed()).filter((c) => c.status !== 'retired').map((c) => ({ contractId: c.contractId, kind: c.kind, label: c.label }));
    return NextResponse.json({ ok: true, rows }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/ttl] read error:', err);
    return bad('Server error', 500);
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauth();
  const body = await req.json().catch(() => null);
  return answer(body && typeof body.contractId === 'string' ? body.contractId.trim() : '');
}
