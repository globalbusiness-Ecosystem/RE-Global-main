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
