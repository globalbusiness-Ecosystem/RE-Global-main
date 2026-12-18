// The record of a contract: its registry entry, what the network says about it, the tokens its deals use and every deal with its terms, parties, milestones
// and state. It is what an owner saves (a snapshot with a date) and downloads (JSON for the whole record, CSV for the deals). Pure: no network, no key.
import { toCsv } from '@/lib/csv';
import { isOpenState } from '@/lib/deal-wallets';

export const RECORD_VERSION = 1;
export const MAX_DEALS = 200;

export type DealRecord = {
  id: string; state: string; buyer: string; token: string; feeTo: string; feeBps: number; price: string; deadline: number; disputedAt: number; remainder: number;
  payees: { addr: string; bps: number }[];
  milestones: { amount: string; state: string; buyerOk: boolean; leadOk: boolean }[];
};
export type TokenRecord = { token: string; read: string; listed: boolean; perDeal: string | null; total: string | null; paused: boolean | null };
export type DealTotals = { count: number; open: number; byState: Record<string, number>; lockedAmount: string };
export type ContractRecord = {
  version: number; savedAt: string; network: string;
  contract: { contractId: string; kind: string; status: string; visibility: string; label: string; note: string; wasmHash: string; arbiters: string[]; threshold: number };
  chain: { read: string; arbiters: string[] | null; threshold: number | null; waitingChange: boolean; wasmHash: string | null; instanceLiveUntil: number | null; codeLiveUntil: number | null; latestLedger: number | null };
  tokens: TokenRecord[];
  deals: DealRecord[]; dealsRead: 'ok' | 'unreachable' | 'not_applicable'; dealsTruncated: boolean;
  totals: DealTotals;
};

const tagOf = (v: unknown): string => (Array.isArray(v) ? String(v[0] ?? '') : typeof v === 'string' ? v : '');
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const whole = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'bigint' ? Number(v) : 0);
const amount = (v: unknown): string => (typeof v === 'bigint' ? v.toString() : typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : typeof v === 'string' && /^\d+$/.test(v) ? v : '0');

/** A deal as the contract stores it (already turned into plain values) as plain, JSON-safe data, or null when it has not the expected shape. */
export function dealRecord(id: string, native: unknown): DealRecord | null {
  if (!native || typeof native !== 'object') return null;
  const o = native as Record<string, unknown>;
  const state = tagOf(o.state);
  if (!state || !Array.isArray(o.payees) || !Array.isArray(o.milestones)) return null;
  return {
    id, state, buyer: text(o.buyer), token: text(o.token), feeTo: text(o.fee_to), feeBps: whole(o.fee_bps), price: amount(o.price),
    deadline: whole(o.deadline), disputedAt: whole(o.disputed_at), remainder: whole(o.remainder),
    payees: o.payees.map((p) => { const x = (p ?? {}) as Record<string, unknown>; return { addr: text(x.addr), bps: whole(x.bps) }; }),
    milestones: o.milestones.map((m) => { const x = (m ?? {}) as Record<string, unknown>; return { amount: amount(x.amount), state: tagOf(x.state), buyerOk: x.buyer_ok === true, leadOk: x.lead_ok === true }; }),
  };
}

/** How many deals, how many can still pay, how many in each state, and how much money the funded and disputed ones hold. */
export function totalsOf(deals: DealRecord[]): DealTotals {
  const byState: Record<string, number> = {};
  let locked = BigInt(0);
  for (const d of deals) {
    byState[d.state] = (byState[d.state] ?? 0) + 1;
    if (d.state === 'Funded' || d.state === 'Disputed') locked += BigInt(d.price);
  }
  return { count: deals.length, open: deals.filter((d) => isOpenState(d.state)).length, byState, lockedAmount: locked.toString() };
}

/** A file name that names the contract and the moment: contract-CAXT-OVMK5-20261218-2131 (no extension). */
export function recordFilename(contractId: string, savedAt: string): string {
  const stamp = savedAt.slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  return `contract-${contractId.slice(0, 4)}-${contractId.slice(-5)}-${stamp}`;
}

export const recordJson = (r: ContractRecord): string => JSON.stringify(r, null, 2);

const DEAL_HEADERS = ['deal', 'state', 'buyer', 'token', 'fee_to', 'fee_bps', 'price', 'deadline', 'disputed_at', 'payees', 'milestones'];
/** The deals as CSV, one row each. Parties and milestones are joined in one cell; a cell that starts like a formula is neutralised by toCsv. */
export function dealsCsv(deals: DealRecord[]): string {
  return toCsv(DEAL_HEADERS, deals.map((d) => [
    d.id, d.state, d.buyer, d.token, d.feeTo, d.feeBps, d.price, d.deadline, d.disputedAt,
    d.payees.map((p) => `${p.addr}:${p.bps}`).join('|'),
    d.milestones.map((m) => `${m.amount}:${m.state}:${m.buyerOk ? 'buyer_ok' : '-'}:${m.leadOk ? 'lead_ok' : '-'}`).join('|'),
  ]));
}
