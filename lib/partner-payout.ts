import { isWebUid } from '@/lib/user-path';

// How a partner is paid, by the way they came in. Pi partners are paid in Pi; web partners choose a method the team can use.
// The platform never moves the money: the team pays outside and marks the line paid. Pure: no network.
export type PayoutPath = 'pi' | 'web';
export const WEB_METHODS = ['bank', 'wallet', 'other'] as const;
export type PayoutMethod = 'pi' | (typeof WEB_METHODS)[number];
export type Payout = { method: PayoutMethod; details: string };

const BAD = /[\u0000-\u001f\u007f]/;
export const DETAILS_MAX = 200;

/** The path a partner is on, from the account they applied with. A web account is never treated as a Pi account. */
export const payoutPath = (uid: unknown): PayoutPath => (isWebUid(uid) ? 'web' : 'pi');

/** Strict check of what a partner saves. Pi: method is Pi, details optional. Web: a method and 4 to 200 characters of details. */
export function parsePayout(path: PayoutPath, raw: unknown): Payout | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const details = typeof r.details === 'string' ? r.details.replace(/\s+/g, ' ').trim() : '';
  if (details.length > DETAILS_MAX || BAD.test(details)) return null;
  if (path === 'pi') return r.method === 'pi' || r.method === undefined ? { method: 'pi', details } : null;
  if (!(WEB_METHODS as readonly string[]).includes(r.method as string) || details.length < 4) return null;
  return { method: r.method as PayoutMethod, details };
}

/** What is stored on a partner document, as plain values; never throws on a bad stored value. */
export function readPayout(raw: unknown): Payout | null {
  const r = (raw && typeof raw === 'object' ? raw : null) as Record<string, unknown> | null;
  if (!r || typeof r.details !== 'string' || typeof r.method !== 'string') return null;
  const ok = r.method === 'pi' || (WEB_METHODS as readonly string[]).includes(r.method);
  return ok ? { method: r.method as PayoutMethod, details: r.details.slice(0, DETAILS_MAX) } : null;
}
