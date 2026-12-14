import { describe, it, expect } from 'vitest';
import { LATE_PAYOUT_HOURS, buildAttention, latePayoutsOf, type AttentionInput } from '@/lib/attention-rules';

const H = 3_600_000;
const NOW = Date.UTC(2026, 11, 14, 6, 0, 0);
const at = (hoursAgo: number) => ({ toMillis: () => NOW - hoursAgo * H });
const base: AttentionInput = {
  env: { PI_API_KEY: true, PI_ISSUER_SECRET_KEY: true, PI_ISSUER_PUBLIC_KEY: true, ADMIN_SESSION_SECRET: true },
  usdProperties: 0, piRateSet: true, pendingPayouts: { count: 0, amount: 0 }, review: { bookings: 0, holdings: 0, transfers: 0 },
};

describe('money people are owed that waited too long', () => {
  it('is 72 hours', () => { expect(LATE_PAYOUT_HOURS).toBe(72); });
  it('counts only payouts at least that old, adds their amounts, and ignores ones with no known time', () => {
    const rows = [{ amount: 10, createdAt: at(80) }, { amount: 5.5, createdAt: at(72) }, { amount: 99, createdAt: at(71.9) }, { amount: 7, createdAt: null }, { amount: 8 }, { amount: 'x', createdAt: at(100) }];
    expect(latePayoutsOf(rows, NOW)).toEqual({ count: 3, amount: 15.5 });
    expect(latePayoutsOf([], NOW)).toEqual({ count: 0, amount: 0 });
  });
  it('raises a red item, before the ordinary pending-payouts one, only when something is late', () => {
    expect(buildAttention(base).map((x) => x.id)).toEqual([]);
    const items = buildAttention({ ...base, pendingPayouts: { count: 4, amount: 60 }, latePayouts: { count: 2, amount: 15.5 } });
    expect(items.map((x) => x.id)).toEqual(['payouts-late', 'payouts']);
    expect(items[0]).toMatchObject({ level: 'bad', tab: 'payments', vars: { n: 2, amount: 15.5, d: 3 } });
    expect(items[1].level).toBe('warn');
    expect(buildAttention({ ...base, pendingPayouts: { count: 4, amount: 60 }, latePayouts: { count: 0, amount: 0 } }).map((x) => x.id)).toEqual(['payouts']);
  });
});
