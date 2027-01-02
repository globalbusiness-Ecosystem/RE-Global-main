import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { isAccountId } from '@/lib/escrow-config';
import { isHash } from '@/lib/tx-inspect';
import { isOp } from '@/lib/project-contract';
import { actionStatus, buildAction, overview, salesOverview, sendAction, unlinkContract, uploadedWasm } from '@/lib/project-contract-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// GET ?projectId=   the project's contract and each unit, compared with the chain
// GET ?projectId=&view=sales   each purchase of the project's units, and whether the chain has it
// GET ?hash=        what happened to a sent transaction
// POST { action: 'build', op, projectId, source, ... }   returns an UNSIGNED transaction, simulated
// POST { action: 'send', xdr }                           passes on a transaction built here and signed by the admin's wallet
// POST { action: 'unlink', projectId }                   forgets the link to the contract (nothing changes on chain)
// This code holds no key and signs nothing.

const reply = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const bad = (error: string, status = 400) => reply({ ok: false, error }, status);
const ID = /^[A-Za-z0-9_-]{1,80}$/;

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return bad('Unauthorized', 401);
  const p = req.nextUrl.searchParams;
  try {
    const hash = p.get('hash');
    if (hash !== null) {
      const s = isHash(hash) ? await actionStatus(hash) : null;
      return s ? reply({ ok: true, ...s }) : bad('Not found', 404);
    }
    const projectId = p.get('projectId');
    if (projectId === null) return reply({ ok: true, wasmHash: await uploadedWasm() });
    if (!ID.test(projectId)) return bad('Invalid request');
    return reply({ ok: true, ...(p.get('view') === 'sales' ? await salesOverview(projectId) : await overview(projectId)) });
  } catch (err) {
    console.error('[admin/project-contract] read error:', err);
    return bad('Server error', 500);
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return bad('Unauthorized', 401);
  const who = await adminWho(req);
  if (!who) return bad('Unauthorized', 401);
  const b = await req.json().catch(() => null);
  const projectId = typeof b?.projectId === 'string' && ID.test(b.projectId) ? b.projectId : '';
  try {
    if (b?.action === 'send' && typeof b.xdr === 'string' && b.xdr.length <= 200_000) {
      const r = await sendAction(b.xdr);
      if (!r.ok) return bad(r.error, 409);
      await logAdmin('projectcontract.send', { projectId: r.projectId, op: r.op, by: who.name });
      return reply({ ok: true, status: r.status });
    }
    if (!projectId) return bad('Invalid request');
    if (b.action === 'unlink') {
      const contractId = await unlinkContract(projectId);
      if (!contractId) return bad('no_contract', 404);
      await logAdmin('projectcontract.unlink', { projectId, contractId, by: who.name });
      return reply({ ok: true });
    }
    if (b.action !== 'build' || !isOp(b.op) || !isAccountId(b.source)) return bad('Invalid request');
    const result = await buildAction({
      op: b.op, projectId, source: b.source,
      unitIds: Array.isArray(b.unitIds) ? b.unitIds.filter((x: unknown): x is string => typeof x === 'string').slice(0, 20) : [],
      paused: b.paused === true,
      address: typeof b.address === 'string' ? b.address : '',
      wasm: typeof b.wasm === 'string' ? b.wasm : '',
      paymentId: typeof b.paymentId === 'string' && ID.test(b.paymentId) ? b.paymentId : '',
    }, who.name);
    return reply({ ok: true, result });
  } catch (err) {
    console.error('[admin/project-contract] error:', err);
    return bad('Server error', 500);
  }
}
