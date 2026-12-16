// Pure helpers for the list of share purchases in the admin: counts per status, filter, and the order that puts the cases that need a look first.

export type HoldingRow = { id: string; propertyTitle: string; username: string; shares: number; totalShares: number; amount: number; status: string; createdAt: string | null };

export const STATUS_ORDER = ['review', 'confirmed', 'cancelled'] as const;
export const PAGE = 15;

export function statusCounts(rows: HoldingRow[]): Record<string, number> {
  const out: Record<string, number> = { all: rows.length, review: 0, confirmed: 0, cancelled: 0 };
  for (const r of rows) if (r.status in out) out[r.status] += 1;
  return out;
}

const rank = (s: string) => { const i = (STATUS_ORDER as readonly string[]).indexOf(s); return i < 0 ? STATUS_ORDER.length : i; };

/** Filter by status and by a word in the buyer name, the property title or the id; "review" rows first, then the newest. */
export function filterHoldings(rows: HoldingRow[], f: { status: string; q: string }): HoldingRow[] {
  const q = f.q.trim().toLowerCase().slice(0, 80);
  return rows
    .filter((r) => (f.status === 'all' || r.status === f.status) && (!q || `${r.username} ${r.propertyTitle} ${r.id}`.toLowerCase().includes(q)))
    .sort((a, b) => rank(a.status) - rank(b.status) || String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
}

/** Share of the property this purchase covers, in percent with one decimal; 0 when the total is unknown. */
export function sharePercent(shares: number, total: number): number {
  return total > 0 ? Math.round((shares / total) * 1000) / 10 : 0;
}

export const canCancel = (status: string): boolean => status === 'confirmed' || status === 'review';
