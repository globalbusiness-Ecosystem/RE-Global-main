import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { verifyPiAccessToken, AuthError } from '@/lib/pi-auth';
import { rateLimited } from '@/lib/rate-guard';
import { personAccounts } from '@/lib/person-store';
import { MAX_LINKED_ACCOUNTS } from '@/lib/person-link';

export const dynamic = 'force-dynamic';

// The signed-in person's properties, shares and money owed (proven by their access token), under every account linked to them.
// Linking needs a code from each account, so the person proved both are theirs. Bookings and reviews stay per account (they have actions).
export async function GET(req: NextRequest) {
  let user;
  try {
    user = await verifyPiAccessToken(req.headers.get('authorization')?.replace(/^Bearer\s+/i, ''));
  } catch (err) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: err instanceof AuthError ? err.status : 401 });
  }
  const limited = await rateLimited('my-properties', user.uid, 60, 10 * 60 * 1000);
  if (limited) return limited;
  try {
    const accounts = await personAccounts(user.uid, user.username);
    const uids = Array.from(new Set([user.uid, ...accounts.map((a) => a.uid)])).filter((u) => u && !u.includes('/')).slice(0, MAX_LINKED_ACCOUNTS);
    const many = async (col: string) => (await Promise.all(uids.map((u) => adminDb.collection(col).where('uid', '==', u).get()))).flatMap((s) => s.docs);
    const items = (await many('ownerships'))
      .map((d) => {
        const { uid: _uid, createdAt, ...rest } = d.data() as Record<string, any>;
        void _uid;
        return { id: d.id, ...rest, createdAt: createdAt?.toDate ? createdAt.toDate().toISOString() : null };
      })
      .sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const bsnap = await adminDb.collection('bookings').where('uid', '==', user.uid).get();
    const bookings = bsnap.docs
      .map((d) => {
        const { uid: _u, createdAt, ...rest } = d.data() as Record<string, any>;
        void _u;
        return { id: d.id, ...rest, createdAt: createdAt?.toDate ? createdAt.toDate().toISOString() : null };
      })
      .sort((a: any, b: any) => String(b.start).localeCompare(String(a.start)));
    // Which finished stays this guest already reviewed (the review id is the booking id).
    const rsnap = await adminDb.collection('stay_reviews').where('uid', '==', user.uid).get();
    const reviewedIds = new Set(rsnap.docs.map((d) => d.id));
    // The host's public reply to the guest's own review, so the guest sees the answer.
    const hostReplies = new Map(rsnap.docs.map((d) => [d.id, String((d.data() as Record<string, unknown>).reply ?? '')]));
    const bookingsOut = bookings.map((b: any) => ({ ...b, reviewed: reviewedIds.has(b.id), hostReply: hostReplies.get(b.id) || '' }));
    const holdings = (await many('share_holdings'))
      .map((d) => {
        const { uid: _h, createdAt, ...rest } = d.data() as Record<string, any>;
        // own: held by the account that is signed in now (only those can be cancelled from here)
        return { id: d.id, ...rest, own: _h === user.uid, createdAt: createdAt?.toDate ? createdAt.toDate().toISOString() : null };
      })
      .sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)));
    // Money the platform owes this user (refunds and resale proceeds), paid by the admin by hand.
    const payouts = (await many('payouts'))
      .map((d) => {
        const x = d.data() as Record<string, any>;
        return { id: d.id, kind: x.kind, amount: Number(x.amount) || 0, status: x.status, createdAt: x.createdAt?.toDate ? x.createdAt.toDate().toISOString() : null, paidAt: x.paidAt?.toDate ? x.paidAt.toDate().toISOString() : null };
      })
      .sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return NextResponse.json({ items, bookings: bookingsOut, holdings, payouts }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[my-properties] error:', err);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
