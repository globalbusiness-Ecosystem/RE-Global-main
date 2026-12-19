import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin-guard';
import { isAccountId, isContractId } from '@/lib/escrow-config';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { assembleRequest, prepareRequest } from '@/lib/arbiter-request-server';
import { DEFAULT_LEDGERS, MAX_LEDGERS, MAX_REQUEST_CHARS, MAX_SIGNATURE_FILES, MIN_LEDGERS } from '@/lib/arbiter-request';
import { isStepId } from '@/lib/tx-steps';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// POST { action: 'prepare', contractId, step, source, input, ledgers? }  builds the call and returns the REQUEST file for the arbiters (it holds no secret).
// POST { action: 'assemble', contractId, request, signatures: [...] }    checks every signature and, when all signed, returns a fresh UNSIGNED transaction.
// It reads the network and writes nothing. It holds no key: the arbiters sign on their own computers, and the paying wallet signs the final transaction itself.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const o = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const contractId = typeof o.contractId === 'string' ? o.contractId.trim() : '';
  if (!isContractId(contractId) || (o.action !== 'prepare' && o.action !== 'assemble')) return bad('Invalid request');
  try {
    const row = (await listDeployed()).find((c) => c.contractId === contractId);
    if (!row || row.kind !== 'deal') return bad('Not a listed deal contract', 404);
    if (o.action === 'prepare') {
      const source = typeof o.source === 'string' ? o.source.trim() : '';
      const ledgers = o.ledgers === undefined ? DEFAULT_LEDGERS : Number(o.ledgers);
      if (!isStepId(o.step) || !isAccountId(source) || !Number.isInteger(ledgers) || ledgers < MIN_LEDGERS || ledgers > MAX_LEDGERS) return bad('Invalid request');
      const input: Record<string, string> = {};
      if (o.input && typeof o.input === 'object') for (const [k, v] of Object.entries(o.input as Record<string, unknown>)) if (typeof v === 'string' && k.length <= 40 && v.length <= 2000) input[k] = v;
      return NextResponse.json({ ok: true, result: await prepareRequest(contractId, o.step, source, input, ledgers) }, { headers: HEADERS });
    }
    if (!Array.isArray(o.signatures) || o.signatures.length > MAX_SIGNATURE_FILES || JSON.stringify(o.request ?? null).length > MAX_REQUEST_CHARS) return bad('Invalid request');
    return NextResponse.json({ ok: true, result: await assembleRequest(contractId, o.request, o.signatures) }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/arbiter-request] error:', err);
    return bad('Server error', 500);
  }
}
