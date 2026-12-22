import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { verifyPiAccessToken, AuthError } from '@/lib/pi-auth';
import { rateLimited } from '@/lib/rate-guard';
import { getPartner } from '@/lib/partners-server';
import { parsePayout, payoutPath } from '@/lib/partner-payout';
import { savePayout, payoutView } from '@/lib/partner-payout-server';

export const dynamic = 'force-dynamic';
const HEADERS = { 'Cache-Control': 'no-store' };

// { method, details }: an approved partner saves how they want to be paid. The details are shown only to the admin who pays.
export async function PUT(req: NextRequest) {
  let user;
  try {
    user = await verifyPiAccessToken(req.headers.get('authorization')?.replace(/^Bearer\s+/i, ''));
  } catch (err) {
    const status = err instanceof AuthError ? err.status : 401;
    return NextResponse.json({ error: 'Not authenticated' }, { status, headers: HEADERS });
  }
  const limited = await rateLimited('partners-payout', user.uid, 10, 60 * 1000);
  if (limited) return limited;
  try {
    const p = await getPartner(user.username);
    if (!p || p.status !== 'approved') return NextResponse.json({ error: 'Not an approved partner' }, { status: 403, headers: HEADERS });
    const payout = parsePayout(payoutPath(p.uid), await req.json().catch(() => null));
    if (!payout) return NextResponse.json({ error: 'Invalid payout' }, { status: 400, headers: HEADERS });
    await savePayout(user.username, payout);
    return NextResponse.json({ ok: true, payout: payoutView({ ...p, payout }) }, { headers: HEADERS });
  } catch (err) {
    console.error('[partners/payout] error:', err);
    return NextResponse.json({ error: 'Server error' }, { status: 500, headers: HEADERS });
  }
}
