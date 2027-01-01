import 'server-only';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import type { Quote } from '@/lib/property-price';
import { confirmBooking } from '@/lib/booking-calendar';
import { confirmShares } from '@/lib/share-inventory';
import { finalizeSale } from '@/lib/property-reserve';
import { getLegalProfile } from '@/lib/legal-server';
import { accrueForContract } from '@/lib/partners-server';
import { identityFor, privateRef } from '@/lib/contract-private-store';
import { hashContract, signContractHash } from '@/lib/contract-signing';
import { buildContractText } from '@/lib/contract-framework';
import { getContractTerms } from '@/lib/contract-terms-server';
import { getOwnerLine } from '@/lib/property-owner-server';
import { markIntent } from '@/lib/payment-intent';
import { cleanText } from '@/lib/contract-guard';
import { unitRefOf, type UnitRef } from '@/lib/project-units';

export type Purchase = {
  paymentId: string; txid: string; propertyId: string; clientTitle: unknown;
  user: { uid: string; username: string };
  quote: Quote; paidAmount: number; paidType: 'buy' | 'rent' | 'invest' | 'tokenized';
  secretKey: string; publicKey: string;
};
export type PurchaseResult = { conflict: true } | { conflict: false; record: Record<string, unknown>; recorded: boolean; review: boolean };

/**
 * Signs the contract of a COMPLETED and already verified Pi payment and records what was bought. The one path for both the
 * buyer's own request and the recovery of a payment that never reached it. Safe to repeat: every record is keyed by the payment.
 */
