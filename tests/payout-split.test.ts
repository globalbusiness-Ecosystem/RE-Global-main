import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { FEE_KINDS, defaultPlan } from '@/lib/money-plan';
import { CONTRACT, formatUnits, parsePayees, planGaps, splitPayout, unitsOf } from '@/lib/payout-split';
import { SPLIT } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const B = (n: number | string) => BigInt(n);
const two = [{ label: 'Seller', bps: 9000 }, { label: 'Agent', bps: 1000 }];

describe('the limits are the limits of the contract', () => {
  it('fee cap, payee count and the 10000 total are read from the Rust code', () => {
    const rs = read('contracts/deal/src/lib.rs');
    expect(rs).toContain(`pub const MAX_FEE_BPS: u32 = ${CONTRACT.maxFeeBps};`);
    expect(rs).toContain(`pub const MAX_PAYEES: u32 = ${CONTRACT.maxPayees};`);
    expect(rs).toContain(`sum != ${String(CONTRACT.bpsTotal).replace(/(\d)(?=(\d{3})$)/, '$1_')}`);
  });
});

describe('the split is the contract arithmetic', () => {
  it('takes the fee first, rounds down, and gives the leftover to the remainder payee', () => {
    // 1000.0000001 units of 10^-7: fee 2% = 20.00000002 -> floor, pieces floored, remainder gets the rest
    const r = splitPayout({ amount: B('10000000001'), feeBps: 200, payees: [{ label: 'a', bps: 3333 }, { label: 'b', bps: 3333 }, { label: 'c', bps: 3334 }], remainder: 2 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fee).toBe(B('200000000'));          // 10000000001 * 200 / 10000, floored
    expect(r.net).toBe(B('9800000001'));
    expect(r.pieces[0]).toBe(B('3266340000'));  // 9800000001 * 3333 / 10000, floored
    expect(r.pieces[1]).toBe(B('3266340000'));
    expect(r.pieces[2]).toBe(r.net - r.pieces[0] - r.pieces[1]);
    expect(r.total).toBe(B('10000000001'));
  });
  it('a whole amount with no fee splits as written', () => {
    const r = splitPayout({ amount: B(1_000_000_000), feeBps: 0, payees: two, remainder: 0 });
    expect(r).toMatchObject({ ok: true, fee: B(0) });
    if (r.ok) expect(r.pieces).toEqual([B(900_000_000), B(100_000_000)]);
  });
  it('nothing is ever lost or created, whatever the amount, fee and shares', () => {
    let seed = 12345;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    for (let t = 0; t < 400; t++) {
      const n = 1 + rnd(8);
      const cuts: number[] = [];
      let left = 10_000;
      for (let k = 0; k < n - 1; k++) { const take = 1 + rnd(Math.max(1, left - (n - 1 - k))); const x = Math.min(take, left - (n - 1 - k)); cuts.push(x); left -= x; }
      cuts.push(left);
      const payees = cuts.map((bps, k) => ({ label: `p${k}`, bps }));
      const amount = B(1 + rnd(2_000_000_000)) * B(1 + rnd(1000)) + B(rnd(10));
      const r = splitPayout({ amount, feeBps: rnd(501), payees, remainder: rnd(n) });
      expect(r.ok).toBe(true);
      if (r.ok) { expect(r.total).toBe(amount); for (const p of r.pieces) expect(p >= B(0)).toBe(true); expect(r.fee + r.net).toBe(amount); }
    }
  });
});

describe('what the contract would refuse is refused here with a reason', () => {
  const base = { amount: B(1000), feeBps: 100, payees: two, remainder: 0 };
  it.each([
    [{ ...base, amount: B(0) }, 'amount'], [{ ...base, amount: B(-5) }, 'amount'],
    [{ ...base, feeBps: -1 }, 'fee_bps'], [{ ...base, feeBps: 1.5 }, 'fee_bps'], [{ ...base, feeBps: 501 }, 'fee_high'],
    [{ ...base, payees: [] }, 'payees_count'], [{ ...base, payees: Array.from({ length: 9 }, (_, k) => ({ label: `p${k}`, bps: 1111 })) }, 'payees_count'],
    [{ ...base, payees: [{ label: 'a', bps: 0 }, { label: 'b', bps: 10000 }] }, 'bps_value'], [{ ...base, payees: [{ label: 'a', bps: 10001 }] }, 'bps_value'],
    [{ ...base, payees: [{ label: 'a', bps: 9000 }, { label: 'b', bps: 999 }] }, 'bps_sum'],
    [{ ...base, remainder: 2 }, 'remainder'], [{ ...base, remainder: -1 }, 'remainder'],
    [{ ...base, amount: (B(1) << B(127)) }, 'amount'], [{ ...base, amount: (B(1) << B(126)) }, 'overflow'],
  ])('%#', (input, error) => { expect(splitPayout(input as never)).toEqual({ ok: false, error }); });
  it('eight payees are fine', () => {
    const payees = [1250, 1250, 1250, 1250, 1250, 1250, 1250, 1250].map((bps, k) => ({ label: `p${k}`, bps }));
    expect(splitPayout({ ...base, payees }).ok).toBe(true);
  });
});

describe('amounts as people write them', () => {
  it('reads decimals into whole units and writes them back', () => {
    expect(unitsOf('12.5')).toBe(B(125_000_000)); expect(unitsOf('0.0000001')).toBe(B(1)); expect(unitsOf(' 3 ')).toBe(B(30_000_000)); expect(unitsOf('0')).toBe(B(0));
    expect(formatUnits(B(125_000_000))).toBe('12.5'); expect(formatUnits(B(1))).toBe('0.0000001'); expect(formatUnits(B(30_000_000))).toBe('3');
  });
  it('refuses anything else, including more decimals than the token has', () => {
    for (const x of ['', ' ', '-1', '1e3', '1,5', '0.00000001', '01', '1.', '.5', 'abc', null, 5, undefined]) expect(unitsOf(x), String(x)).toBeNull();
  });
  it('reads the payee lines and names the first bad one', () => {
    expect(parsePayees('Seller, 9000\nAgent\t1000\n\n')).toEqual({ ok: true, payees: [{ label: 'Seller', bps: 9000 }, { label: 'Agent', bps: 1000 }] });
    expect(parsePayees('Seller, 9000\nAgent 1000')).toEqual({ ok: false, line: 2 });
    expect(parsePayees('Seller, x')).toEqual({ ok: false, line: 1 });
  });
});

describe('where the money plan asks for more than the contract can do', () => {
  it('the starting plan only differs from the contract in who pays (the contract takes the fee from the payees)', () => {
    const plan = defaultPlan();
    for (const k of FEE_KINDS) expect(planGaps(plan.fees[k]), k).toEqual(['payer_not_seller']);
  });
  it('flags a fee above 5%, a minimum or maximum, and a buyer or split payer; a plain seller-paid percentage has no gap', () => {
    expect(planGaps({ bps: 600, minUsd: 0, maxUsd: 0, payer: 'seller' })).toEqual(['fee_over_cap']);
    expect(planGaps({ bps: 100, minUsd: 5, maxUsd: 0, payer: 'seller' })).toEqual(['fee_clamp']);
    expect(planGaps({ bps: 100, minUsd: 0, maxUsd: 50, payer: 'split' })).toEqual(['fee_clamp', 'payer_not_seller']);
    expect(planGaps({ bps: 500, minUsd: 0, maxUsd: 0, payer: 'seller' })).toEqual([]);
  });
});

describe('the screen', () => {
  it('is a tab of the escrow section and only calculates', () => {
    expect(read('components/admin/escrow-tab.tsx')).toContain('<SplitPreviewPanel onUnauthorized={u} />');
    const s = read('components/admin/split-preview-panel.tsx');
    expect(s).not.toMatch(/method:\s*'(POST|PUT|DELETE)'/); expect(s).toContain('/api/admin/money-plan');
  });
  it('every word exists in both languages, and every error and gap has its text', () => {
    for (const [k, w] of Object.entries(SPLIT)) { expect(w.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(w.en), k).toBe(false); }
    for (const e of ['amount', 'fee_bps', 'fee_high', 'payees_count', 'bps_value', 'bps_sum', 'remainder', 'overflow']) expect((SPLIT as Record<string, unknown>)[`e_${e}`], e).toBeTruthy();
    for (const g of ['fee_over_cap', 'fee_clamp', 'payer_not_seller']) expect((SPLIT as Record<string, unknown>)[`gap_${g}`], g).toBeTruthy();
  });
});
