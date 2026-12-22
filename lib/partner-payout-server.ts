import 'server-only';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { payoutPath, readPayout, type Payout, type PayoutPath } from '@/lib/partner-payout';

type Doc = Record<string, unknown>;

/** The partner's own view: the path they are on and what they saved (empty when nothing yet). */
export function payoutView(p: Doc): { path: PayoutPath; method: string; details: string } {
  const path = payoutPath(p.uid);
  const saved = readPayout(p.payout);
  return { path, method: saved?.method ?? (path === 'pi' ? 'pi' : ''), details: saved?.details ?? '' };
}

export async function savePayout(username: string, payout: Payout): Promise<void> {
  await adminDb.collection('partners').doc(username).set({ payout, payoutUpdatedAt: Timestamp.now() }, { merge: true });
}

/** For the admin: how each of these partners is paid. One read per partner, capped. */
export async function payoutsFor(usernames: string[]): Promise<Record<string, { path: PayoutPath; method: string; details: string }>> {
  const out: Record<string, { path: PayoutPath; method: string; details: string }> = {};
  await Promise.all([...new Set(usernames)].slice(0, 100).map(async (u) => {
    try {
      const s = await adminDb.collection('partners').doc(u).get();
      if (s.exists) out[u] = payoutView(s.data() as Doc);
    } catch { /* one unreadable partner does not hide the others */ }
  }));
  return out;
}
