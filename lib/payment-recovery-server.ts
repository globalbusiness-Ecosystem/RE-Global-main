import 'server-only';
import { publicOf } from '@/lib/signing-keys';
import { isValidTxid, validatePiPayment, type PiPayment } from '@/lib/contract-guard';
import { validateResalePayment, type ResalePayment } from '@/lib/market-rules';
import { settleResale } from '@/lib/share-market';
import { signResaleContract } from '@/lib/resale-contract';
import { recordPurchase } from '@/lib/purchase-record';
import { markIntent, openIntents, openIntentsOf, touchIntent, type Intent } from '@/lib/payment-intent';
import { releaseReservation } from '@/lib/property-reserve';
import { releaseBooking } from '@/lib/booking-calendar';
import { releaseShares } from '@/lib/share-inventory';
import { releaseListing } from '@/lib/share-market';
import { alertReview } from '@/lib/admin-alert';

const PI_API = 'https://api.minepi.com/v2';
const DAY = 24 * 60 * 60 * 1000;
/** A payment with no transaction after this long was never paid. */
export const ABANDONED_AFTER_MS = 7 * DAY;
/** The buyer's own browser is still on it: the scheduled run leaves it alone. */
export const SETTLING_MS = 2 * 60 * 1000;
/** The scheduled run stops starting new payments after this long; the rest go first next time. */
const RUN_BUDGET_MS = 45_000;

export type Recovery = 'recorded' | 'waiting' | 'closed' | 'attention' | 'unreachable';

const pi = (path: string, init: RequestInit = {}) =>
  fetch(`${PI_API}/payments/${path}`, { ...init, headers: { Authorization: `Key ${process.env.PI_API_KEY}`, 'Content-Type': 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(10000) });

async function close(i: Intent, reason: string): Promise<Recovery> {
  await markIntent(i.paymentId, 'closed', reason);
  return 'closed';
}
// Money was paid and could not be recorded: a person has to look. Never dropped silently.
async function attention(i: Intent, reason: string): Promise<Recovery> {
  await markIntent(i.paymentId, 'attention', reason);
  await alertReview('دفعة مكتملة لم تُسجَّل', { 'رقم الدفع': i.paymentId, 'المستخدم': i.username, 'السبب': reason });
  return 'attention';
}
async function release(i: Intent) {
  if (i.kind === 'resale') return releaseListing(i.listingId, i.paymentId);
  await releaseReservation(i.propertyId, i.uid);
  await releaseBooking(i.propertyId, i.paymentId);
  await releaseShares(i.propertyId, i.paymentId);
}

/**
 * Finishes one approved payment from what Pi says about it. It records only money Pi has verified on the chain, for the
 * buyer and the price kept at approval; it never charges and never refunds. Safe to run any number of times.
 */
export async function recoverPayment(i: Intent, now = Date.now()): Promise<Recovery> {
  if (!process.env.PI_API_KEY) return 'unreachable';
  let payment: PiPayment;
  try {
    const res = await pi(encodeURIComponent(i.paymentId));
    if (res.status === 404) return now - i.createdMs > ABANDONED_AFTER_MS ? close(i, 'not_found') : 'waiting';
    if (!res.ok) return 'unreachable';
    payment = (await res.json()) as PiPayment;
  } catch {
    return 'unreachable';
  }
  if (payment.user_uid !== i.uid) return attention(i, 'payer_mismatch');

  const st = payment.status ?? {};
  const txid = payment.transaction?.txid;
  if (!st.transaction_verified || !isValidTxid(txid)) {
    if (st.cancelled || st.user_cancelled) {
      await release(i).catch(() => undefined);
      return close(i, 'cancelled');
    }
    return now - i.createdMs > ABANDONED_AFTER_MS ? close(i, 'never_paid') : 'waiting';
  }
  // The money moved. A payment marked cancelled after that needs a person.
  if (st.cancelled || st.user_cancelled) return attention(i, 'paid_but_cancelled');
  if (!st.developer_completed) {
    try {
      const res = await pi(`${encodeURIComponent(i.paymentId)}/complete`, { method: 'POST', body: JSON.stringify({ txid }) });
      if (!res.ok) return 'unreachable';
    } catch {
      return 'unreachable';
    }
    payment = { ...payment, status: { ...st, developer_completed: true } };
  }

  const user = { uid: i.uid, username: i.username };
  if (i.kind === 'resale') {
    const check = validateResalePayment(payment as ResalePayment, { uid: i.uid, txid, listingId: i.listingId, expectedAmount: i.amount });
    if (!check.ok) return attention(i, check.error ?? 'check_failed');
    const r = await settleResale({ paymentId: i.paymentId, buyerUid: i.uid, buyerName: i.username, listingId: i.listingId, amount: i.amount });
    if (!r.recorded) return attention(i, 'listing_gone');
    // 'review' means the listing went to someone else: settleResale has queued the refund.
    if (r.status === 'confirmed' && !(await signResaleContract({ paymentId: i.paymentId, txid, listingId: i.listingId, buyerName: i.username, amount: i.amount }))) return 'waiting';
    await markIntent(i.paymentId, 'recorded');
    return 'recorded';
  }

  const check = validatePiPayment(payment, { uid: i.uid, txid, propertyId: i.propertyId, expectedAmount: i.quote.amount });
  if (!check.ok) return attention(i, check.error ?? 'check_failed');
  const secretKey = process.env.PI_ISSUER_SECRET_KEY;
  const publicKey = publicOf(secretKey);
  if (!secretKey || !publicKey) return 'unreachable';
  const r = await recordPurchase({ paymentId: i.paymentId, txid, propertyId: i.propertyId, clientTitle: '', user, quote: i.quote, paidAmount: check.amount as number, paidType: check.type!, secretKey, publicKey });
  if (r.conflict) return attention(i, 'recorded_for_another_user');
  if (!r.recorded || r.review) {
    return attention(i, r.recorded ? 'needs_refund_or_review' : 'not_recorded');
  }
  await markIntent(i.paymentId, 'recorded');
  return 'recorded';
}

export type RunSummary = Record<Recovery, number>;

async function run(list: Intent[], now: number): Promise<RunSummary> {
  const out: RunSummary = { recorded: 0, waiting: 0, closed: 0, attention: 0, unreachable: 0 };
  // One at a time: each is a few calls to Pi, and one failure must not stop the others.
  const started = Date.now();
  for (const i of list) {
    if (Date.now() - started > RUN_BUDGET_MS) break;
    let result: Recovery = 'unreachable';
    try { result = await recoverPayment(i, now); } catch (e) { console.error('[payment-recovery]', i.paymentId, e); }
    out[result] += 1;
    if (result === 'waiting' || result === 'unreachable') await touchIntent(i.paymentId, now).catch(() => undefined);
  }
  return out;
}

export async function recoverMine(uid: string, now = Date.now()): Promise<RunSummary> {
  return run(await openIntentsOf(uid, 5), now);
}
export async function recoverDue(now = Date.now(), limit = 100): Promise<RunSummary> {
  return run((await openIntents(500)).filter((i) => now - i.createdMs > SETTLING_MS).slice(0, limit), now);
}
