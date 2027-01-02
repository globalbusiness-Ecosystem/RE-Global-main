// The admin side of the project register contract (contracts/project): what the platform's unit looks like on chain, and how
// it compares with what the chain holds. Pure: no network, no key, no SDK. The limits repeat the contract's own.
import { isAccountId } from './escrow-config';

export const MAX_BATCH = 20;
export const MAX_SHARES = 1_000_000;
export const MAX_CODE_LEN = 32;
/** Prices go on chain as whole numbers with 7 decimals, whatever the currency. */
export const PRICE_DECIMALS = 7;
export const MAX_WASM_BYTES = 64 * 1024;

export type UnitTerms = { unitId: string; number: number; floor: number; price: string; currency: string; shares: number };
export type ChainUnit = { number: number; floor: number; price: string; currency: string; shares: number; sold: number; held: boolean; paused: boolean };
export type UnitState = 'invalid' | 'missing' | 'same' | 'changed' | 'locked';

export const OPS = ['upload', 'deploy', 'register', 'update', 'pause', 'unit_pause', 'propose', 'accept', 'cancel_admin', 'record_sale', 'void_sale', 'transfer', 'void_transfer'] as const;
/** The first contract version that records resales. */
export const TRANSFER_VERSION = 2;
export type Op = (typeof OPS)[number];
export const isOp = (x: unknown): x is Op => (OPS as readonly unknown[]).includes(x);

export function chainPrice(price: unknown): string | null {
  const n = Number(price);
  if (!Number.isFinite(n) || n <= 0 || n >= 1e18) return null;
  const v = BigInt(n.toFixed(PRICE_DECIMALS).replace('.', ''));
  return v > BigInt(0) ? v.toString() : null;
}

/** What the contract would store for a listing of a project, or null when the listing cannot go on chain. */
export function termsOf(listing: Record<string, unknown>): UnitTerms | null {
  const unitId = typeof listing.unitCode === 'string' ? listing.unitCode : '';
  const price = chainPrice(listing.price);
  const currency = String(listing.currency || 'PI').toUpperCase();
  const number = Number(listing.unitNumber);
  // The contract keeps a whole floor level; the exact floor (mezzanine, named floors) is part of the unit code.
  const floor = Math.floor(Number(listing.floor) || 0);
  const shares = listing.type === 'tokenized' ? Number(listing.totalShares) : 1;
  if (!unitId || unitId.length > MAX_CODE_LEN || !price || !/^[A-Z0-9_]{1,12}$/.test(currency)) return null;
  if (!Number.isInteger(number) || number < 0 || !Number.isInteger(shares) || shares < 1 || shares > MAX_SHARES) return null;
  return { unitId, number, floor, price, currency, shares };
}

export function unitState(terms: UnitTerms | null, chain: ChainUnit | undefined): UnitState {
  if (!terms) return 'invalid';
  if (!chain) return 'missing';
  const same = chain.number === terms.number && chain.floor === terms.floor && chain.price === terms.price && chain.currency === terms.currency && chain.shares === terms.shares;
  if (same) return 'same';
  // The contract refuses to change a unit with sales or a running reservation.
  return chain.sold > 0 || chain.held ? 'locked' : 'changed';
}

/** A wasm file as uploaded by the admin: base64, starting with the wasm magic bytes, within the size limit. */
export function readWasm(base64: unknown): Uint8Array | null {
  if (typeof base64 !== 'string' || !base64 || base64.length > Math.ceil(MAX_WASM_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  const b = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return b.length > 8 && b.length <= MAX_WASM_BYTES && b[0] === 0 && b[1] === 0x61 && b[2] === 0x73 && b[3] === 0x6d ? b : null;
}

export const isAdminAddress = isAccountId;

const ERRORS: Record<number, string> = {
  1: 'BadConfig', 2: 'BadAmount', 3: 'NotFound', 4: 'Exists', 5: 'SoldOut', 6: 'Reserved', 7: 'InUse', 8: 'NotWhole', 9: 'PaymentUsed', 10: 'BadDeadline', 11: 'Paused', 12: 'NothingPending', 13: 'NotHeld',
};
export function projectErrorName(message: string): string | null {
  const m = /Error\(Contract, #(\d{1,3})\)/.exec(message);
  return m ? ERRORS[Number(m[1])] ?? `#${m[1]}` : null;
}

/** A purchase as the platform holds it: shares of a tokenized unit, a whole unit (count 1), or a resale of shares. */
export type Purchase = { paymentId: string; unitId: string; username: string; count: number; amount: number; status: string; uid: string; resale?: { fromUid: string; fromName: string } };
export type ChainSale = { unitId: string; count: number; void: boolean };
export type SaleState = 'pending' | 'recorded' | 'to_void' | 'voided';

/**
 * Where a purchase stands, from the platform's record and the chain's. Nothing else is stored about it, so a transaction
 * that fails or is never signed leaves the purchase waiting. Null: nothing to do (it was never owned and never recorded).
 */
export function saleState(status: string, chain: ChainSale | undefined): SaleState | null {
  const owned = status === 'confirmed';
  if (!chain) return owned ? 'pending' : null;
  if (chain.void) return 'voided';
  return owned ? 'recorded' : 'to_void';
}
