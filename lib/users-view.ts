// Pure helpers for the Users list in the admin: counts per filter, the filter itself, and the order (latest activity first).

export type UserRow = { username: string; email?: string | null; emailVerified?: boolean; banned?: boolean; banReason?: string | null; contracts?: number; spent?: number; lastActivity?: string | null };

export const FILTERS = ['all', 'buyers', 'verified', 'banned'] as const;
export type UserFilter = (typeof FILTERS)[number];
export const PAGE = 30;

const match = (u: UserRow, f: string): boolean =>
  f === 'banned' ? !!u.banned : f === 'buyers' ? !!u.contracts : f === 'verified' ? !!u.emailVerified : true;

export function userCounts(rows: UserRow[]): Record<UserFilter, number> {
  const out: Record<UserFilter, number> = { all: rows.length, buyers: 0, verified: 0, banned: 0 };
  for (const u of rows) for (const f of FILTERS) if (f !== 'all' && match(u, f)) out[f] += 1;
  return out;
}

export function filterUsers(rows: UserRow[], f: { filter: string; q: string }): UserRow[] {
  const s = f.q.trim().toLowerCase().slice(0, 80);
  return rows
    .filter((u) => match(u, f.filter) && (!s || [u.username, u.email].some((v) => String(v ?? '').toLowerCase().includes(s))))
    .sort((a, b) => String(b.lastActivity ?? '').localeCompare(String(a.lastActivity ?? '')) || a.username.localeCompare(b.username));
}

/** One or two letters for the round mark in front of a name. */
export const initials = (username: string): string => {
  const parts = username.replace(/^@/, '').split(/[\s._-]+/).filter(Boolean);
  const s = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? '?').slice(0, 2);
  return s.toUpperCase();
};
