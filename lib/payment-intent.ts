import 'server-only';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import type { Quote } from '@/lib/property-price';

// What the server priced when it approved a payment. The record is written at signing time against this, so a price, rate
// or share change made after the buyer paid can never leave them with a payment and nothing recorded.
const ref = (paymentId: string) => adminDb.collection('payment_intents').doc(paymentId);

export async function saveIntent(paymentId: string, propertyId: string, quote: Quote): Promise<void> {
  // JSON round trip: Firestore refuses undefined fields.
  await ref(paymentId).set({ propertyId, quote: JSON.parse(JSON.stringify(quote)), createdAt: Timestamp.now() });
}

/** The quote approved for this payment and listing, or null (approved before this was kept): the caller then prices it again. */
export async function readIntent(paymentId: string, propertyId: string): Promise<Quote | null> {
  const d = (await ref(paymentId).get()).data();
  return d && d.propertyId === propertyId && d.quote ? (d.quote as Quote) : null;
}
