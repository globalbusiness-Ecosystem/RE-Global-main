// The money plan: one pure description of how money may move on the platform, in any country, in any currency.
// It decides nothing by itself. It is a set of numbers and switches the owner edits, plus the arithmetic that turns them into a quote.
// Real money is still gated by PLATFORM_MODE (see lib/platform-mode.ts) and by each feature's own switch; the plan can only make things stricter.
//
// All amounts are in US dollars (the settlement currency). Math is done in whole cents, so there is no floating point drift.

import { FX_CURRENCIES, type FxCurrency } from '@/lib/fx';
import { COUNTRIES, isCountry } from '@/lib/legal-profiles';
import { realMoneyAllowed, type PlatformMode } from '@/lib/platform-mode';

export const RAILS = ['pi', 'card', 'bank', 'wallet'] as const;
export type Rail = (typeof RAILS)[number];
export const FEE_KINDS = ['sale', 'invest', 'rent', 'hotel', 'resale'] as const;
export type FeeKind = (typeof FEE_KINDS)[number];
export const PAYERS = ['buyer', 'seller', 'split'] as const;
export type Payer = (typeof PAYERS)[number];

export type RailRule = { enabled: boolean; minUsd: number; maxUsd: number };
export type FeeRule = { bps: number; minUsd: number; maxUsd: number; payer: Payer }; // maxUsd 0 = no cap
export type CountryRule = { enabled: boolean; rails: Rail[]; currency: FxCurrency; perTxUsd: number; dailyUsd: number; kycOverUsd: number };
export type MoneyPlan = {
  version: 1;
  fx: { spreadBps: number; maxAgeMinutes: number };
  rails: Record<Rail, RailRule>;
  fees: Record<FeeKind, FeeRule>;
  defaultCountry: CountryRule;
  countries: Record<string, CountryRule>;
  payouts: { minUsd: number; holdDays: number; requireKyc: boolean };
};

export const LIMITS = { bps: 5000, spreadBps: 1000, usd: 1_000_000_000, maxAgeMinutes: 1440, holdDays: 90 } as const;

const country = (over: Partial<CountryRule> = {}): CountryRule => ({ enabled: false, rails: ['pi'], currency: 'USD', perTxUsd: 50_000, dailyUsd: 100_000, kycOverUsd: 0, ...over });

/** The starting plan changes nothing: no fee, only Pi on, every country off for real money, identity check always. */
export function defaultPlan(): MoneyPlan {
  return {
    version: 1,
    fx: { spreadBps: 0, maxAgeMinutes: 60 },
    rails: {
      pi: { enabled: true, minUsd: 1, maxUsd: 100_000 },
      card: { enabled: false, minUsd: 10, maxUsd: 10_000 },
      bank: { enabled: false, minUsd: 100, maxUsd: 1_000_000 },
      wallet: { enabled: false, minUsd: 5, maxUsd: 5_000 },
    },
    fees: Object.fromEntries(FEE_KINDS.map((k) => [k, { bps: 0, minUsd: 0, maxUsd: 0, payer: 'buyer' }])) as Record<FeeKind, FeeRule>,
    defaultCountry: country(),
    countries: Object.fromEntries(Object.keys(COUNTRIES).map((c) => [c, country()])),
    payouts: { minUsd: 10, holdDays: 0, requireKyc: true },
  };
}

