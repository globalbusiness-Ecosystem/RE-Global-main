import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { isContractId, NETWORKS, SIGNING_MODES, validateEscrowConfig } from '@/lib/escrow-config';
import { escrowHistory, getEscrowState, saveContractId, saveEscrowConfig, saveSigningMode } from '@/lib/escrow-config-server';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// It stores the settings the owner approved for the escrow contract and the contract id after the owner deployed it.
// It never holds a key and never deploys: the deploy is run by the owner on their own machine.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) => NextResponse.json({ ok: false, error, ...extra }, { status, headers: HEADERS });

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const [state, history] = await Promise.all([getEscrowState(), escrowHistory()]);
    return NextResponse.json({ ok: true, state, history, networks: Object.keys(NETWORKS) }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/escrow-config] read error:', err);
    return bad('Server error', 500);
  }
}

// { action: 'config', arbiters: string[], threshold: number, note } | { action: 'contract', contractId, network } | { action: 'mode', mode: 'single' | 'distributed' }
export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const who = await adminWho(req);
  if (!who) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return bad('Invalid request');
  try {
    if (body.action === 'config') {
      const c = validateEscrowConfig(body.arbiters, body.threshold);
      if (!c.ok) return bad('Invalid settings', 400, { issues: c.issues });
      const note = String(body.note ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 120);
      const revision = await saveEscrowConfig(c.value, note, who.name);
      await logAdmin('escrowconfig.save', { revision, arbiters: c.value.arbiters.length, threshold: c.value.threshold, by: who.name, note });
      return NextResponse.json({ ok: true, revision, warnings: c.warnings, state: await getEscrowState() }, { headers: HEADERS });
    }
    if (body.action === 'contract') {
      const network = typeof body.network === 'string' && body.network in NETWORKS ? body.network : null;
      const id = typeof body.contractId === 'string' ? body.contractId.trim() : '';
      if (!network) return bad('Unknown network');
      if (!isContractId(id)) return bad('Invalid contract id');
      const state = await getEscrowState();
      if (!state.config) return bad('Save the settings first');
      const revision = await saveContractId(id, network, who.name);
      await logAdmin('escrowconfig.contract', { revision, contractId: id, network, by: who.name });
      return NextResponse.json({ ok: true, revision, state: await getEscrowState() }, { headers: HEADERS });
    }
    if (body.action === 'mode') {
      const mode = SIGNING_MODES.find((m) => m === body.mode);
      if (!mode) return bad('Unknown signing mode');
      await saveSigningMode(mode, who.name);
      await logAdmin('escrowconfig.mode', { mode, by: who.name });
      const state = await getEscrowState();
      return NextResponse.json({ ok: true, revision: state.revision, state }, { headers: HEADERS });
    }
    return bad('Invalid request');
  } catch (err) {
    console.error('[admin/escrow-config] error:', err);
    return bad('Server error', 500);
  }
}
