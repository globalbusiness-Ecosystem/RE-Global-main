import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin-guard';
import { isPlatformId } from '@/lib/onchain-link';
import { chainFindings, dbFindings, orphanRefs, recordFindings } from '@/lib/deal-snapshot';
import { loadTies, readDeal } from '@/lib/deal-reconcile-server';
import { isOpenState, walletsToCheck } from '@/lib/deal-wallets';
import { readAssetOf } from '@/lib/token-asset-server';
import { readWallets } from '@/lib/wallet-ready-server';
import { summarize } from '@/lib/wallet-ready';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// GET lists every tied deal with what our own records say (no network). POST { platformId } also reads that one deal from the chain.
// Read only on both sides: it writes nothing to the database and sends nothing to the chain.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });
const unauth = () => NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauth();
  try {
    const { ties, refs } = await loadTies();
    const byDeal = new Map(refs.map((r) => [`${r.contractId}:${r.dealId}`, r]));
    const rows = ties.map((t) => ({ ...t, findings: dbFindings(t, byDeal.get(`${t.contractId}:${t.dealId}`)) }));
    return NextResponse.json({ ok: true, rows, orphans: orphanRefs(refs, ties) }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/deal-reconcile] read error:', err);
    return bad('Server error', 500);
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauth();
  const body = await req.json().catch(() => null);
  const platformId = body && typeof body.platformId === 'string' ? body.platformId.trim() : '';
  if (!isPlatformId(platformId)) return bad('Invalid request');
  try {
    const { ties, refs } = await loadTies();
    const t = ties.find((x) => x.platformId === platformId);
    if (!t) return bad('This contract is not tied to a deal', 404);
    const ref = refs.find((r) => r.contractId === t.contractId && r.dealId === t.dealId);
    const c = await readDeal(t.contractId, t.dealId);
    const findings = [...dbFindings(t, ref), ...chainFindings(c.read, c.snapshot, Math.floor(Date.now() / 1000)), ...recordFindings(c.snapshot, t.status)];
    const s = c.snapshot;
    const snapshot = s ? { state: s.state, price: s.price.toString(), deadline: s.deadline, disputedAt: s.disputedAt, payees: s.payees, feeBps: s.feeBps, milestones: s.milestones.map((m) => ({ amount: m.amount.toString(), state: m.state })) } : null;
    // Can every wallet this deal pays receive its token? A wallet without a trustline would break every split to it. Read only.
    let wallets: Record<string, unknown> | null = null;
    if (c.parties && c.snapshot && !isOpenState(c.snapshot.state)) wallets = { state: 'closed' };
    else if (c.parties) {
      const list = walletsToCheck(c.parties);
      const a = await readAssetOf(c.parties.token);
      if (a.read !== 'ok' || a.asset === null) wallets = { state: 'unreadable' };
      else if (a.asset === 'native' || list.length === 0) wallets = { state: 'not_needed' };
      else { const rows = await readWallets(list, a.asset.code, a.asset.issuer); wallets = { state: 'checked', asset: a.asset, rows, summary: summarize(rows) }; }
    }
    return NextResponse.json({ ok: true, platformId, read: c.read, snapshot, findings, wallets }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/deal-reconcile] error:', err);
    return bad('Server error', 500);
  }
}
