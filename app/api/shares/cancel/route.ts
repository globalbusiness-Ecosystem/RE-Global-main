import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { verifyPiAccessToken, AuthError } from '@/lib/pi-auth';
import { rateLimited } from '@/lib/rate-guard';
import { investorCancelHolding } from '@/lib/share-cancel-server';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

async function authed(req: NextRequest) {
  try {
    return { user: await verifyPiAccessToken(req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')) };
  } catch (err) {
    return { res: NextResponse.json({ error: 'Not authenticated' }, { status: err instanceof AuthError ? err.status : 401, headers: NO_STORE }) };
  }
}

// ?paymentId=... -> what cancelling this purchase would do (nothing is changed): the amount that would be queued back, and the days left.
export async function GET(req: NextRequest) {
  const a = await authed(req);
  if (a.res) return a.res;
  const limited = await rateLimited('share-cancel-quote', a.user!.uid, 60, 10 * 60 * 1000);
  if (limited) return limited;
  try {
    const r = await investorCancelHolding(a.user!.uid, req.nextUrl.searchParams.get('paymentId'), { dryRun: true });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: NO_STORE });
    return NextResponse.json({ ok: true, amount: r.amount, shares: r.shares, daysLeft: r.daysLeft }, { headers: NO_STORE });
  } catch (err) {
    console.error('[shares/cancel] quote error:', err);
    return NextResponse.json({ error: 'Server error' }, { status: 500, headers: NO_STORE });
  }
}

// { paymentId } cancels the investor's own purchase: the shares go back to the property and a refund of the same amount is queued for the same investor.
export async function POST(req: NextRequest) {
  const a = await authed(req);
  if (a.res) return a.res;
  const limited = await rateLimited('share-cancel', a.user!.uid, 10, 60 * 60 * 1000);
  if (limited) return limited;
  const body = await req.json().catch(() => null);
  try {
    const r = await investorCancelHolding(a.user!.uid, body?.paymentId);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: NO_STORE });
    return NextResponse.json({ ok: true, refund: r.amount, shares: r.shares }, { headers: NO_STORE });
  } catch (err) {
    console.error('[shares/cancel] cancel error:', err);
    return NextResponse.json({ error: 'Server error' }, { status: 500, headers: NO_STORE });
  }
}
