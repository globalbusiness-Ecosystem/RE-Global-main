import 'server-only';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { parseOverrideLevel, parseOverrideUser, MAX_OVERRIDES_LISTED } from '@/lib/badge-override';
import type { BadgeLevel } from '@/lib/badge-level';

const COL = 'badge_overrides';

/** The manual levels set for these usernames (only those that have one). */
export async function getBadgeOverrides(usernames: string[]): Promise<BadgeLevel[]> {
  const names = Array.from(new Set(usernames.map(parseOverrideUser).filter((n): n is string => !!n))).slice(0, 10);
  const snaps = await Promise.all(names.map((n) => adminDb.collection(COL).doc(n).get()));
  return snaps.flatMap((s) => { const l = s.exists ? parseOverrideLevel((s.data() as { level?: unknown }).level) : null; return l ? [l] : []; });
}

export async function listBadgeOverrides(): Promise<{ username: string; level: BadgeLevel }[]> {
  const s = await adminDb.collection(COL).limit(MAX_OVERRIDES_LISTED).get();
  return s.docs.flatMap((d: { id: string; data(): unknown }) => { const l = parseOverrideLevel((d.data() as { level?: unknown }).level); return l ? [{ username: d.id, level: l }] : []; })
    .sort((a: { username: string }, b: { username: string }) => a.username.localeCompare(b.username));
}

export async function setBadgeOverride(username: string, level: BadgeLevel): Promise<BadgeLevel | null> {
  const ref = adminDb.collection(COL).doc(username);
  const before = await ref.get();
  await ref.set({ level, updatedAt: Timestamp.now() });
  return before.exists ? parseOverrideLevel((before.data() as { level?: unknown }).level) : null;
}

export async function clearBadgeOverride(username: string): Promise<void> {
  await adminDb.collection(COL).doc(username).delete();
}
