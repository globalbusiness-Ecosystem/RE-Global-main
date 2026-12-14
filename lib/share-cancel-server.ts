import 'server-only';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { alertReview } from '@/lib/admin-alert';
import { readPosition } from '@/lib/share-market';
import { cancelDaysLeft, investorCancelVerdict } from '@/lib/share-cancel-rules';

const okId = (id: unknown): id is string => typeof id === 'string' && !!id && !id.includes('/') && id.length <= 128;
const num = (v: unknown) => Number(v) || 0;
const ms = (v: unknown) => ((v as { toMillis?: () => number })?.toMillis ? (v as { toMillis: () => number }).toMillis() : NaN);

/**
 * The investor cancels their own purchase. In one transaction: the purchase becomes cancelled, the shares go back to the property
 * (so they are for sale again) and a refund of the same amount is queued for the same investor. The platform team then sends the Pi
 * (the server holds no wallet key and sends nothing by itself). Repeating the call is safe: a cancelled purchase is refused,
 * and the refund has one fixed id per purchase, so it can never be queued twice.
 * With `dryRun` nothing is written: it only says what would happen (the screen asks before the investor confirms).
 */
export async function investorCancelHolding(uid: string, paymentId: unknown, opts: { dryRun?: boolean; nowMs?: number } = {}) {
  if (!okId(uid) || !okId(paymentId)) return { ok: false as const, status: 400, error: 'Invalid purchase' };
  const nowMs = opts.nowMs ?? Date.now();
  const hRef = adminDb.collection('share_holdings').doc(paymentId);
  const pRef = adminDb.collection('payouts').doc(`refund-${paymentId}`);
  const out = await adminDb.runTransaction(async (tx) => {
    const h = await tx.get(hRef);
    if (!h.exists) return { ok: false as const, status: 404, error: 'Purchase not found' };
    const d = h.data() as Record<string, unknown>;
    const propertyId = String(d.propertyId ?? '');
    const shares = num(d.shares);
    const pos = d.status === 'confirmed' && d.uid === uid && okId(propertyId) ? await readPosition(tx, uid, propertyId) : null;
    const createdAtMs = ms(d.createdAt);
    const v = investorCancelVerdict({ status: d.status, ownerUid: d.uid, uid, createdAtMs, nowMs, shares, available: pos ? pos.available : 0 });
    if (!v.ok) return { ok: false as const, status: v.status, error: v.error, code: v.code };
    const prop = okId(propertyId) ? await tx.get(adminDb.collection('properties').doc(propertyId)) : null;
    const info = { ok: true as const, title: String(d.propertyTitle ?? ''), username: String(d.username ?? ''), amount: num(d.amount), shares, daysLeft: cancelDaysLeft(createdAtMs, nowMs), dryRun: !!opts.dryRun };
    if (opts.dryRun) return info;
    if (prop && prop.exists) tx.update(prop.ref, { sharesSold: Math.max(0, num(prop.data()?.sharesSold) - shares) });
    tx.update(hRef, { status: 'cancelled', cancelledAt: Timestamp.now(), cancelledBy: 'investor' });
    tx.set(pRef, { kind: 'refund', uid, username: d.username, amount: num(d.amount), status: 'pending', paymentId, holdingId: paymentId, reason: 'investor_cancel', createdAt: Timestamp.now() });
    return info;
  });
  if (out.ok && !out.dryRun) await alertReview('إلغاء مستثمر لشراء أسهم', { 'رقم الدفع': String(paymentId), 'العقار': out.title, 'الأسهم': String(out.shares), 'المبلغ المطلوب رده': out.amount + ' Pi', 'المستثمر': out.username });
  return out;
}
