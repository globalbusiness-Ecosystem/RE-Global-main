import 'server-only';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import type { Quote } from '@/lib/property-price';

// What the server knew when it approved a payment: who pays, for what, at what price. The purchase is recorded against
// this, so a later price change cannot strand a buyer, and a payment whose recording never happened can be found again.
const col = () => adminDb.collection('payment_intents');
const ref = (paymentId: string) => col().doc(paymentId);

export type IntentState = 'open' | 'recorded' | 'closed' | 'attention';
export type Intent = {
  paymentId: string; uid: string; username: string; state: IntentState; reason: string; createdMs: number; triedMs?: number;
} & ({ kind: 'property'; propertyId: string; quote: Quote } | { kind: 'resale'; listingId: string; amount: number });

type Buyer = { uid: string; username: string };
type What = { propertyId: string; quote: Quote } | { listingId: string; amount: number };

export async function saveIntent(paymentId: string, buyer: Buyer, what: What): Promise<void> {
  // JSON round trip: Firestore refuses undefined fields.
  const data = JSON.parse(JSON.stringify({ kind: 'listingId' in what ? 'resale' : 'property', uid: buyer.uid, username: buyer.username, ...what }));
  await ref(paymentId).set({ ...data, state: 'open', reason: '', createdMs: Date.now(), createdAt: Timestamp.now() });
}

/** The quote approved for this payment and listing, or null (approved before this was kept): the caller then prices it again. */
export async function readIntent(paymentId: string, propertyId: string): Promise<Quote | null> {
  const d = (await ref(paymentId).get()).data();
  return d && d.propertyId === propertyId && d.quote ? (d.quote as Quote) : null;
}

export async function markIntent(paymentId: string, state: IntentState, reason = ''): Promise<void> {
  const r = ref(paymentId);
  if (!(await r.get()).exists) return;
  await r.update({ state, reason, updatedAt: Timestamp.now() });
}

const asIntent = (d: { id: string; data(): unknown }) => ({ ...(d.data() as Omit<Intent, 'paymentId'>), paymentId: d.id }) as Intent;

/** A try that changed nothing: the payment goes to the back of the queue. */
export async function touchIntent(paymentId: string, now: number): Promise<void> {
  await ref(paymentId).update({ triedMs: now });
}

/** Payments still waiting to be recorded, the least recently tried first. One field in the filter, so no index is needed. */
export async function openIntents(limit: number): Promise<Intent[]> {
  const s = await col().where('state', '==', 'open').limit(500).get();
  return s.docs.map(asIntent).sort((a, b) => (a.triedMs ?? 0) - (b.triedMs ?? 0) || a.createdMs - b.createdMs).slice(0, limit);
}
export async function openIntentsOf(uid: string, limit: number): Promise<Intent[]> {
  const s = await col().where('uid', '==', uid).limit(200).get();
  return s.docs.map(asIntent).filter((i) => i.state === 'open').sort((a, b) => b.createdMs - a.createdMs).slice(0, limit);
}
export async function intentsToShow(): Promise<Intent[]> {
  const s = await col().where('state', 'in', ['open', 'attention']).limit(200).get();
  return s.docs.map(asIntent).sort((a, b) => b.createdMs - a.createdMs);
}
export async function oneIntent(paymentId: string): Promise<Intent | null> {
  const d = await ref(paymentId).get();
  return d.exists ? asIntent({ id: paymentId, data: () => d.data() }) : null;
}
