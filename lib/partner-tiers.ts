import { RATE_MAX } from '@/lib/partners';

// Partner levels by performance: the more completed deals a partner's customers have made, the higher the level, and each level
// can add a bonus on top of the partner's base commission rate. Pure: no network.
export const TIERS = ['bronze', 'silver', 'gold'] as const;
export type Tier = (typeof TIERS)[number];
export type TierRules = { silverAt: number; goldAt: number; silverBonus: number; goldBonus: number };

export const TIER_AT_MAX = 10000;
// Out of the box the levels exist but add nothing, so no one's commission changes until the owner decides.
export const DEFAULT_TIERS: TierRules = { silverAt: 5, goldAt: 15, silverBonus: 0, goldBonus: 0 };

const num = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
const bonus = (v: unknown): number | null => {
  const n = num(v);
  return Number.isFinite(n) && n >= 0 && n <= RATE_MAX ? Math.round(n * 100) / 100 : null;
};
const count = (v: unknown): number | null => {
  const n = num(v);
  return Number.isInteger(n) && n >= 1 && n <= TIER_AT_MAX ? n : null;
};

/** Strict check of what the owner saves: gold needs more deals than silver and a bonus at least as large. */
export function parseTierRules(raw: unknown): TierRules | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const silverAt = count(r.silverAt), goldAt = count(r.goldAt), silverBonus = bonus(r.silverBonus), goldBonus = bonus(r.goldBonus);
  if (silverAt === null || goldAt === null || silverBonus === null || goldBonus === null) return null;
  if (goldAt <= silverAt || goldBonus < silverBonus) return null;
  return { silverAt, goldAt, silverBonus, goldBonus };
}

/** Lenient read of the stored value: anything off falls back to the safe default. */
export const readTierRules = (raw: unknown): TierRules => parseTierRules(raw) ?? DEFAULT_TIERS;

export function tierFor(deals: number, rules: TierRules): Tier {
  return deals >= rules.goldAt ? 'gold' : deals >= rules.silverAt ? 'silver' : 'bronze';
}

/** The percentage a partner earns at a level: the base rate plus the level's bonus, never above the ceiling. No base, no commission. */
export function tierRate(base: number, tier: Tier, rules: TierRules): number {
  if (!(base > 0)) return 0;
  const add = tier === 'gold' ? rules.goldBonus : tier === 'silver' ? rules.silverBonus : 0;
  return Math.min(RATE_MAX, Math.round((base + add) * 100) / 100);
}

/** Where a partner stands: the level, the deals counted, the next level and how many more deals it takes. */
export function tierProgress(deals: number, rules: TierRules): { tier: Tier; deals: number; next: Tier | null; need: number } {
  const d = Math.max(0, Math.floor(deals));
  const tier = tierFor(d, rules);
  if (tier === 'gold') return { tier, deals: d, next: null, need: 0 };
  return tier === 'silver' ? { tier, deals: d, next: 'gold', need: rules.goldAt - d } : { tier, deals: d, next: 'silver', need: rules.silverAt - d };
}
