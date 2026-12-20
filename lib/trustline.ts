// A trustline lets an account hold a token (a Stellar asset). A wallet that must RECEIVE a deal's token needs one first, or the release is refused (error 13).
// This is the classic "change trust" operation, not a contract call. Pure code: it builds the transaction UNSIGNED (the wallet signs it) and looks inside a signed one
// before it is sent. No network, no private key (only the source's public key is used, to check the signature that is already on the transaction).
import { Account, Asset, Keypair, Operation, StrKey, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';

export const PASSPHRASE = 'Pi Testnet';
export const HORIZON = 'https://api.testnet.minepi.com';
export const INCLUSION_FEE = '1000000'; // the network refuses the default fee; it charges only what it needs
export const VALID_SECONDS = 600;
export const MAX_XDR_CHARS = 5000;
export const REASONS = ['too_long', 'not_xdr', 'fee_bump', 'muxed_source', 'not_one_op', 'not_trust', 'bad_asset', 'removes_trust', 'no_timebounds', 'expired', 'no_signature', 'bad_signature'] as const;
export type Reason = (typeof REASONS)[number];

export const isAssetCode = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9]{1,12}$/.test(s);
export const isIssuer = (s: unknown): s is string => typeof s === 'string' && StrKey.isValidEd25519PublicKey(s);

export type Built = { xdr: string; hash: string; expiresAt: string };
/** An unsigned change-trust transaction for `account` (`sequence` is the account's CURRENT sequence number; the builder adds one itself). The limit is the largest the network allows. */
export function buildTrustline(account: string, sequence: string, code: string, issuer: string, nowSec: number): Built {
  if (!isIssuer(account) || !isIssuer(issuer) || !isAssetCode(code)) throw new Error('bad input');
  if (!/^[0-9]{1,19}$/.test(sequence)) throw new Error('bad sequence');
  const max = nowSec + VALID_SECONDS;
  const tx = new TransactionBuilder(new Account(account, sequence), { fee: INCLUSION_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(Operation.changeTrust({ asset: new Asset(code, issuer) }))
    .setTimebounds(0, max)
    .build();
  return { xdr: tx.toXDR(), hash: tx.hash().toString('hex'), expiresAt: new Date(max * 1000).toISOString() };
}

export type Inspected = { hash: string; source: string; code: string; issuer: string; fee: string; expiresAt: string };
export type Inspect = { ok: true; info: Inspected } | { ok: false; reason: Reason };

/** Is this signed transaction exactly one "hold this token" operation, signed by its own source, not expired? Anything else is refused. */
export function inspectTrustline(xdrText: string, nowSec: number): Inspect {
  const text = typeof xdrText === 'string' ? xdrText.trim() : '';
  if (text.length > MAX_XDR_CHARS) return { ok: false, reason: 'too_long' };
  let tx;
  try { tx = TransactionBuilder.fromXDR(text, PASSPHRASE); } catch { return { ok: false, reason: 'not_xdr' }; }
  if (!(tx instanceof Transaction)) return { ok: false, reason: 'fee_bump' };
  if (!tx.source.startsWith('G')) return { ok: false, reason: 'muxed_source' };
  if (tx.operations.length !== 1) return { ok: false, reason: 'not_one_op' };
  const op = tx.operations[0];
  if (op.type !== 'changeTrust') return { ok: false, reason: 'not_trust' };
  if (op.source && op.source !== tx.source) return { ok: false, reason: 'not_trust' };
  const line = op.line as { code?: string; issuer?: string } | undefined;
  if (!line || !isAssetCode(line.code) || !isIssuer(line.issuer)) return { ok: false, reason: 'bad_asset' };
  if (Number(op.limit) === 0) return { ok: false, reason: 'removes_trust' };
  const max = Number(tx.timeBounds?.maxTime ?? 0);
  if (!max) return { ok: false, reason: 'no_timebounds' };
  if (max <= nowSec || max - nowSec > 3600) return { ok: false, reason: 'expired' };
  if (!tx.signatures.length) return { ok: false, reason: 'no_signature' };
  const kp = Keypair.fromPublicKey(tx.source);
  const hash = tx.hash();
  if (!tx.signatures.some((s) => { try { return kp.verify(hash, s.signature()); } catch { return false; } })) return { ok: false, reason: 'bad_signature' };
  return { ok: true, info: { hash: hash.toString('hex'), source: tx.source, code: line.code, issuer: line.issuer, fee: tx.fee, expiresAt: new Date(max * 1000).toISOString() } };
}
