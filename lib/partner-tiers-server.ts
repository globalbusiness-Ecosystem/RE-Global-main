import 'server-only';
import { adminDb } from '@/lib/firebase-admin';
import { readTierRules, tierFor, tierProgress, tierRate, type TierRules } from '@/lib/partner-tiers';

const LIMIT = 1000;

export async function getTierRules(): Promise<TierRules> {
  try {
    const snap = await adminDb.collection('settings').doc('partnerProgram').get();
    return readTierRules(snap.exists ? (snap.data() as Record<string, unknown>).tiers : null);
  } catch {
    return readTierRules(null);
  }
}

// Completed deals counted for a partner: one per commission line that was not voided.
export async function countDeals(username: string): Promise<number> {
  const s = await adminDb.collection('partnerCommissions').where('partner', '==', username).limit(LIMIT).get();
  return s.docs.filter((d: { data: () => Record<string, unknown> }) => d.data().status !== 'void').length;
}

/** The percentage for a partner's next commission line. Best effort: when the count cannot be read, the base rate applies. */
export async function tieredRate(username: string, base: number): Promise<number> {
  try {
    const rules = await getTierRules();
    return tierRate(base, tierFor(await countDeals(username), rules), rules);
  } catch {
    return base;
  }
}

/** What the partner sees: level, deals, next level, and the rate that applies now. Null when it cannot be worked out. */
export async function tierView(username: string, base: number) {
  try {
    const rules = await getTierRules();
    const p = tierProgress(await countDeals(username), rules);
    return { ...p, rate: tierRate(base, p.tier, rules), silverAt: rules.silverAt, goldAt: rules.goldAt };
  } catch {
    return null;
  }
}
