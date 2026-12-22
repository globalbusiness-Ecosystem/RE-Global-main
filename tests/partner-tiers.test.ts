import { describe, it, expect } from 'vitest';
import { DEFAULT_TIERS, parseTierRules, readTierRules, tierFor, tierRate, tierProgress } from '@/lib/partner-tiers';

const rules = { silverAt: 5, goldAt: 15, silverBonus: 1, goldBonus: 2.5 };

describe('partner tiers', () => {
  it('moves up at the thresholds', () => {
    expect([0, 4, 5, 14, 15, 99].map((n) => tierFor(n, rules))).toEqual(['bronze', 'bronze', 'silver', 'silver', 'gold', 'gold']);
  });
  it('adds the level bonus to the base rate and never passes the ceiling', () => {
    expect(tierRate(2, 'bronze', rules)).toBe(2);
    expect(tierRate(2, 'silver', rules)).toBe(3);
    expect(tierRate(2, 'gold', rules)).toBe(4.5);
    expect(tierRate(19.5, 'gold', rules)).toBe(20);
  });
  it('promises nothing when the base rate is zero', () => {
    expect(tierRate(0, 'gold', rules)).toBe(0);
  });
  it('shows the next level and how far it is', () => {
    expect(tierProgress(3, rules)).toEqual({ tier: 'bronze', deals: 3, next: 'silver', need: 2 });
    expect(tierProgress(5, rules)).toEqual({ tier: 'silver', deals: 5, next: 'gold', need: 10 });
    expect(tierProgress(20, rules)).toEqual({ tier: 'gold', deals: 20, next: null, need: 0 });
    expect(tierProgress(-4, rules).deals).toBe(0);
  });
  it('accepts valid rules and rejects bad ones', () => {
    expect(parseTierRules(rules)).toEqual(rules);
    expect(parseTierRules({ silverAt: '5', goldAt: '15', silverBonus: '1', goldBonus: '2' })).toMatchObject({ goldBonus: 2 });
    expect(parseTierRules({ ...rules, goldAt: 5 })).toBeNull();
    expect(parseTierRules({ ...rules, silverAt: 0 })).toBeNull();
    expect(parseTierRules({ ...rules, silverAt: 2.5 })).toBeNull();
    expect(parseTierRules({ ...rules, goldBonus: 0.5 })).toBeNull();
    expect(parseTierRules({ ...rules, goldBonus: 21 })).toBeNull();
    expect(parseTierRules({ ...rules, silverBonus: -1 })).toBeNull();
    expect(parseTierRules(null)).toBeNull();
  });
  it('falls back to a default that changes nobody\'s rate', () => {
    expect(readTierRules({ junk: true })).toEqual(DEFAULT_TIERS);
    expect(tierRate(3, tierFor(100, DEFAULT_TIERS), DEFAULT_TIERS)).toBe(3);
  });
});
