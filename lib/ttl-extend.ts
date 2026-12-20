// Extending how long a contract's storage lives (see lib/ttl.ts), done from the admin screen with the person's own wallet. This is the "extend footprint TTL" operation of the
// chain, not a contract call: it changes no money, no setting and no code, it only keeps the entries from being archived. The wallet pays the fee and signs.
// Pure code: it builds the transaction UNSIGNED and looks inside a signed one before it is sent. No network and no private key (only the source's public key is used to check
// the signature that is already on the transaction).
import { Account, Address, Contract, Keypair, Operation, SorobanDataBuilder, Transaction, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { LEDGERS_PER_DAY, MAX_DAYS } from '@/lib/ttl';

export const PASSPHRASE = 'Pi Testnet';
export const INCLUSION_FEE = '1000000'; // the network refuses the default fee; it charges only what it needs
export const VALID_SECONDS = 600;
export const MAX_XDR_CHARS = 20000;
export const MAX_RESOURCE_FEE = BigInt(1_000_000_000); // 100 units: a request asking for more is refused whoever signed it
export const STROOPS = 10_000_000;
export const REASONS = ['too_long', 'not_xdr', 'fee_bump', 'muxed_source', 'not_one_op', 'not_extend', 'too_far', 'no_data', 'writes', 'bad_key', 'unknown_contract', 'fee_too_high', 'no_timebounds', 'expired', 'no_signature', 'bad_signature'] as const;
export type Reason = (typeof REASONS)[number];

/** The entries to keep alive: the contract itself (its settings) and, when known, its code. */
export function footprintOf(contractId: string, wasmHash: string | null): xdr.LedgerKey[] {
  const keys: xdr.LedgerKey[] = [new Contract(contractId).getFootprint()];
  if (wasmHash && /^[0-9a-f]{64}$/.test(wasmHash)) keys.push(xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(wasmHash, 'hex') })));
  return keys;
}

/** The request before the network has priced it. `sequence` is the account's CURRENT sequence number (the builder adds one itself). */
export function unpricedExtend(payer: string, sequence: string, contractId: string, wasmHash: string | null, days: number, nowSec: number): Transaction {
  if (!/^[0-9]{1,19}$/.test(sequence) || !Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw new Error('bad input');
  return new TransactionBuilder(new Account(payer, sequence), { fee: INCLUSION_FEE, networkPassphrase: PASSPHRASE })
    .setSorobanData(new SorobanDataBuilder().setReadOnly(footprintOf(contractId, wasmHash)).build())
    .addOperation(Operation.extendFootprintTtl({ extendTo: days * LEDGERS_PER_DAY }))
    .setTimebounds(0, nowSec + VALID_SECONDS)
    .build();
}

export type Inspected = { hash: string; source: string; contractId: string; days: number; resourceFee: string; fee: string; expiresAt: string };
export type Inspect = { ok: true; info: Inspected } | { ok: false; reason: Reason };

/**
 * Is this signed transaction exactly one "keep this contract alive" operation for a listed contract, with nothing to write, a sane cost, signed by its own source, not expired?
 * `allowed` are the contracts the platform lists as active. Anything else is refused.
 */
export function inspectExtend(xdrText: string, allowed: readonly string[], nowSec: number): Inspect {
  const text = typeof xdrText === 'string' ? xdrText.trim() : '';
  if (text.length > MAX_XDR_CHARS) return { ok: false, reason: 'too_long' };
  let tx;
  try { tx = TransactionBuilder.fromXDR(text, PASSPHRASE); } catch { return { ok: false, reason: 'not_xdr' }; }
  if (!(tx instanceof Transaction)) return { ok: false, reason: 'fee_bump' };
  if (!tx.source.startsWith('G')) return { ok: false, reason: 'muxed_source' };
  if (tx.operations.length !== 1) return { ok: false, reason: 'not_one_op' };
  const op = tx.operations[0];
  if (op.type !== 'extendFootprintTtl') return { ok: false, reason: 'not_extend' };
  if (op.source && op.source !== tx.source) return { ok: false, reason: 'not_extend' };
  if (!(op.extendTo >= LEDGERS_PER_DAY && op.extendTo <= MAX_DAYS * LEDGERS_PER_DAY)) return { ok: false, reason: 'too_far' };
  const ext = tx.toEnvelope().v1().tx().ext();
  if (ext.switch() !== 1) return { ok: false, reason: 'no_data' };
  const data = ext.sorobanData();
  const fp = data.resources().footprint();
  if (fp.readWrite().length > 0) return { ok: false, reason: 'writes' };
  const instances: string[] = [];
  for (const k of fp.readOnly()) {
    const kind = k.switch().name;
    if (kind === 'contractCode') continue;
    if (kind !== 'contractData') return { ok: false, reason: 'bad_key' };
    const d = k.contractData();
    if (d.key().switch().name !== 'scvLedgerKeyContractInstance' || d.durability().name !== 'persistent') return { ok: false, reason: 'bad_key' };
    instances.push(Address.fromScAddress(d.contract()).toString());
  }
  if (instances.length !== 1 || !allowed.includes(instances[0])) return { ok: false, reason: 'unknown_contract' };
  const resourceFee = BigInt(data.resourceFee().toString());
  if (resourceFee > MAX_RESOURCE_FEE || resourceFee < BigInt(0)) return { ok: false, reason: 'fee_too_high' };
  const max = Number(tx.timeBounds?.maxTime ?? 0);
  if (!max) return { ok: false, reason: 'no_timebounds' };
  if (max <= nowSec || max - nowSec > 3600) return { ok: false, reason: 'expired' };
  if (!tx.signatures.length) return { ok: false, reason: 'no_signature' };
  const kp = Keypair.fromPublicKey(tx.source);
  const hash = tx.hash();
  if (!tx.signatures.some((s) => { try { return kp.verify(hash, s.signature()); } catch { return false; } })) return { ok: false, reason: 'bad_signature' };
  return { ok: true, info: { hash: hash.toString('hex'), source: tx.source, contractId: instances[0], days: Math.round(op.extendTo / LEDGERS_PER_DAY), resourceFee: resourceFee.toString(), fee: tx.fee, expiresAt: new Date(max * 1000).toISOString() } };
}
