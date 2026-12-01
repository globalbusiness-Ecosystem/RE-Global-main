import 'server-only';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { effectiveMode, platformMode, type PlatformMode } from '@/lib/platform-mode';

// The mode chosen with the owner's button (Firestore settings/platformMode). It can only LOWER what the Vercel ceiling allows.
// Reading never throws: if Firestore is slow, down, or holds something unknown, the chosen mode is SANDBOX (nothing opens up).

const ref = () => adminDb.collection('settings').doc('platformMode');
const historyRef = () => adminDb.collection('platform_mode_history');

export type ModeState = { ceiling: PlatformMode; chosen: PlatformMode; effective: PlatformMode; revision: number; by: string; at: string };

const strict = (v: unknown): PlatformMode => (v === 'SOFT_LAUNCH' || v === 'LIVE' ? v : 'SANDBOX');

export async function getModeState(): Promise<ModeState> {
  const ceiling = platformMode();
  try {
    const snap = await Promise.race([
      ref().get(),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('platform mode timeout')), 3000)),
    ]);
    const d = snap.exists ? snap.data() ?? {} : {};
    const chosen = strict(d.mode);
    return { ceiling, chosen, effective: effectiveMode(ceiling, chosen), revision: Math.floor(Number(d.revision)) || 0, by: String(d.by ?? ''), at: String(d.at ?? '') };
  } catch {
    return { ceiling, chosen: 'SANDBOX', effective: 'SANDBOX', revision: 0, by: '', at: '' };
  }
}

/** The mode in force right now. Everything that pays real money asks this, never PLATFORM_MODE directly. */
export async function getEffectiveMode(): Promise<PlatformMode> {
  return (await getModeState()).effective;
}

export async function modeHistory(): Promise<{ revision: number; from: string; to: string; at: string; by: string; note: string }[]> {
  const snap = await historyRef().orderBy('revision', 'desc').limit(20).get();
  return snap.docs.map((d) => {
    const x = d.data();
    return { revision: Number(x.revision) || 0, from: String(x.from ?? ''), to: String(x.to ?? ''), at: String(x.at ?? ''), by: String(x.by ?? ''), note: String(x.note ?? '') };
  });
}

/** Saves the new chosen mode as the next revision and keeps a copy in the history, in one transaction. */
export async function setChosenMode(to: PlatformMode, by: string, note: string): Promise<number> {
  const at = new Date().toISOString();
  return adminDb.runTransaction(async (tx) => {
    const s = await tx.get(ref());
    const revision = (s.exists ? Math.floor(Number(s.data()?.revision)) || 0 : 0) + 1;
    const from = strict(s.exists ? s.data()?.mode : 'SANDBOX');
    tx.set(ref(), { mode: to, revision, by, at, updatedAt: Timestamp.now() });
    tx.set(historyRef().doc(String(revision).padStart(6, '0')), { revision, from, to, at, by, note });
    return revision;
  });
}
