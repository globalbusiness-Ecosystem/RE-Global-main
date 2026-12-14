import { canCancelHolding } from '@/lib/share-rules';

// An investor may cancel their own confirmed share purchase for a limited time after buying (a cooling-off window).
// The shares go back to the property and the refund is queued for the platform team to send. Pure: no Firebase, safe for the browser and the server.

export const SHARE_CANCEL_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export const cancelDeadlineMs = (createdAtMs: number): number => createdAtMs + SHARE_CANCEL_DAYS * DAY_MS;

/** Is the purchase still inside the cancellation window? An unknown purchase time is never inside (fail closed). */
export const withinCancelWindow = (createdAtMs: number, nowMs: number): boolean => Number.isFinite(createdAtMs) && createdAtMs > 0 && nowMs <= cancelDeadlineMs(createdAtMs);

/** Whole days left to cancel (rounded up, so the last day still says 1). Zero when the window is over. */
export const cancelDaysLeft = (createdAtMs: number, nowMs: number): number =>
  withinCancelWindow(createdAtMs, nowMs) ? Math.max(1, Math.ceil((cancelDeadlineMs(createdAtMs) - nowMs) / DAY_MS)) : 0;

export type CancelVerdict =
  | { ok: true; returnsShares: true }
  | { ok: false; status: 404 | 409; code: 'not_found' | 'review' | 'cancelled' | 'window' | 'resold'; error: string };

/**
 * May this investor cancel this purchase right now? Only the owner (a stranger gets "not found", so nobody can probe other people's purchases),
 * only a confirmed purchase (one held for review is handled by the team), only inside the window, and only while the investor still holds
 * those shares (not resold and not listed for sale).
 */
export function investorCancelVerdict(i: { status: unknown; ownerUid: unknown; uid: string; createdAtMs: number; nowMs: number; shares: number; available: number }): CancelVerdict {
  if (!i.uid || i.ownerUid !== i.uid) return { ok: false, status: 404, code: 'not_found', error: 'Purchase not found' };
  if (i.status === 'review') return { ok: false, status: 409, code: 'review', error: 'This purchase is under review: the platform team handles it' };
  if (i.status !== 'confirmed') return { ok: false, status: 409, code: 'cancelled', error: 'Purchase is already cancelled' };
  if (!withinCancelWindow(i.createdAtMs, i.nowMs)) return { ok: false, status: 409, code: 'window', error: 'The cancellation window for this purchase has passed' };
  const v = canCancelHolding(i.status, i.shares, i.available);
  if (!v.ok) return { ok: false, status: 409, code: 'resold', error: v.error };
  return { ok: true, returnsShares: true };
}
