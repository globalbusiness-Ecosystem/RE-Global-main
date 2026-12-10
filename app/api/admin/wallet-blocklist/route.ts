import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { admit, cleanReason, normalizeAddress, MAX_PARTIES } from '@/lib/wallet-gate';
import { changeBlocklist, getBlocklist, isRealAddress } from '@/lib/wallet-blocklist-server';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// GET lists the blocked wallets. POST { action: 'add', address, reason } | { action: 'remove', address } | { action: 'check', parties: [{ role, address }] }.
// Nothing is sent to the chain: the list only decides what this app will help with.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const entries = await getBlocklist();
  if (!entries) return bad('The list could not be read, try again', 503);
  return NextResponse.json({ ok: true, entries }, { headers: HEADERS });
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const who = await adminWho(req);
  if (!who) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const action = body && typeof body.action === 'string' ? body.action : '';
  try {
    if (action === 'check') {
      const parties = Array.isArray(body.parties) ? body.parties.slice(0, MAX_PARTIES + 5) : [];
      return NextResponse.json({ ok: true, verdict: admit(parties, await getBlocklist()) }, { headers: HEADERS });
    }
    const address = normalizeAddress(body?.address);
    if (!address || !isRealAddress(address)) return bad('Not a valid wallet address');
    if (action === 'add') {
      const reason = cleanReason(body.reason);
      if (reason.length < 3) return bad('A reason is needed');
      const r = await changeBlocklist({ kind: 'add', address, reason, by: who.name });
      if (r === 'full') return bad('The list is full', 409);
      if (r === 'added') await logAdmin('walletblock.add', { address, reason, by: who.name });
      return NextResponse.json({ ok: true, result: r, entries: await getBlocklist() }, { headers: HEADERS });
    }
    if (action === 'remove') {
      const r = await changeBlocklist({ kind: 'remove', address });
      if (r === 'removed') await logAdmin('walletblock.remove', { address, by: who.name });
      return NextResponse.json({ ok: true, result: r, entries: await getBlocklist() }, { headers: HEADERS });
    }
    return bad('Invalid request');
  } catch (err) {
    console.error('[admin/wallet-blocklist] error:', err);
    return bad('Server error', 500);
  }
}
