import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { isContractId } from '@/lib/escrow-config';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { cleanMinutes, cleanNote } from '@/lib/drill';
import { addDrill, getDrills } from '@/lib/drill-server';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// GET lists the drill log. POST { contractId, minutes?, note? } writes that the arbiters practised a pause and resume of that contract now.
// Nothing is sent to the chain, and nothing is checked on it: the log is the owner's own word.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const entries = await getDrills();
  if (!entries) return bad('The log could not be read, try again', 503);
  return NextResponse.json({ ok: true, entries }, { headers: HEADERS });
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const who = await adminWho(req);
  if (!who) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const contractId = body && typeof body.contractId === 'string' ? body.contractId.trim() : '';
  if (!isContractId(contractId)) return bad('Invalid request');
  try {
    if (!(await listDeployed()).some((c) => c.contractId === contractId && c.status !== 'retired' && (c.kind === 'deal' || c.kind === 'shares'))) return bad('Not a listed, active deal or shares contract', 422);
    const entry = { contractId, by: who.name, at: new Date().toISOString(), minutes: cleanMinutes(body.minutes), note: cleanNote(body.note) };
    await addDrill(entry);
    await logAdmin('drill.add', { contractId, by: who.name, minutes: entry.minutes });
    return NextResponse.json({ ok: true, entries: await getDrills() }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/emergency-drill] error:', err);
    return bad('Server error', 500);
  }
}
