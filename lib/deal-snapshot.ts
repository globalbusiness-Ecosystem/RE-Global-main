import { scValToNative, type xdr } from '@stellar/stellar-sdk';

// What the chain says about one deal, and where it disagrees with our records or needs a person. Pure: it reads an entry the caller already fetched.
// It never maps a deal state onto a platform status (the two are different things); it only reports facts that can be checked.

export const STATES = ['Created', 'Funded', 'Disputed', 'Completed', 'Refunded', 'Resolved', 'Expired', 'Cancelled'] as const;
export const MSTATES = ['Open', 'Released', 'Refunded', 'Settled'] as const;
export type DealState = (typeof STATES)[number];
export type MilestoneState = (typeof MSTATES)[number];
export const DISPUTE_EXPIRY_DAYS = 60; // contracts/deal/src/lib.rs DISPUTE_EXPIRY_SECS
export const DISPUTE_WARN_DAYS = 50;

export type Snapshot = { state: DealState; price: bigint; deadline: number; disputedAt: number; payees: number; feeBps: number; milestones: { amount: bigint; state: MilestoneState }[] };

const tag = <T extends string>(list: readonly T[], v: unknown): T | null => {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && (list as readonly string[]).includes(s) ? (s as T) : null;
};
const big = (v: unknown): bigint | null => (typeof v === 'bigint' ? v : typeof v === 'number' && Number.isSafeInteger(v) ? BigInt(v) : null);
const secs = (v: unknown): number | null => { const b = big(v); return b !== null && b >= BigInt(0) && b < BigInt(Number.MAX_SAFE_INTEGER) ? Number(b) : null; };

/** A deal as the contract stores it (already turned into plain values), or null when it does not have the expected shape. */
export function parseDeal(native: unknown): Snapshot | null {
  if (!native || typeof native !== 'object') return null;
  const o = native as Record<string, unknown>;
  const state = tag(STATES, o.state);
  const price = big(o.price);
  const deadline = secs(o.deadline);
  const disputedAt = secs(o.disputed_at);
  const feeBps = typeof o.fee_bps === 'number' ? o.fee_bps : null;
  if (!state || price === null || deadline === null || disputedAt === null || feeBps === null || !Array.isArray(o.payees) || !Array.isArray(o.milestones)) return null;
  const milestones: Snapshot['milestones'] = [];
  for (const m of o.milestones) {
    const x = (m ?? {}) as Record<string, unknown>;
    const amount = big(x.amount); const ms = tag(MSTATES, x.state);
    if (amount === null || !ms) return null;
    milestones.push({ amount, state: ms });
  }
  return { state, price, deadline, disputedAt, payees: o.payees.length, feeBps, milestones };
}

/** The deal stored in a ledger entry of the deal contract, or null when the entry is not a deal. */
export function snapshotOfEntry(data: xdr.LedgerEntryData): Snapshot | null {
  try {
    if (data.switch().name !== 'contractData') return null;
    return parseDeal(scValToNative(data.contractData().val()));
  } catch { return null; }
}

export type Finding = 'unreachable' | 'unreadable' | 'not_on_chain' | 'no_ref' | 'ref_other' | 'overdue_funded' | 'never_funded' | 'refunded_but_completed' | 'split_but_completed' | 'dispute_aging' | 'dispute_expirable';
export type Severity = 'bad' | 'warn' | 'info';
export const FINDINGS: Record<Finding, Severity> = {
  not_on_chain: 'bad', no_ref: 'bad', ref_other: 'bad', unreadable: 'bad',
  overdue_funded: 'warn', dispute_aging: 'warn', dispute_expirable: 'warn', refunded_but_completed: 'warn', split_but_completed: 'warn',
  never_funded: 'info', unreachable: 'info',
};

export type Tie = { platformId: string; contractId: string; dealId: string };
export type Ref = { platformContractId: string; contractId: string; dealId: string };

/** The tie of a platform contract against the register of deal references (our own database, no network). */
export function dbFindings(t: Tie, ref: Ref | null | undefined): Finding[] {
  if (!ref) return ['no_ref'];
  return ref.platformContractId === t.platformId && ref.contractId === t.contractId && ref.dealId === t.dealId ? [] : ['ref_other'];
}

/** References that no platform contract carries any more (or carries differently): they would keep a deal number locked for nothing. */
export function orphanRefs(refs: readonly (Ref & { id: string })[], ties: readonly Tie[]): (Ref & { id: string })[] {
  return refs.filter((r) => !ties.some((t) => t.platformId === r.platformContractId && t.contractId === r.contractId && t.dealId === r.dealId));
}

/** What the chain shows about a deal that someone should act on. Times are in seconds, like the contract's clock. */
export function chainFindings(read: 'found' | 'not_found' | 'unreachable', snap: Snapshot | null, nowSec: number): Finding[] {
  if (read === 'unreachable') return ['unreachable'];
  if (read === 'not_found') return ['not_on_chain'];
  if (!snap) return ['unreadable'];
  const out: Finding[] = [];
  const late = nowSec > snap.deadline;
  if (snap.state === 'Funded' && late) out.push('overdue_funded');
  if (snap.state === 'Created' && late) out.push('never_funded');
  if (snap.state === 'Disputed') {
    const age = (nowSec - snap.disputedAt) / 86_400;
    if (age >= DISPUTE_EXPIRY_DAYS) out.push('dispute_expirable'); else if (age >= DISPUTE_WARN_DAYS) out.push('dispute_aging');
  }
  return out;
}

/** Money that went back on the chain while our record still says the sale stands. A fact for a person to act on: no record is changed by it. */
export function recordFindings(snap: Snapshot | null, platformStatus: string): Finding[] {
  if (!snap || platformStatus !== 'completed') return [];
  if (snap.state === 'Refunded') return ['refunded_but_completed'];
  // A decided or expired dispute may have returned part of the money to the buyer.
  return snap.state === 'Resolved' || snap.state === 'Expired' ? ['split_but_completed'] : [];
}

export const worst = (f: readonly Finding[]): Severity | null => (f.some((x) => FINDINGS[x] === 'bad') ? 'bad' : f.some((x) => FINDINGS[x] === 'warn') ? 'warn' : f.length ? 'info' : null);
