import { Address, scValToNative, xdr } from '@stellar/stellar-sdk';

// A token the deal contract lists: its two caps and its own pause switch. The contract keeps it under the key Token(address) (persistent storage) as the struct
// TokenInfo { per_deal, total, paused }. Pure: it builds the key and reads an entry the caller already fetched. It mirrors what lower_caps accepts, so the screen can
// say in advance what the contract would refuse.

export type TokenInfo = { perDeal: bigint; total: bigint; paused: boolean };

export function tokenLedgerKey(contractId: string, token: string): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(contractId).toScAddress(),
    key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Token'), new Address(token).toScVal()]),
    durability: xdr.ContractDataDurability.persistent(),
  }));
}

const big = (v: unknown): bigint | null => (typeof v === 'bigint' ? v : typeof v === 'number' && Number.isSafeInteger(v) ? BigInt(v) : null);

/** The token info as the contract stores it (already turned into plain values), or null when it does not have the expected shape. */
export function parseTokenInfo(native: unknown): TokenInfo | null {
  if (!native || typeof native !== 'object') return null;
  const o = native as Record<string, unknown>;
  const perDeal = big(o.per_deal); const total = big(o.total);
  if (perDeal === null || total === null || typeof o.paused !== 'boolean') return null;
  return { perDeal, total, paused: o.paused };
}

export function tokenInfoOfEntry(data: xdr.LedgerEntryData): TokenInfo | null {
  try {
    if (data.switch().name !== 'contractData') return null;
    return parseTokenInfo(scValToNative(data.contractData().val()));
  } catch { return null; }
}

const AMOUNT = /^[1-9][0-9]{0,29}$/;
export type CapsCheck = 'ok' | 'same' | 'raises' | 'bad_numbers';

/** What lower_caps would do with these numbers: the contract refuses a zero cap, a total under the per deal cap, and any cap above the current one. null when the numbers are not typed yet. */
export function capsCheck(info: TokenInfo, perDeal: string, total: string): CapsCheck | null {
  if (!AMOUNT.test(perDeal) || !AMOUNT.test(total)) return null;
  const p = BigInt(perDeal); const t = BigInt(total);
  if (t < p) return 'bad_numbers';
  if (p > info.perDeal || t > info.total) return 'raises';
  return p === info.perDeal && t === info.total ? 'same' : 'ok';
}

// A change of the caps of a token (or the listing of a new one) waits out the timelock under the key QToken(address) as the struct PendingToken { per_deal, total, eta }.
export type QueuedToken = { perDeal: bigint; total: bigint; eta: number };

export function queuedTokenLedgerKey(contractId: string, token: string): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(contractId).toScAddress(),
    key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('QToken'), new Address(token).toScVal()]),
    durability: xdr.ContractDataDurability.persistent(),
  }));
}

export function parseQueuedToken(native: unknown): QueuedToken | null {
  if (!native || typeof native !== 'object') return null;
  const o = native as Record<string, unknown>;
  const perDeal = big(o.per_deal); const total = big(o.total); const eta = big(o.eta);
  if (perDeal === null || total === null || eta === null || eta < BigInt(0) || eta > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return { perDeal, total, eta: Number(eta) };
}

export function queuedTokenOfEntry(data: xdr.LedgerEntryData): QueuedToken | null {
  try {
    if (data.switch().name !== 'contractData') return null;
    return parseQueuedToken(scValToNative(data.contractData().val()));
  } catch { return null; }
}

/** Which kind of token entry a ledger key is: 'Token' (caps and switch), 'QToken' (a waiting change), or null for anything else. */
export function entryName(key: xdr.LedgerKey): 'Token' | 'QToken' | null {
  try {
    if (key.switch().name !== 'contractData') return null;
    const parts = key.contractData().key().vec();
    const n = parts && parts.length === 2 && parts[0].switch().name === 'scvSymbol' ? parts[0].sym().toString() : null;
    return n === 'Token' || n === 'QToken' ? n : null;
  } catch { return null; }
}
