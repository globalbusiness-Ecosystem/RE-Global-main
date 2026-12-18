import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin-guard';
import { ADDRESS, ASSET_CODE, MAX_ADDRESSES, summarize } from '@/lib/wallet-ready';
import { readWallets } from '@/lib/wallet-ready-server';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// POST { code, issuer, addresses } tells which wallets can receive the asset (a trustline), straight from Horizon. Read only: no key, nothing is sent.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const code = body && typeof body.code === 'string' ? body.code.trim() : '';
  const issuer = body && typeof body.issuer === 'string' ? body.issuer.trim() : '';
  const list: unknown = body?.addresses;
  if (!ASSET_CODE.test(code) || !ADDRESS.test(issuer) || !Array.isArray(list) || list.length < 1 || list.length > MAX_ADDRESSES) return bad('Invalid request');
  const addresses = [...new Set(list.map((x) => (typeof x === 'string' ? x.trim() : '')))];
  if (addresses.some((a) => !ADDRESS.test(a))) return bad('Invalid request');
  try {
    const rows = await readWallets(addresses, code, issuer);
    return NextResponse.json({ ok: true, code, issuer, rows, summary: summarize(rows) }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/wallet-readiness] error:', err);
    return bad('Server error', 500);
  }
}
