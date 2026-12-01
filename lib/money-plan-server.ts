import 'server-only';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { defaultPlan, loadPlan, type MoneyPlan } from '@/lib/money-plan';

// The owner's saved money plan (Firestore settings/moneyPlan). Nothing in the payment paths reads it yet.
// Reading never throws: if Firestore is slow, down, or holds something that does not pass the rules, the starting plan is used (nothing opens up).

const planRef = () => adminDb.collection('settings').doc('moneyPlan');
const historyRef = () => adminDb.collection('money_plan_history');

export async function getMoneyPlan(): Promise<{ plan: MoneyPlan; revision: number }> {
  try {
    const snap = await Promise.race([
      planRef().get(),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('money plan timeout')), 3000)),
    ]);
    if (!snap.exists) return { plan: defaultPlan(), revision: 0 };
    return { plan: loadPlan(snap.data()?.plan), revision: Math.floor(Number(snap.data()?.revision)) || 0 };
  } catch {
    return { plan: defaultPlan(), revision: 0 };
  }
}

export async function planHistory(): Promise<{ revision: number; savedAt: string; note: string; by: string }[]> {
  const snap = await historyRef().orderBy('revision', 'desc').limit(20).get();
  return snap.docs.map((d) => {
    const x = d.data();
    return { revision: Number(x.revision) || 0, savedAt: String(x.savedAt ?? ''), note: String(x.note ?? ''), by: String(x.by ?? '') };
  });
}

/** Saves a plan that already passed validatePlan as the next revision, and keeps a copy in the history. */
export async function publishMoneyPlan(plan: MoneyPlan, note: string, by: string): Promise<number> {
  const ref = planRef();
  const savedAt = new Date().toISOString();
  return adminDb.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const revision = (s.exists ? Math.floor(Number(s.data()?.revision)) || 0 : 0) + 1;
    tx.set(ref, { revision, plan, updatedAt: Timestamp.now() });
    tx.set(historyRef().doc(String(revision).padStart(6, '0')), { revision, plan, savedAt, note, by });
    return revision;
  });
}

export async function planAtRevision(n: number): Promise<unknown | null> {
  const s = await historyRef().doc(String(n).padStart(6, '0')).get();
  return s.exists ? s.data()?.plan ?? null : null;
}
