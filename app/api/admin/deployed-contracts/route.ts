import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { isContractId } from '@/lib/escrow-config';
import { STATUSES, arbitersFromChain, validateEntry, type Status } from '@/lib/deployed-contracts';
import { setDeployedArbiters, setDeployedHash, addDeployed, listDeployed, setDeployedStatus, setDeployedVisibility } from '@/lib/deployed-contracts-server';
import { readWasmHash } from '@/lib/chain-wasm-server';
import { readSettings } from '@/lib/settings-server';
import { publishBlockers, blockerText } from '@/lib/publish-gate';
import { readTtl } from '@/lib/ttl-server';
import { daysLeft } from '@/lib/ttl';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// The list of contracts the owner deployed. It never holds a key and never deploys.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) => NextResponse.json({ ok: false, error, ...extra }, { status, headers: HEADERS });

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, contracts: await listDeployed() }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/deployed-contracts] read error:', err);
    return bad('Server error', 500);
  }
}

// { action: 'add', entry } | { action: 'status', contractId, status, note } | { action: 'visibility', contractId, visibility } | { action: 'hash', contractId }
// 'hash' reads which wasm the contract runs from the chain (read only) and records it, so the lab can match the code on the chain with the code it tested.
export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const who = await adminWho(req);
  if (!who) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return bad('Invalid request');
  try {
    if (body.action === 'add') {
      const c = validateEntry(body.entry);
      if (!c.ok) return bad('Invalid entry', 400, { issues: c.issues });
      // A new row is always hidden: showing it to users goes through the publish check below, never around it.
      const added = await addDeployed({ ...c.value, visibility: 'private' }, who.name);
      if (!added) return bad('This contract is already in the list', 409);
      await logAdmin('deployedcontracts.add', { contractId: c.value.contractId, kind: c.value.kind, status: c.value.status, wasmHash: c.value.wasmHash, arbiters: c.value.arbiters, threshold: c.value.threshold, by: who.name });
      return NextResponse.json({ ok: true, warnings: c.warnings, contracts: await listDeployed() }, { headers: HEADERS });
    }
    if (body.action === 'status') {
      const id = typeof body.contractId === 'string' ? body.contractId.trim() : '';
      if (!isContractId(id)) return bad('Invalid contract id');
      if (!(STATUSES as readonly unknown[]).includes(body.status)) return bad('Invalid status');
      const note = String(body.note ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 160);
      const done = await setDeployedStatus(id, body.status as Status, note, who.name);
      if (!done) return bad('Not found', 404);
      await logAdmin('deployedcontracts.status', { contractId: id, status: body.status, by: who.name });
      return NextResponse.json({ ok: true, contracts: await listDeployed() }, { headers: HEADERS });
    }
    if (body.action === 'visibility') {
      const id = typeof body.contractId === 'string' ? body.contractId.trim() : '';
      if (!isContractId(id)) return bad('Invalid contract id');
      if (body.visibility !== 'public' && body.visibility !== 'private') return bad('Invalid visibility');
      if (body.visibility === 'public') {
        // Showing a contract to users is gated: it must be fit to be shown. Hiding is always allowed.
        const row = (await listDeployed()).find((x) => x.contractId === id);
        if (!row) return bad('Not found', 404);
        const t = await readTtl(id).catch(() => null);
        const days = t && t.read !== 'unreachable' && t.instance ? Math.min(daysLeft(t.instance), ...(t.code ? [daysLeft(t.code)] : [])) : t && t.read === 'not_found' ? 0 : null;
        const blockers = publishBlockers(row, days);
        if (blockers.length) return bad(blockerText(blockers), 409, { blockers });
        // The recorded code fingerprint may have been typed by hand: what the network runs decides.
        const live = await readWasmHash(id);
        if (!live.ok) return bad('The code the contract runs could not be read from the network, so it is not published. Try again.', 409);
        if (live.hash !== row.wasmHash) return bad('The recorded code fingerprint is not what the network runs. Read it from the chain, then publish.', 409);
      }
      const done = await setDeployedVisibility(id, body.visibility, who.name);
      if (!done) return bad('Not found', 404);
      await logAdmin('deployedcontracts.visibility', { contractId: id, visibility: body.visibility, by: who.name });
      return NextResponse.json({ ok: true, contracts: await listDeployed() }, { headers: HEADERS });
    }
    if (body.action === 'hash') {
      const id = typeof body.contractId === 'string' ? body.contractId.trim() : '';
      if (!isContractId(id)) return bad('Invalid contract id');
      const row = (await listDeployed()).find((x) => x.contractId === id);
      if (!row) return bad('Not found', 404);
      const r = await readWasmHash(id);
      if (!r.ok) {
        if (r.reason === 'unreachable') return bad('The network did not answer, try again', 502);
        if (r.reason === 'not_found') return bad('The contract was not found on the network', 422);
        // r.reason === 'not_wasm'
        return bad('This contract does not run a wasm file', 422);
      }
      await setDeployedHash(id, r.hash, who.name);
      await logAdmin('deployedcontracts.hash', { contractId: id, from: row.wasmHash, to: r.hash, by: who.name });
      return NextResponse.json({ ok: true, contracts: await listDeployed() }, { headers: HEADERS });
    }
    if (body.action === 'arbiters') {
      // Reads who the network says the arbiters are (read only) and records them, so the registry (and the commands of the emergency tab) match what is live.
      const id = typeof body.contractId === 'string' ? body.contractId.trim() : '';
      if (!isContractId(id)) return bad('Invalid contract id');
      const row = (await listDeployed()).find((x) => x.contractId === id);
      if (!row) return bad('Not found', 404);
      const live = await readSettings(id);
      if (live.read === 'unreachable') return bad('The network did not answer, try again', 502);
      if (live.read === 'not_found') return bad('The contract was not found on the network', 422);
      const got = arbitersFromChain(row.kind, { arbiters: row.arbiters, threshold: row.threshold }, live.settings);
      if (!got.ok) return bad(got.reason === 'not_deal' ? 'Only a deal contract holds arbiters here' : got.reason === 'unread' ? 'The network did not give the arbiters and the quorum' : 'The settings on the network are not valid', 422);
      if (got.changed) {
        await setDeployedArbiters(id, got.arbiters, got.threshold, who.name);
        await logAdmin('deployedcontracts.arbiters', { contractId: id, from: { arbiters: row.arbiters, threshold: row.threshold }, to: { arbiters: got.arbiters, threshold: got.threshold }, by: who.name });
      }
      return NextResponse.json({ ok: true, changed: got.changed, waiting: got.waiting, contracts: await listDeployed() }, { headers: HEADERS });
    }
    return bad('Invalid request');
  } catch (err) {
    console.error('[admin/deployed-contracts] error:', err);
    return bad('Server error', 500);
  }
}
