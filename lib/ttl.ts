import { isContractId, validAlias } from '@/lib/escrow-config';
import { parseWasmHash } from '@/lib/wasm-hash';

// How long a contract's storage on the chain will live. Everything on a Soroban chain has a "live until" ledger: after it, the entry is archived and calls fail
// until someone restores it. The deal contract renews each deal every time the deal is touched (contracts/deal/src/lib.rs, TTL_MIN and TTL_MAX), but nothing in the
// contract renews the contract itself (its settings: arbiters, threshold, pause) or its code. Those need someone to extend them from time to time.
// Pure: it reads numbers the caller already fetched and builds a command; it holds no key and sends nothing.

export const LEDGERS_PER_DAY = 17_280; // one ledger every 5 seconds, the same figure as DAY in the contracts
export const WARN_DAYS = 30; // under a month: plan the renewal
export const URGENT_DAYS = 7; // under a week: renew now
export const MAX_DAYS = 365; // the longest the script asks for (the contract itself asks for 365 on a deal)
export const DEFAULT_DAYS = 90;

export type TtlLevel = 'ok' | 'soon' | 'urgent' | 'expired';
export type Ttl = { liveUntil: number; latest: number };

/** Whole days left (rounded down; zero or less means it is already over). */
export const daysLeft = (t: Ttl): number => Math.floor((t.liveUntil - t.latest) / LEDGERS_PER_DAY);

export const levelOf = (days: number): TtlLevel => (days <= 0 ? 'expired' : days < URGENT_DAYS ? 'urgent' : days < WARN_DAYS ? 'soon' : 'ok');

const ORDER: TtlLevel[] = ['expired', 'urgent', 'soon', 'ok'];
/** The most pressing level of a list (none given means ok). */
export const worstLevel = (levels: readonly TtlLevel[]): TtlLevel => ORDER.find((l) => levels.includes(l)) ?? 'ok';

export const cleanDays = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isInteger(n) && n >= 1 && n <= MAX_DAYS ? n : DEFAULT_DAYS;
};

/**
 * The command that extends a contract's storage, from your own computer with your own key. Without `send` it only simulates and prints the cost.
 * Returns null when the contract address or the alias is not valid.
 */
export function extendCommand(o: { contractId: string; wasmHash?: string | null; days: number; alias: string; send: boolean }): string | null {
  if (!isContractId(o.contractId) || !validAlias(o.alias)) return null;
  const wasm = o.wasmHash ? parseWasmHash(o.wasmHash) : null;
  return `DEPLOYER_SECRET=$(stellar keys secret ${o.alias}) node scripts/ttl-extend.mjs --contract ${o.contractId}${wasm ? ` --wasm ${wasm}` : ''} --days ${cleanDays(o.days)}${o.send ? ' --send' : ''}`;
}

/** What the network said about one contract's storage, as the ttl route answers it (days left and level of the settings and of the code). */
export type TtlFact = {
  read: 'ok' | 'not_found' | 'unreachable';
  instance: { days: number; level: TtlLevel } | null;
  code: { days: number; level: TtlLevel } | null;
};

/**
 * Is the contract's storage going to be there? bad: archived already, or the settings or the code have under a week (or none). soon: under a month, plan the renewal.
 * unread: we could not see it (no answer, or the network did not respond): that is not the same as fine. A code we could not find does not hide the settings.
 */
export function ttlVerdict(f: TtlFact | null | undefined): 'ok' | 'soon' | 'bad' | 'unread' {
  if (!f || f.read === 'unreachable') return 'unread';
  if (f.read === 'not_found' || !f.instance) return 'bad';
  const w = worstLevel([f.instance.level, ...(f.code ? [f.code.level] : [])]);
  return w === 'ok' ? 'ok' : w === 'soon' ? 'soon' : 'bad';
}

/** The command that extends several contracts in one run (the script reads each wasm hash from the network). Null when something is not valid or there is none or too many. */
export function extendAllCommand(o: { contractIds: string[]; days: number; alias: string; send: boolean }): string | null {
  const ids = [...new Set(o.contractIds)];
  if (ids.length === 0 || ids.length > 20 || !ids.every(isContractId) || !validAlias(o.alias)) return null;
  return `DEPLOYER_SECRET=$(stellar keys secret ${o.alias}) node scripts/ttl-extend-all.mjs --contracts ${ids.join(',')} --days ${cleanDays(o.days)}${o.send ? ' --send' : ''}`;
}

/** Of the active contracts' remaining days (the smaller of settings and code; 0 when archived), how many are under WARN_DAYS and what is the lowest. Undefined when all are fine or nothing was read. */
export function lowTtl(days: readonly number[]): { count: number; minDays: number } | undefined {
  const low = days.filter((d) => Number.isFinite(d) && d < WARN_DAYS);
  return low.length ? { count: low.length, minDays: Math.max(0, Math.min(...low)) } : undefined;
}
