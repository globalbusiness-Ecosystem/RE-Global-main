import type { NavLanguage } from '@/lib/nav-i18n';
import { dl, type ChainDealLabelKey } from '@/lib/chain-deal-labels';

// What anyone may read about one deal on the network, turned into rows for the public page. Pure: no key, no network, no database.
// The input is the deal as the SDK decodes it from the chain: numbers as bigint (or text), unit variants as a one-item list, addresses as text.

export const DEAL_STATES = ['Created', 'Funded', 'Disputed', 'Completed', 'Refunded', 'Resolved', 'Expired', 'Cancelled'] as const;
export const MILESTONE_STATES = ['Open', 'Released', 'Refunded', 'Settled'] as const;
/** Pi test tokens (and every Stellar asset contract) count in 7 decimals. */
export const TOKEN_DECIMALS = 7;

export type DealView = {
  state: (typeof DEAL_STATES)[number];
  token: string;
  price: bigint;
  feeBps: number;
  deadline: bigint;
  milestones: { amount: bigint; state: (typeof MILESTONE_STATES)[number] }[];
  payees: { addr: string; bps: number }[];
};
export type DealRow = { label: string; value: string; ltr: boolean };

const big = (x: unknown): bigint | null => {
  try { return typeof x === 'bigint' ? x : typeof x === 'number' && Number.isInteger(x) ? BigInt(x) : typeof x === 'string' && /^-?[0-9]{1,40}$/.test(x) ? BigInt(x) : null; } catch { return null; }
};
const variant = <T extends string>(x: unknown, all: readonly T[]): T | null => {
  const name = Array.isArray(x) ? x[0] : x;
  return typeof name === 'string' && (all as readonly string[]).includes(name) ? (name as T) : null;
};

/** Reads the decoded deal; null when anything is missing or not what the contract writes (nothing is guessed). */
export function viewDeal(raw: unknown): DealView | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const state = variant(d.state, DEAL_STATES);
  const price = big(d.price); const deadline = big(d.deadline); const fee = big(d.fee_bps);
  if (!state || price === null || deadline === null || fee === null || typeof d.token !== 'string') return null;
  if (!Array.isArray(d.milestones) || !Array.isArray(d.payees)) return null;
  const milestones: DealView['milestones'] = [];
  for (const m of d.milestones) {
    const r = m as Record<string, unknown>; const amount = big(r?.amount); const st = variant(r?.state, MILESTONE_STATES);
    if (amount === null || !st) return null;
    milestones.push({ amount, state: st });
  }
  const payees: DealView['payees'] = [];
  for (const p of d.payees) {
    const r = p as Record<string, unknown>; const bps = big(r?.bps);
    if (typeof r?.addr !== 'string' || bps === null) return null;
    payees.push({ addr: r.addr, bps: Number(bps) });
  }
  return { state, token: d.token, price, feeBps: Number(fee), deadline, milestones, payees };
}

/** 1000000 -> "0.1", 12345678 -> "1.2345678": exact, no rounding, no floating point. */
export function fmtUnits(n: bigint, decimals: number = TOKEN_DECIMALS): string {
  const neg = n < BigInt(0); const s = (neg ? -n : n).toString().padStart(decimals + 1, '0');
  const whole = s.slice(0, s.length - decimals); const frac = s.slice(s.length - decimals).replace(/0+$/, '');
  return (neg ? '-' : '') + whole + (frac ? '.' + frac : '');
}
export const fmtPercent = (bps: number): string => fmtUnits(BigInt(bps), 2) + '%';
export const shortAddr = (a: string): string => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);
export function fmtTime(seconds: bigint): string {
  if (seconds <= BigInt(0) || seconds > BigInt(8640000000000)) return '—';
  return new Date(Number(seconds) * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

export function dealRows(v: DealView, lang: NavLanguage): DealRow[] {
  const rows: DealRow[] = [
    { label: dl('dealState', lang), value: dl(`st_${v.state}` as ChainDealLabelKey, lang), ltr: false },
    { label: dl('dealPrice', lang), value: fmtUnits(v.price), ltr: true },
    { label: dl('dealToken', lang), value: shortAddr(v.token), ltr: true },
    { label: dl('dealFee', lang), value: fmtPercent(v.feeBps), ltr: true },
    { label: dl('dealDeadline', lang), value: fmtTime(v.deadline), ltr: true },
  ];
  v.milestones.forEach((m, i) => rows.push({ label: `${dl('dealMilestones', lang)} ${i + 1}`, value: `${fmtUnits(m.amount)} · ${dl(`ms_${m.state}` as ChainDealLabelKey, lang)}`, ltr: false }));
  v.payees.forEach((p) => rows.push({ label: dl('dealPayees', lang), value: `${shortAddr(p.addr)} · ${fmtPercent(p.bps)}`, ltr: true }));
  return rows;
}
