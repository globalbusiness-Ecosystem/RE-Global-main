import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { canCancel, filterHoldings, PAGE, sharePercent, statusCounts, type HoldingRow } from '@/lib/holdings-view';
import { HOLDINGS } from '@/lib/admin-panels-i18n';

const mk = (id: string, status: string, over: Partial<HoldingRow> = {}): HoldingRow => ({ id, propertyTitle: 'Dubai Tower', username: 'sara', shares: 10, totalShares: 1000, amount: 5, status, createdAt: '2026-12-10T10:00:00Z', ...over });
const rows = [mk('a', 'confirmed', { createdAt: '2026-12-11T10:00:00Z' }), mk('b', 'cancelled'), mk('c', 'review', { username: 'omar' }), mk('d', 'confirmed', { propertyTitle: 'Nile Villa', createdAt: '2026-12-12T10:00:00Z' })];

describe('share purchases view', () => {
  it('counts each status', () => { expect(statusCounts(rows)).toEqual({ all: 4, review: 1, confirmed: 2, cancelled: 1 }); });
  it('puts the cases that need a look first, then the newest', () => {
    expect(filterHoldings(rows, { status: 'all', q: '' }).map((r) => r.id)).toEqual(['c', 'd', 'a', 'b']);
  });
  it('filters by status and by buyer, property or id', () => {
    expect(filterHoldings(rows, { status: 'confirmed', q: '' }).map((r) => r.id)).toEqual(['d', 'a']);
    expect(filterHoldings(rows, { status: 'all', q: ' OMAR ' }).map((r) => r.id)).toEqual(['c']);
    expect(filterHoldings(rows, { status: 'all', q: 'nile' }).map((r) => r.id)).toEqual(['d']);
    expect(filterHoldings(rows, { status: 'all', q: 'zzz' })).toEqual([]);
  });
  it('percent and cancel rules', () => {
    expect(sharePercent(10, 1000)).toBe(1); expect(sharePercent(3, 7)).toBe(42.9); expect(sharePercent(1, 0)).toBe(0);
    expect(canCancel('confirmed')).toBe(true); expect(canCancel('review')).toBe(true); expect(canCancel('cancelled')).toBe(false);
    expect(PAGE).toBeGreaterThan(5);
  });
  it('the panel uses them, only reads and cancels through the same route, and has both languages', () => {
    const c = readFileSync(join(process.cwd(), 'components/admin/holdings-panel.tsx'), 'utf8');
    expect(c).toContain('filterHoldings'); expect(c).toContain("'/api/admin/holdings'"); expect(c).not.toMatch(/stellar|secret/i);
    for (const m of c.matchAll(/\bt\('([A-Za-z_]+)'/g)) expect(m[1] in HOLDINGS, m[1]).toBe(true);
    for (const [k, v] of Object.entries(HOLDINGS)) expect(/\p{Script=Arabic}/u.test(v.en), k).toBe(false);
  });
});
