// The wallets a deal pays (its payees and the fee address) and the classic asset behind its token, read from what the chain stores. Pure.
// A payee that is a contract address (C…) needs no trustline, so only classic wallets (G…) are checked.

export type Parties = { token: string; feeTo: string; payees: string[] };
export type AssetRef = { code: string; issuer: string };

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The token and the paid wallets of a deal as the contract stores it (already turned into plain values), or null when it has not the expected shape. */
export function partiesOfNative(native: unknown): Parties | null {
  if (!native || typeof native !== 'object') return null;
  const o = native as Record<string, unknown>;
  if (!str(o.token) || !str(o.fee_to) || !Array.isArray(o.payees)) return null;
  const payees = o.payees.map((p) => str((p as Record<string, unknown> | null)?.addr)).filter(Boolean);
  return payees.length ? { token: str(o.token), feeTo: str(o.fee_to), payees } : null;
}

/** A deal that can still pay someone: created, funded or in a dispute. Once it is closed (completed, refunded, resolved, expired, cancelled) nothing is paid any more. */
export const isOpenState = (state: string): boolean => state === 'Created' || state === 'Funded' || state === 'Disputed';

/** The classic wallets to check: the payees, then the fee address, without repeats, at most ten. */
export function walletsToCheck(p: Parties): string[] {
  return [...new Set([...p.payees, p.feeTo].filter((a) => /^G[A-Z2-7]{55}$/.test(a)))].slice(0, 10);
}

/** The name a Stellar Asset Contract gives ("CODE:ISSUER", or "native"): the classic asset, 'native', or null for anything else. */
export function assetOfName(name: unknown): AssetRef | 'native' | null {
  if (name === 'native') return 'native';
  const m = typeof name === 'string' ? /^([A-Za-z0-9]{1,12}):(G[A-Z2-7]{55})$/.exec(name) : null;
  return m ? { code: m[1], issuer: m[2] } : null;
}
