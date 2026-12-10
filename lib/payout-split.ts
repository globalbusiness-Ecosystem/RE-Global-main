import type { FeeRule } from '@/lib/money-plan';

// How the deal contract divides a payout, worked out exactly as the contract does it (whole token units, rounding down, the leftover to one named payee),
// so the owner can see before anything is created what each person will receive, and where the money plan asks for more than the contract can do.
// Pure and exact (BigInt): no float, no key, no network. tests/payout-split.test.ts keeps the limits below equal to the ones in contracts/deal/src/lib.rs.

export const CONTRACT = { maxFeeBps: 500, maxPayees: 8, bpsTotal: 10_000, decimals: 7 } as const;
const I128_MAX = (BigInt(1) << BigInt(127)) - BigInt(1);
const ZERO = BigInt(0);
const TEN_K = BigInt(10_000);

export type PayeeIn = { label: string; bps: number };
export type SplitInput = { amount: bigint; feeBps: number; payees: PayeeIn[]; remainder: number };
export type SplitError = 'amount' | 'fee_bps' | 'fee_high' | 'payees_count' | 'bps_value' | 'bps_sum' | 'remainder' | 'overflow';
export type SplitResult = { ok: true; fee: bigint; net: bigint; pieces: bigint[]; total: bigint } | { ok: false; error: SplitError };

const pow10 = (d: number): bigint => { let r = BigInt(1); for (let k = 0; k < d; k++) r *= BigInt(10); return r; };
const mul = (a: bigint, b: bigint): bigint | null => { const r = a * b; return r > I128_MAX ? null : r; };

/** The contract's pay_payees: fee = amount * fee_bps / 10000 (down); each payee but the remainder one gets net * bps / 10000 (down); the remainder payee gets what is left. */
export function splitPayout(i: SplitInput): SplitResult {
  if (typeof i.amount !== 'bigint' || i.amount <= ZERO || i.amount > I128_MAX) return { ok: false, error: 'amount' };
  if (!Number.isInteger(i.feeBps) || i.feeBps < 0) return { ok: false, error: 'fee_bps' };
  if (i.feeBps > CONTRACT.maxFeeBps) return { ok: false, error: 'fee_high' };
  const n = i.payees.length;
  if (n === 0 || n > CONTRACT.maxPayees) return { ok: false, error: 'payees_count' };
  if (!Number.isInteger(i.remainder) || i.remainder < 0 || i.remainder >= n) return { ok: false, error: 'remainder' };
  let sum = 0;
  for (const p of i.payees) {
    if (!Number.isInteger(p.bps) || p.bps < 1 || p.bps > CONTRACT.bpsTotal) return { ok: false, error: 'bps_value' };
    sum += p.bps;
  }
  if (sum !== CONTRACT.bpsTotal) return { ok: false, error: 'bps_sum' };
  const feeProduct = mul(i.amount, BigInt(i.feeBps));
  if (feeProduct === null) return { ok: false, error: 'overflow' };
  const fee = feeProduct / TEN_K;
  const net = i.amount - fee;
  const pieces: bigint[] = [];
  let given = ZERO;
  for (let k = 0; k < n; k++) {
    if (k === i.remainder) { pieces.push(ZERO); continue; }
    const product = mul(net, BigInt(i.payees[k].bps));
    if (product === null) return { ok: false, error: 'overflow' };
    const piece = product / TEN_K;
    given += piece;
    pieces.push(piece);
  }
  pieces[i.remainder] = net - given;
  return { ok: true, fee, net, pieces, total: fee + pieces.reduce((a, b) => a + b, ZERO) };
}

/** A decimal amount as written by a person ("12.5") to whole token units. Null for anything that is not a plain non-negative number with at most `decimals` decimals. */
export function unitsOf(text: unknown, decimals: number = CONTRACT.decimals): bigint | null {
  if (typeof text !== 'string') return null;
  const m = text.trim().match(/^(0|[1-9][0-9]{0,30})(?:\.([0-9]{1,30}))?$/);
  if (!m) return null;
  const frac = m[2] ?? '';
  if (frac.length > decimals) return null;
  return BigInt(m[1]) * pow10(decimals) + BigInt(frac.padEnd(decimals, '0') || '0');
}

export function formatUnits(units: bigint, decimals: number = CONTRACT.decimals): string {
  const base = pow10(decimals);
  const whole = units / base;
  const frac = (units % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

export type GapId = 'fee_over_cap' | 'fee_clamp' | 'payer_not_seller';

/** Where the money plan asks for more than the contract can enforce for a fee of this kind. */
export function planGaps(rule: FeeRule): GapId[] {
  const out: GapId[] = [];
  if (rule.bps > CONTRACT.maxFeeBps) out.push('fee_over_cap');
  if (rule.minUsd > 0 || rule.maxUsd > 0) out.push('fee_clamp');
  if (rule.payer !== 'seller') out.push('payer_not_seller');
  return out;
}

/** "name, bps" per line (comma or tab). Returns the rows, or the number of the first line that is not one. */
export function parsePayees(text: string): { ok: true; payees: PayeeIn[] } | { ok: false; line: number } {
  const payees: PayeeIn[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  for (let k = 0; k < lines.length; k++) {
    const m = lines[k].match(/^(.{1,40}?)\s*[,\t]\s*([0-9]{1,5})$/);
    if (!m) return { ok: false, line: k + 1 };
    payees.push({ label: m[1].trim(), bps: Number(m[2]) });
  }
  return { ok: true, payees };
}
