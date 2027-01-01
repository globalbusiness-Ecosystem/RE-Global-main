import 'server-only';
import type { Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';

/** Where a buyer's right in a listing is recorded. */
export const OWNERSHIP_RECORDS = ['ownerships'];
export const BUYER_RECORDS = ['ownerships', 'share_holdings', 'bookings'];

/** True while one of these collections still holds a record on the listing that was not cancelled. Read inside the caller's transaction. */
export async function hasBuyerRecords(tx: Transaction, listingId: string, collections = BUYER_RECORDS): Promise<boolean> {
  for (const c of collections) {
    const snap = await tx.get(adminDb.collection(c).where('propertyId', '==', listingId));
    if (snap.docs.some((d) => d.data().status !== 'cancelled')) return true;
  }
  return false;
}