export type PlanIssue = { path: string; code: 'number' | 'range' | 'enum' | 'unknown_key' | 'shape' | 'order' };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Strict check of a plan the owner is saving. Returns every problem found; nothing is silently fixed. */
export function validatePlan(raw: unknown): { ok: true; plan: MoneyPlan } | { ok: false; issues: PlanIssue[] } {
  const issues: PlanIssue[] = [];
  const bad = (path: string, code: PlanIssue['code']) => issues.push({ path, code });
  const num = (v: unknown, path: string, min: number, max: number): number => {
    if (typeof v !== 'number' || !Number.isFinite(v)) { bad(path, 'number'); return 0; }
    if (v < min || v > max) { bad(path, 'range'); return 0; }
    return v;
  };
  const bool = (v: unknown, path: string): boolean => { if (typeof v !== 'boolean') { bad(path, 'shape'); return false; } return v; };
  const usd = (v: unknown, path: string) => num(v, path, 0, LIMITS.usd);

  const countryRule = (v: unknown, path: string): CountryRule => {
    if (!isObj(v)) { bad(path, 'shape'); return country(); }
    const rails: Rail[] = [];
    if (!Array.isArray(v.rails)) bad(`${path}.rails`, 'shape');
    else for (const r of v.rails) { if ((RAILS as readonly string[]).includes(r as string)) { if (!rails.includes(r as Rail)) rails.push(r as Rail); } else bad(`${path}.rails`, 'enum'); }
    const cur = v.currency;
    if (typeof cur !== 'string' || !(FX_CURRENCIES as readonly string[]).includes(cur)) bad(`${path}.currency`, 'enum');
    const out: CountryRule = {
      enabled: bool(v.enabled, `${path}.enabled`), rails, currency: ((FX_CURRENCIES as readonly string[]).includes(cur as string) ? cur : 'USD') as FxCurrency,
      perTxUsd: usd(v.perTxUsd, `${path}.perTxUsd`), dailyUsd: usd(v.dailyUsd, `${path}.dailyUsd`), kycOverUsd: usd(v.kycOverUsd, `${path}.kycOverUsd`),
    };
    if (out.dailyUsd < out.perTxUsd) bad(`${path}.dailyUsd`, 'order');
    return out;
  };

  if (!isObj(raw) || raw.version !== 1) return { ok: false, issues: [{ path: 'version', code: 'shape' }] };
  const base = defaultPlan();

  const fx = isObj(raw.fx) ? raw.fx : (bad('fx', 'shape'), {});
  const spreadBps = num(fx.spreadBps, 'fx.spreadBps', 0, LIMITS.spreadBps);
  const maxAgeMinutes = num(fx.maxAgeMinutes, 'fx.maxAgeMinutes', 1, LIMITS.maxAgeMinutes);

  const rails = {} as Record<Rail, RailRule>;
  const rr = isObj(raw.rails) ? raw.rails : (bad('rails', 'shape'), {});
  for (const k of Object.keys(rr)) if (!(RAILS as readonly string[]).includes(k)) bad(`rails.${k}`, 'unknown_key');
  for (const r of RAILS) {
    const v = rr[r];
    if (!isObj(v)) { bad(`rails.${r}`, 'shape'); rails[r] = base.rails[r]; continue; }
    rails[r] = { enabled: bool(v.enabled, `rails.${r}.enabled`), minUsd: usd(v.minUsd, `rails.${r}.minUsd`), maxUsd: usd(v.maxUsd, `rails.${r}.maxUsd`) };
    if (rails[r].maxUsd < rails[r].minUsd) bad(`rails.${r}.maxUsd`, 'order');
  }

  const fees = {} as Record<FeeKind, FeeRule>;
  const ff = isObj(raw.fees) ? raw.fees : (bad('fees', 'shape'), {});
  for (const k of Object.keys(ff)) if (!(FEE_KINDS as readonly string[]).includes(k)) bad(`fees.${k}`, 'unknown_key');
  for (const k of FEE_KINDS) {
    const v = ff[k];
    if (!isObj(v)) { bad(`fees.${k}`, 'shape'); fees[k] = base.fees[k]; continue; }
    if (!(PAYERS as readonly string[]).includes(v.payer as string)) bad(`fees.${k}.payer`, 'enum');
    fees[k] = { bps: num(v.bps, `fees.${k}.bps`, 0, LIMITS.bps), minUsd: usd(v.minUsd, `fees.${k}.minUsd`), maxUsd: usd(v.maxUsd, `fees.${k}.maxUsd`), payer: ((PAYERS as readonly string[]).includes(v.payer as string) ? v.payer : 'buyer') as Payer };
    if (fees[k].maxUsd > 0 && fees[k].maxUsd < fees[k].minUsd) bad(`fees.${k}.maxUsd`, 'order');
  }

  const defaultCountry = countryRule(raw.defaultCountry, 'defaultCountry');
  const countries: Record<string, CountryRule> = {};
  const cc = isObj(raw.countries) ? raw.countries : (bad('countries', 'shape'), {});
  for (const k of Object.keys(cc)) { if (!isCountry(k)) { bad(`countries.${k}`, 'unknown_key'); continue; } countries[k] = countryRule(cc[k], `countries.${k}`); }

  const po = isObj(raw.payouts) ? raw.payouts : (bad('payouts', 'shape'), {});
  const payouts = { minUsd: usd(po.minUsd, 'payouts.minUsd'), holdDays: num(po.holdDays, 'payouts.holdDays', 0, LIMITS.holdDays), requireKyc: bool(po.requireKyc, 'payouts.requireKyc') };

  if (issues.length) return { ok: false, issues };
  return { ok: true, plan: { version: 1, fx: { spreadBps, maxAgeMinutes }, rails, fees, defaultCountry, countries, payouts } };
}