export async function recordPurchase(p: Purchase): Promise<PurchaseResult> {
  const { paymentId, txid, propertyId, user, quote, paidAmount, paidType, secretKey, publicKey } = p;
  // 3) Property title: prefer our own record; fall back to a sanitised client value.
  let propertyTitle = cleanText(p.clientTitle, 150);
  let propertyCountry = '';
  let propertyShariah = false;
  let unit: UnitRef | null = null;
  if (!propertyId.includes('/')) {
    try {
      const snap = await Promise.race([
        adminDb.collection('properties').doc(propertyId).get(),
        new Promise<null>((r) => setTimeout(() => r(null), 3000)),
      ]);
      const t = snap && snap.exists ? cleanText(snap.data()?.title, 150) : '';
      if (t) propertyTitle = t;
      if (snap && snap.exists && typeof snap.data()?.country === 'string') propertyCountry = snap.data()?.country;
      if (snap && snap.exists) propertyShariah = snap.data()?.shariah === true;
      if (snap && snap.exists) unit = unitRefOf(snap.data());
    } catch {
      /* use client title */
    }
  }
  if (!propertyTitle) propertyTitle = `Property ${propertyId}`;
  const legal = await getLegalProfile(propertyCountry);
  const termsOverrides = await getContractTerms();
  const ownerLine = await getOwnerLine(propertyId);
  const identity = await identityFor(user.uid); // null unless this buyer passed the Platform's KYC

  // 4) One payment -> one signed contract. Repeat calls return the stored one.
  const ref = adminDb.collection('signed_contracts').doc(paymentId);
  // Public, verifiable copy (read by /verify/[id] and the user's Contracts page).
  // Same id as the payment, so this is idempotent too.
  const publicRef = adminDb.collection('contracts').doc(paymentId);
  const toPublicDoc = (r: Record<string, any>) => ({
    propertyId: r.propertyId,
    propertyTitle: r.propertyTitle,
    ...(r.unit ? { unit: r.unit } : {}),
    buyerUsername: r.buyerUsername,
    sellerUsername: 'RE-Global-Platform',
    type: r.type,
    amount: r.amount,
    currency: r.currency,
    status: 'completed',
    paymentId,
    txid: r.txid ?? txid,
    contractText: r.contractText,
    contractHash: r.contractHash,
    platformSignature: r.platformSignature,
    platformPublicKey: r.platformPublicKey,
    signedAt: r.signedAt,
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  });
  {
    const result = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const publicSnap = await tx.get(publicRef);
      if (snap.exists) {
        const d = snap.data()!;
        if (d.uid !== user.uid) return { conflict: true as const };
        if (!publicSnap.exists) tx.set(publicRef, toPublicDoc(d));
        return { record: d };
      }
      const contractId = `${paymentId}-${Date.now().toString(36)}`;
      const contractText = buildContractText({
        contractId,
        propertyId,
        propertyTitle,
        buyerUsername: user.username,
        sellerUsername: 'RE-Global-Platform',
        type: paidType,
        amount: paidAmount,
        currency: 'Pi',
        paymentId,
        txid,
        booking: quote.booking ? { start: quote.booking.start, end: quote.booking.end, nights: quote.booking.nights } : undefined,
        shares: quote.shares ? { count: quote.shares.count, totalShares: quote.shares.totalShares } : undefined,
        legal: { statusLine: legal.statusLine, governingLaw: legal.governingLaw, extraClause: legal.extraClause },
        identity: identity?.proof,
      }, { shariah: propertyShariah, overrides: termsOverrides, owner: ownerLine });
      const contractHash = hashContract(contractText);
      const record = {
        uid: user.uid,
        contractId,
        contractText,
        contractHash,
        platformSignature: signContractHash(contractHash, secretKey),
        platformPublicKey: publicKey,
        signedAt: new Date().toISOString(),
        buyerUsername: user.username,
        amount: paidAmount,
        currency: 'Pi',
        type: paidType,
        propertyId,
        propertyTitle,
        txid,
        ...(unit ? { unit } : {}),
      };
      tx.set(ref, record);
      if (identity) tx.set(privateRef(paymentId), identity.record);
      tx.set(publicRef, toPublicDoc(record));
      return { record };
    });

    if ('conflict' in result) return { conflict: true };
    // Mark the property sold and record the owner (idempotent; a failure makes the client retry the whole call).
    // Whether the thing paid for is now on record (shares and dates have their own record; a sale marks the listing).
    let recorded = true;
    let review = false;
    const note = (r: { recorded: boolean; status?: string }) => { recorded = r.recorded; review = r.status === 'review'; };
    if (quote.shares) {
      note(await confirmShares({
        propertyId, uid: user.uid, username: user.username, paymentId,
        contractId: String((result.record as Record<string, unknown>).contractId ?? ''),
        propertyTitle, propertyType: quote.shares.type, count: quote.shares.count, totalShares: quote.shares.totalShares, amount: paidAmount,
      }));
    }
    if (quote.booking) {
      note(await confirmBooking({
        propertyId, uid: user.uid, username: user.username, paymentId,
        contractId: String((result.record as Record<string, unknown>).contractId ?? ''),
        propertyTitle, propertyType: quote.booking.type, start: quote.booking.start, end: quote.booking.end,
        nights: quote.booking.nights, amount: paidAmount, guests: quote.booking.guests,
      }));
    }
    const sale = await finalizeSale({
      propertyId,
      uid: user.uid,
      username: user.username,
      paymentId,
      contractId: String((result.record as Record<string, unknown>).contractId ?? ''),
      propertyTitle,
      amount: paidAmount,
      currency: 'Pi',
    });
    if (sale.recorded && sale.status === 'review') review = true;
    // A partner's commission is written at the moment of the sale (best effort: it never affects the sale).
    await accrueForContract(paymentId);
    // The recovery job skips what is recorded. Best effort: if this fails it records again, which changes nothing.
    await markIntent(paymentId, recorded && !review ? 'recorded' : 'attention', recorded ? (review ? 'needs_refund_or_review' : '') : 'not_recorded').catch(() => undefined);
    return { conflict: false, record: result.record as Record<string, unknown>, recorded, review };
  }
}
