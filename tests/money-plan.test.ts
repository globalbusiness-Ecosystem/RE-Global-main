import { describe, it, expect } from 'vitest';
import { FEE_KINDS, RAILS, defaultPlan, feeCents, fxFresh, loadPlan, localAmount, quote, railsFor, ruleFor, validatePlan, type MoneyPlan, type QuoteInput } from '@/lib/money-plan';
import { COUNTRIES } from '@/lib/legal-profiles';

const open = (): MoneyPlan => { const p = defaultPlan(); p.countries.EG.enabled = true; return p; };
const base: QuoteInput = { kind: 'sale', country: 'EG', rail: 'pi', amountUsd: 1000, mode: 'SOFT_LAUNCH', kycApproved: true };

describe('money plan: the starting plan changes nothing', () => {
  it('is valid, has no fees, only Pi on, every country off, identity check always', () => {
    const p = defaultPlan();
    expect(validatePlan(p).ok).toBe(true);
    for (const k of FEE_KINDS) expect(p.fees[k]).toEqual({ bps: 0, minUsd: 0, maxUsd: 0, payer: 'buyer' });
    expect(RAILS.filter((r) => p.rails[r].enabled)).toEqual(['pi']);
    for (const c of Object.keys(COUNTRIES)) expect(p.countries[c].enabled, c).toBe(false);
    expect(p.defaultCountry.enabled).toBe(false);
    expect(p.defaultCountry.kycOverUsd).toBe(0);
    expect(p.payouts.requireKyc).toBe(true);
  });
  it('survives a round trip through JSON', () => {
    const p = open();
    expect(loadPlan(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });
});

describe('money plan: checking what the owner saves', () => {
  it('rejects bad numbers, unknown keys and wrong order, and names the path', () => {
    const p: any = JSON.parse(JSON.stringify(defaultPlan()));
    p.fees.sale.bps = 5001;
    p.rails.cheque = { enabled: true, minUsd: 1, maxUsd: 2 };
    p.countries.ZZ = p.countries.EG;
    p.countries.EG.perTxUsd = 900; p.countries.EG.dailyUsd = 100;
    p.fees.rent.minUsd = 10; p.fees.rent.maxUsd = 5;
    p.fx.spreadBps = -1;
    p.payouts.holdDays = 'x';
    const r = validatePlan(p);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const has = (path: string, code: string) => expect(r.issues.some((i) => i.path === path && i.code === code), `${path} ${code}`).toBe(true);
    has('fees.sale.bps', 'range');
    has('rails.cheque', 'unknown_key');
    has('countries.ZZ', 'unknown_key');
    has('countries.EG.dailyUsd', 'order');
    has('fees.rent.maxUsd', 'order');
    has('fx.spreadBps', 'range');
    has('payouts.holdDays', 'number');
  });
  it('refuses a wrong version or shape', () => {
    expect(validatePlan(null).ok).toBe(false);
    expect(validatePlan({ version: 2 }).ok).toBe(false);
    expect(validatePlan([]).ok).toBe(false);
  });
  it('a stored plan that does not pass is ignored and the starting plan is used (nothing opens up)', () => {
    const p: any = JSON.parse(JSON.stringify(open()));
    p.fees.sale.bps = 9999;
    expect(loadPlan(p)).toEqual(defaultPlan());
    expect(loadPlan('garbage')).toEqual(defaultPlan());
  });
  it('an unknown country falls back to the default rule (off)', () => {
    expect(ruleFor(open(), 'ZZ').enabled).toBe(false);
  });
});

describe('money plan: the fee, in whole cents', () => {
  const rule = (bps: number, minUsd = 0, maxUsd = 0) => ({ bps, minUsd, maxUsd, payer: 'buyer' as const });
  it('is bps of the amount, rounded half up', () => {
    expect(feeCents(100000, rule(100))).toBe(1000);
    expect(feeCents(50, rule(100))).toBe(1);   // half a cent rounds up
    expect(feeCents(1, rule(150))).toBe(0);
    expect(feeCents(1999, rule(100))).toBe(20);
  });
  it('is held between the minimum and the cap, and never above the amount', () => {
    expect(feeCents(100000, rule(100, 15))).toBe(1500);
    expect(feeCents(100000, rule(100, 0, 5))).toBe(500);
    expect(feeCents(100, rule(100, 5))).toBe(100);
    expect(feeCents(100000, rule(0))).toBe(0);
  });
});

describe('money plan: a quote', () => {
  it('splits the fee between buyer and seller so that what the buyer pays minus what the seller gets is the fee', () => {
    const p = open(); p.fees.sale = { bps: 100, minUsd: 0, maxUsd: 0, payer: 'split' };
    const q = quote(p, base);
    expect(q.ok).toBe(true);
    expect([q.feeUsd, q.buyerFeeUsd, q.sellerFeeUsd, q.buyerPaysUsd, q.sellerGetsUsd]).toEqual([10, 5, 5, 1005, 995]);
    expect(Math.round((q.buyerPaysUsd - q.sellerGetsUsd) * 100)).toBe(Math.round(q.feeUsd * 100));
  });
  it('an odd cent goes to the seller side of a split', () => {
    const p = open(); p.fees.sale = { bps: 100, minUsd: 0.01, maxUsd: 0, payer: 'split' };
    const q = quote(p, { ...base, amountUsd: 1.01 });
    expect([q.buyerFeeUsd, q.sellerFeeUsd]).toEqual([0, 0.01]);
  });
  it('the payer decides who carries it', () => {
    const p = open(); p.fees.sale = { bps: 200, minUsd: 0, maxUsd: 0, payer: 'seller' };
    const q = quote(p, base);
    expect([q.buyerPaysUsd, q.sellerGetsUsd]).toEqual([1000, 980]);
    p.fees.sale.payer = 'buyer';
    const b = quote(p, base);
    expect([b.buyerPaysUsd, b.sellerGetsUsd]).toEqual([1020, 1000]);
  });
  it('the starting plan blocks every country for real money', () => {
    const q = quote(defaultPlan(), base);
    expect(q.ok).toBe(false);
    expect(q.reasons).toContain('country_off');
    expect(q.liveAllowed).toBe(false);
  });
  it('in SANDBOX a good quote is only a test', () => {
    const q = quote(open(), { ...base, mode: 'SANDBOX' });
    expect(q.ok).toBe(true);
    expect(q.sandboxOnly).toBe(true);
    expect(q.liveAllowed).toBe(false);
    const live = quote(open(), base);
    expect([live.sandboxOnly, live.liveAllowed]).toEqual([false, true]);
  });
  it('names every blocking reason', () => {
    const p = open();
    expect(quote(p, { ...base, amountUsd: 0.5 }).reasons).toContain('below_rail_min');
    expect(quote(p, { ...base, amountUsd: 60000 }).reasons).toContain('above_per_tx');
    expect(quote(p, { ...base, amountUsd: 50000, spentTodayUsd: 60000 }).reasons).toContain('above_daily');
    expect(quote(p, { ...base, kycApproved: false }).reasons).toContain('kyc_needed');
    const card = quote(p, { ...base, rail: 'card' }).reasons;
    expect(card).toContain('rail_off');
    expect(card).toContain('rail_off_country');
    expect(quote(p, { ...base, amountUsd: Number.NaN }).reasons).toEqual(['amount_invalid']);
    expect(quote(p, { ...base, amountUsd: -5 }).reasons).toEqual(['amount_invalid']);
  });
  it('asks for the identity check only above the country threshold', () => {
    const p = open(); p.countries.EG.kycOverUsd = 500;
    expect(quote(p, { ...base, amountUsd: 400, kycApproved: false }).reasons).not.toContain('kyc_needed');
    expect(quote(p, { ...base, amountUsd: 600, kycApproved: false }).reasons).toContain('kyc_needed');
  });
});

describe('money plan: rails by country', () => {
  it('lists nothing for a country that is off, and marks test or real by the mode', () => {
    expect(railsFor(defaultPlan(), 'EG', 'LIVE')).toEqual([]);
    expect(railsFor(open(), 'EG', 'LIVE')).toEqual([{ rail: 'pi', liveAllowed: true }]);
    expect(railsFor(open(), 'EG', 'SANDBOX')).toEqual([{ rail: 'pi', liveAllowed: false }]);
  });
  it('needs the rail on globally and allowed in the country', () => {
    const p = open(); p.countries.EG.rails = ['pi', 'card'];
    expect(railsFor(p, 'EG', 'LIVE').map((r) => r.rail)).toEqual(['pi']);
    p.rails.card.enabled = true;
    expect(railsFor(p, 'EG', 'LIVE').map((r) => r.rail)).toEqual(['pi', 'card']);
  });
});

describe('money plan: prices in the buyer currency', () => {
  it('adds the spread and rounds up to the cent', () => {
    expect(localAmount(100, 50, 0)).toBe(5000);
    expect(localAmount(100, 50, 200)).toBe(5100);
    expect(localAmount(0.01, 1.1111, 0)).toBe(0.02);
  });
  it('gives nothing for a bad amount or rate', () => {
    for (const [a, r] of [[0, 1], [-1, 1], [1, 0], [Number.NaN, 1], [1, Number.POSITIVE_INFINITY]]) expect(localAmount(a, r, 0)).toBeNull();
  });
  it('a rate older than the plan allows is not used', () => {
    const now = 10_000_000;
    expect(fxFresh(now - 30 * 60_000, now, 60)).toBe(true);
    expect(fxFresh(now - 61 * 60_000, now, 60)).toBe(false);
    expect(fxFresh(now + 1000, now, 60)).toBe(false);
  });
});
