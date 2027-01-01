import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/market-auth';
import { rateLimited } from '@/lib/rate-guard';
import { recoverMine } from '@/lib/payment-recovery-server';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

// Called after sign-in: records the caller's own payments that went through but never reached the recording step.
export async function POST(req: NextRequest) {
  const user = await requireUser(req);
  if (user instanceof NextResponse) return user;
  const limited = await rateLimited('recover', user.uid, 6, 10 * 60 * 1000);
  if (limited) return limited;
  try {
    return NextResponse.json({ ok: true, ...(await recoverMine(user.uid)) }, { headers: NO_STORE });
  } catch (err) {
    console.error('[payments/recover] error:', err);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500, headers: NO_STORE });
  }
}