/** What is stored, read back: a stored plan that does not pass the check is ignored and the starting plan is used (fail safe: nothing opens up). */
export function loadPlan(raw: unknown): MoneyPlan {
  const r = validatePlan(raw);
  return r.ok ? r.plan : defaultPlan();
}

export const ruleFor = (plan: MoneyPlan, code: string): CountryRule => (isCountry(code) && plan.countries[code]) || plan.defaultCountry;

// ---- quotes (whole cents) ----

const cents = (usd: number) => Math.round(usd * 100);
const usdOf = (c: number) => c / 100;

export type Reason = 'amount_invalid' | 'country_off' | 'rail_off' | 'rail_off_country' | 'below_rail_min' | 'above_rail_max' | 'above_per_tx' | 'above_daily' | 'kyc_needed';
export type Quote = {
  ok: boolean;               // no blocking reason
  reasons: Reason[];
  sandboxOnly: boolean;      // the mode does not allow real money, so this can only be a test
  liveAllowed: boolean;      // ok and the mode allows real money
  feeBps: number;
  feeUsd: number;
  buyerFeeUsd: number;
  sellerFeeUsd: number;
  buyerPaysUsd: number;
  sellerGetsUsd: number;
};

export type QuoteInput = { kind: FeeKind; country: string; rail: Rail; amountUsd: number; mode: PlatformMode; kycApproved?: boolean; spentTodayUsd?: number };

/** The fee in cents: bps of the amount, rounded half up, then held between the minimum and the cap (0 = no cap), never above the amount. */
export function feeCents(amountCents: number, rule: FeeRule): number {
  let fee = Math.floor((amountCents * rule.bps + 5000) / 10000);
  fee = Math.max(fee, cents(rule.minUsd));
  if (rule.maxUsd > 0) fee = Math.min(fee, cents(rule.maxUsd));
  return Math.min(fee, amountCents);
}

