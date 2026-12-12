import 'server-only';
import { adminDb } from '@/lib/firebase-admin';
import { MAX_DRILLS, cleanDrills, type DrillEntry } from '@/lib/drill';

// settings/emergencyDrills { entries }: written by the admin route only (owner). Append only: a drill is never edited or removed from the app.
const ref = () => adminDb.collection('settings').doc('emergencyDrills');

/** The log, or null when it could not be read. */
export async function getDrills(): Promise<DrillEntry[] | null> {
  try { return cleanDrills((await ref().get()).data()?.entries); } catch { return null; }
}

/** Adds one drill in one transaction, keeping the newest MAX_DRILLS. */
export async function addDrill(e: DrillEntry): Promise<void> {
  await adminDb.runTransaction(async (tx) => {
    const list = cleanDrills((await tx.get(ref())).data()?.entries);
    tx.set(ref(), { entries: [...list, e].slice(-MAX_DRILLS) });
  });
}
