import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin-guard';
import { isAccountId, isContractId } from '@/lib/escrow-config';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { buildTransaction } from '@/lib/tx-build-server';
import { isStepId } from '@/lib/tx-steps';
import { missingRecipients } from '@/lib/recipient-check-server';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// POST { contractId, step, source, input }  builds the transaction of one deal step and simulates it; returns it UNSIGNED.
// It is a POST only because the input is a body. It reads the network, writes nothing, holds no key and sends nothing to the chain.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const o = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const contractId = typeof o.contractId === 'string' ? o.contractId.trim() : '';
  const source = typeof o.source === 'string' ? o.source.trim() : '';
  if (!isContractId(contractId) || !isStepId(o.step) || !isAccountId(source)) return bad('Invalid request');
  const input: Record<string, string> = {};
  if (o.input && typeof o.input === 'object') for (const [k, v] of Object.entries(o.input as Record<string, unknown>)) if (typeof v === 'string' && k.length <= 40 && v.length <= 2000) input[k] = v;
  try {
    const row = (await listDeployed()).find((c) => c.contractId === contractId);
    if (!row || row.kind !== 'deal') return bad('Not a listed deal contract', 404);
    // A payee or fee address that cannot hold the token would make every later payout fail (contract review, finding 2): say so now.
    if (o.step === 'create') {
      const missing = await missingRecipients(input);
      if (missing.length) return NextResponse.json({ ok: true, result: { ok: false, error: 'recipient_no_trustline', missing } }, { headers: HEADERS });
    }
    return NextResponse.json({ ok: true, result: await buildTransaction(contractId, o.step, source, input) }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/tx-build] error:', err);
    return bad('Server error', 500);
  }
}
