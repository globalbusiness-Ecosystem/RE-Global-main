import { xdr, Address } from '@stellar/stellar-sdk';
import { isContractId } from '@/lib/escrow-config';

// The Deal ID. The deal contract numbers its deals itself (1, 2, 3 ...) and that number never changes, so it is the one fixed id of a deal on the chain.
// A deal is named worldwide by the pair (contract, number): the "deal reference". These helpers are pure: no key, no network, no database.

const U64_MAX = BigInt('18446744073709551615');

/** The canonical text of a deal number, or null when it is not a valid one (digits only, no leading zero, 1 up to the largest u64). */
export function parseDealId(x: unknown): string | null {
  const s = typeof x === 'number' && Number.isSafeInteger(x) ? String(x) : typeof x === 'string' ? x.trim() : '';
  if (!/^[1-9][0-9]{0,19}$/.test(s)) return null;
  return BigInt(s) <= U64_MAX ? s : null;
}

/** The worldwide name of one deal: the contract and the number the contract gave it. */
export const dealRef = (contractId: string, dealId: string): string => `${contractId}:${dealId}`;

export function parseDealRef(x: unknown): { contractId: string; dealId: string } | null {
  if (typeof x !== 'string') return null;
  const [c, d, extra] = x.split(':');
  if (extra !== undefined || !isContractId(c)) return null;
  const id = parseDealId(d);
  return id ? { contractId: c, dealId: id } : null;
}

/** A short form for screens and receipts: the last four characters of the contract and the number. */
export const shortDealRef = (contractId: string, dealId: string): string => `D-${contractId.slice(-4)}-${dealId}`;

/** The id of the platform's own record of a deal reference (one record per reference, so a reference can belong to one platform contract only). */
export const dealRefDocId = (contractId: string, dealId: string): string => `${contractId}_${dealId}`;

/** The storage key the deal contract keeps a deal under: Key::Deal(id), a vector of the symbol "Deal" and the u64 id. */
export function dealLedgerKey(contractId: string, dealId: string): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(contractId).toScAddress(),
    key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Deal'), xdr.ScVal.scvU64(xdr.Uint64.fromString(dealId))]),
    durability: xdr.ContractDataDurability.persistent(),
  }));
}
