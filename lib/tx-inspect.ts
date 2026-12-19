// Looks inside a SIGNED transaction before it is sent: is it one call to a function of the chosen deal contract that the platform knows, is it signed by its source
// account (the signature is checked, not just counted), has it not expired, and which authorisations are still unsigned. Pure: no network, no private key
// (only the public key of the source is used, to check the signature).
import { Address, Keypair, Transaction, TransactionBuilder, scValToNative, xdr } from '@stellar/stellar-sdk';
import { STEPS } from '@/lib/tx-steps';

export const MAX_XDR_CHARS = 20000;
export const MAX_VALID_SECONDS = 3600;
export const REASONS = ['too_long', 'not_xdr', 'fee_bump', 'muxed_source', 'not_one_op', 'not_invoke', 'wrong_contract', 'fn_not_allowed', 'no_timebounds', 'expired', 'no_signature', 'bad_signature'] as const;
export type Reason = (typeof REASONS)[number];

export type Inspected = {
  hash: string; source: string; fn: string; args: string[]; fee: string; expiresAt: string; unsignedAuth: string[];
};
export type Inspect = { ok: true; info: Inspected } | { ok: false; reason: Reason };

const ALLOWED_FNS = new Set(Object.values(STEPS).map((s) => s.fn));
const show = (v: unknown): string => {
  let s: string;
  try { s = JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x instanceof Uint8Array ? '0x' + Buffer.from(x).toString('hex') : x)) ?? String(v); } catch { s = String(v); }
  return s.length > 300 ? s.slice(0, 300) + '…' : s;
};

/** `nowSec` is the clock the caller reads. */
export function inspectSigned(xdrText: string, contractId: string, passphrase: string, nowSec: number): Inspect {
  const text = typeof xdrText === 'string' ? xdrText.trim() : '';
  if (text.length > MAX_XDR_CHARS) return { ok: false, reason: 'too_long' };
  let tx;
  try { tx = TransactionBuilder.fromXDR(text, passphrase); } catch { return { ok: false, reason: 'not_xdr' }; }
  if (!(tx instanceof Transaction)) return { ok: false, reason: 'fee_bump' };
  if (!tx.source.startsWith('G')) return { ok: false, reason: 'muxed_source' };
  if (tx.operations.length !== 1) return { ok: false, reason: 'not_one_op' };
  const op = tx.operations[0];
  if (op.type !== 'invokeHostFunction') return { ok: false, reason: 'not_invoke' };
  const fnv = op.func;
  if (fnv.switch().name !== 'hostFunctionTypeInvokeContract') return { ok: false, reason: 'not_invoke' };
  const call = fnv.invokeContract();
  if (Address.fromScAddress(call.contractAddress()).toString() !== contractId) return { ok: false, reason: 'wrong_contract' };
  const fn = call.functionName().toString();
  if (!ALLOWED_FNS.has(fn)) return { ok: false, reason: 'fn_not_allowed' };
  const max = Number(tx.timeBounds?.maxTime ?? 0);
  if (!max) return { ok: false, reason: 'no_timebounds' };
  if (max <= nowSec || max - nowSec > MAX_VALID_SECONDS) return { ok: false, reason: 'expired' };
  if (!tx.signatures.length) return { ok: false, reason: 'no_signature' };
  const kp = Keypair.fromPublicKey(tx.source);
  const hash = tx.hash();
  if (!tx.signatures.some((s) => { try { return kp.verify(hash, s.signature()); } catch { return false; } })) return { ok: false, reason: 'bad_signature' };
  const unsignedAuth = (op.auth ?? []).flatMap((e) => {
    const c = e.credentials();
    return c.switch().name === 'sorobanCredentialsAddress' && c.address().signature().switch().name === 'scvVoid' ? [Address.fromScAddress(c.address().address()).toString()] : [];
  });
  return { ok: true, info: { hash: hash.toString('hex'), source: tx.source, fn, args: call.args().map((a: xdr.ScVal) => show(scValToNative(a))), fee: tx.fee, expiresAt: new Date(max * 1000).toISOString(), unsignedAuth: [...new Set(unsignedAuth)] } };
}

export const STATUSES = ['PENDING', 'NOT_FOUND', 'SUCCESS', 'FAILED', 'ERROR', 'TRY_AGAIN_LATER'] as const;
export type TxStatus = (typeof STATUSES)[number];
/** Final statuses never change again, so the poll stops there. */
export const isFinalStatus = (s: string): boolean => s === 'SUCCESS' || s === 'FAILED' || s === 'ERROR';
export const isHash = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
