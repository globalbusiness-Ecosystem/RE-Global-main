import { BADGE_LEVELS, type BadgeLevel } from '@/lib/badge-level';

// The owner can set a member's badge colour by hand (partners, early supporters...). A manual level replaces the automatic one
// for that person until the owner removes it. Pure: no network.
export const MAX_OVERRIDES_LISTED = 200;
const BAD_NAME = /[\u0000-\u001f\u007f/\\]/;

/** A username as the admin typed it: 2 to 64 characters, no slash or control character, and not one Firestore reserves as a document id. */
export function parseOverrideUser(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (s.length < 2 || s.length > 64 || BAD_NAME.test(s) || s === '.' || s === '..' || /^__.*__$/.test(s)) return null;
  return s;
}

/** A level from 1 to 7 (a whole number, or text of one). */
export function parseOverrideLevel(v: unknown): BadgeLevel | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^[1-7]$/.test(v.trim()) ? Number(v.trim()) : NaN;
  return Number.isInteger(n) && (BADGE_LEVELS as readonly number[]).includes(n) ? (n as BadgeLevel) : null;
}

/** The level a person shows: the highest manual level among their accounts if there is one, else the automatic one. */
export function effectiveLevel(auto: BadgeLevel, manual: readonly (BadgeLevel | null | undefined)[]): { level: BadgeLevel; manual: boolean } {
  const set = manual.filter((m): m is BadgeLevel => typeof m === 'number' && (BADGE_LEVELS as readonly number[]).includes(m));
  return set.length ? { level: Math.max(...set) as BadgeLevel, manual: true } : { level: auto, manual: false };
}
