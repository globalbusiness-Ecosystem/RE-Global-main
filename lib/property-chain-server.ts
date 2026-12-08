import 'server-only';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';

// Firestore: property_chain/{propertyId} = { contractId }. The tie between a property and the contract on the chain that guards it.
// It holds no key and sends nothing. An empty contractId removes the tie.
const col = () => adminDb.collection('property_chain');

export async function listLinks(): Promise<Record<string, string>> {
  const snap = await col().limit(1000).get();
  const out: Record<string, string> = {};
  for (const d of snap.docs) { const c = d.data().contractId; if (typeof c === 'string' && c) out[d.id] = c; }
  return out;
}

export async function setLink(propertyId: string, contractId: string | null, by: string): Promise<void> {
  const ref = col().doc(propertyId);
  if (!contractId) { await ref.delete(); return; }
  await ref.set({ contractId, updatedAt: Timestamp.now(), updatedBy: by });
}
