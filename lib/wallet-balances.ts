// What the wallets hold: the native coin and every token, for the wallets the platform knows (the arbiters of the active contracts, the connected wallet) and any wallet the
// owner adds to look at. Pure: it checks the addresses it is given and turns Horizon's list into what the screen shows. It never touches the network or a key.

export const ADDRESS = /^G[A-Z2-7]{55}$/;
export const MAX_ADDRESSES = 20;

export type Hold = { code: string; issuer: string; amount: string };
export type WalletRead = { address: string; read: 'ok' | 'no_account' | 'unreachable'; balances: Hold[] };
export type Known = { address: string; role: 'arbiter'; contracts: string[] };

/** The addresses to read: only valid ones, without repeats, at most MAX_ADDRESSES. Null when the list is not a list, is empty, is too long or holds anything invalid. */
export function parseAddresses(list: unknown): string[] | null {
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_ADDRESSES) return null;
  const out = [...new Set(list.map((x) => (typeof x === 'string' ? x.trim() : '')))];
  return out.every((a) => ADDRESS.test(a)) ? out : null;
}

export const shortAddress = (a: string): string => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** The native coin first, then the tokens by name. */
export function sortHolds(list: readonly Hold[]): Hold[] {
  return [...list].sort((a, b) => (a.code === 'native' ? -1 : b.code === 'native' ? 1 : a.code.localeCompare(b.code)));
}

/** The wallets the platform knows from its list of contracts: the arbiters of each active contract, one entry per address with the contracts it judges. */
export function knownFrom(contracts: readonly { label: string; contractId: string; arbiters: readonly string[] }[]): Known[] {
  const map = new Map<string, Set<string>>();
  for (const c of contracts) for (const a of c.arbiters) if (ADDRESS.test(a)) (map.get(a) ?? map.set(a, new Set()).get(a)!).add(c.label || shortAddress(c.contractId));
  return [...map.entries()].slice(0, MAX_ADDRESSES).map(([address, set]) => ({ address, role: 'arbiter' as const, contracts: [...set] }));
}
