import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin-guard';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { readBalances } from '@/lib/balances-server';
import { knownFrom, parseAddresses, sortHolds, type WalletRead } from '@/lib/wallet-balances';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// GET lists the wallets the platform knows (the arbiters of the active contracts), no network.
// POST { addresses } reads what each wallet holds, straight from Horizon. Read only on every side: no key, nothing is signed or sent.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });
const unauth = () => NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauth();
  try {
    const rows = (await listDeployed()).filter((c) => c.status !== 'retired');
    return NextResponse.json({ ok: true, known: knownFrom(rows) }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/wallet-balances] read error:', err);
    return bad('Server error', 500);
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauth();
  const body = await req.json().catch(() => null);
  const addresses = parseAddresses(body?.addresses);
  if (!addresses) return bad('Invalid request');
  try {
    const wallets: WalletRead[] = [];
    for (let i = 0; i < addresses.length; i += 4) {
      const part = await Promise.all(addresses.slice(i, i + 4).map(async (address) => { const w = await readBalances(address); return { address, read: w.read, balances: sortHolds(w.balances) }; }));
      wallets.push(...part);
    }
    return NextResponse.json({ ok: true, wallets }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/wallet-balances] error:', err);
    return bad('Server error', 500);
  }
}