export function quote(plan: MoneyPlan, input: QuoteInput): Quote {
  const reasons: Reason[] = [];
  const amt = Number.isFinite(input.amountUsd) ? cents(input.amountUsd) : NaN;
  if (!Number.isFinite(amt) || amt <= 0 || amt > cents(LIMITS.usd)) reasons.push('amount_invalid');
  const rule = ruleFor(plan, input.country);
  const rail = plan.rails[input.rail];
  const fee = plan.fees[input.kind];
  if (!rule.enabled) reasons.push('country_off');
  if (!rail?.enabled) reasons.push('rail_off');
  if (rail && !rule.rails.includes(input.rail)) reasons.push('rail_off_country');
  if (!reasons.includes('amount_invalid')) {
    if (rail && amt < cents(rail.minUsd)) reasons.push('below_rail_min');
    if (rail && amt > cents(rail.maxUsd)) reasons.push('above_rail_max');
    if (amt > cents(rule.perTxUsd)) reasons.push('above_per_tx');
    if (amt + cents(input.spentTodayUsd ?? 0) > cents(rule.dailyUsd)) reasons.push('above_daily');
    if (amt > cents(rule.kycOverUsd) && !input.kycApproved) reasons.push('kyc_needed');
  }
  const valid = !reasons.includes('amount_invalid');
  const total = valid ? feeCents(amt, fee) : 0;
  const buyerFee = fee.payer === 'buyer' ? total : fee.payer === 'split' ? Math.floor(total / 2) : 0;
  const sellerFee = total - buyerFee;
  const ok = reasons.length === 0;
  return {
    ok, reasons, sandboxOnly: !realMoneyAllowed(input.mode), liveAllowed: ok && realMoneyAllowed(input.mode),
    feeBps: fee.bps, feeUsd: usdOf(total), buyerFeeUsd: usdOf(buyerFee), sellerFeeUsd: usdOf(sellerFee),
    buyerPaysUsd: valid ? usdOf(amt + buyerFee) : 0, sellerGetsUsd: valid ? usdOf(amt - sellerFee) : 0,
  };
}

/** The rails a buyer in this country could use right now, and whether each one is real money or only a test. */
export function railsFor(plan: MoneyPlan, code: string, mode: PlatformMode): { rail: Rail; liveAllowed: boolean }[] {
  const rule = ruleFor(plan, code);
  if (!rule.enabled) return [];
  return RAILS.filter((r) => plan.rails[r].enabled && rule.rails.includes(r)).map((r) => ({ rail: r, liveAllowed: realMoneyAllowed(mode) }));
}

// ---- showing a price in the buyer's currency ----

/** The buyer pays a little more than the market rate (the spread), rounded up to the cent so the platform never loses on rounding. */
export function localAmount(amountUsd: number, ratePerUsd: number, spreadBps: number): number | null {
  if (!Number.isFinite(amountUsd) || !Number.isFinite(ratePerUsd) || amountUsd <= 0 || ratePerUsd <= 0) return null;
  return Math.ceil(amountUsd * ratePerUsd * (10000 + spreadBps) / 10000 * 100 - 1e-9) / 100;
}

/** A rate older than the plan allows is not used for a quote. */
export const fxFresh = (updatedAtMs: number, nowMs: number, maxAgeMinutes: number): boolean =>
  Number.isFinite(updatedAtMs) && nowMs - updatedAtMs >= 0 && nowMs - updatedAtMs <= maxAgeMinutes * 60_000;

// ---- what a visitor may see ----

/** Which fee line applies to a listing: a hotel or rent stay, a share purchase, or a plain sale. */
export function feeKindOf(type: unknown, hasShares: boolean): FeeKind {
  if (type === 'hotel') return 'hotel';
  if (type === 'rent') return 'rent';
  return hasShares ? 'invest' : 'sale';
}

export type PublicPreview = { currency: FxCurrency; rails: Rail[]; fee: { bps: number; payer: Payer }; spreadBps: number };

/**
 * The part of the plan a visitor may see for one country and one kind of listing. Nothing when the mode in force does not allow real money
 * (the plan is not applied to payments yet, so a visitor must never be shown a fee that nobody charges), or when the country is off, or no rail is on.
 */
export function publicPreview(plan: MoneyPlan, code: string, kind: FeeKind, mode: PlatformMode): PublicPreview | null {
  if (!realMoneyAllowed(mode)) return null;
  const rule = ruleFor(plan, code);
  if (!rule.enabled) return null;
  const rails = RAILS.filter((r) => plan.rails[r].enabled && rule.rails.includes(r));
  if (rails.length === 0) return null;
  const f = plan.fees[kind];
  return { currency: rule.currency, rails: [...rails], fee: { bps: f.bps, payer: f.payer }, spreadBps: plan.fx.spreadBps };
}
