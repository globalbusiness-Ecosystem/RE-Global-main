// Pure helpers of scripts/arbiter-sign.mjs (distributed signing), kept apart so tests/arbiter-sign.test.ts can check them without a network.
// A REQUEST file holds the prepared call and the authorization entries that still need a signature. It holds no secret.
// A SIGNATURE file holds only the entries one arbiter signed with his own key. Files can travel by any channel: they cannot move money alone.
import { createHash } from 'node:crypto';
import { Address, Keypair, Operation, StrKey, TransactionBuilder, hash, scValToNative, xdr } from '@stellar/stellar-sdk';
import { authorizeEntry } from '@stellar/stellar-sdk';

export const PASSPHRASE = 'Pi Testnet';
export const REQUEST_SCHEMA = 're-arbiter-request/1';
export const SIGNATURE_SCHEMA = 're-arbiter-signature/1';

const idOf = (txXdr) => createHash('sha256').update(txXdr).digest('hex');
const isAddrEntry = (e) => e.credentials().switch().name === 'sorobanCredentialsAddress';
const addrOf = (e) => Address.fromScAddress(e.credentials().address().address()).toString();
const entryFromB64 = (s) => xdr.SorobanAuthorizationEntry.fromXDR(String(s), 'base64');
const entryToB64 = (e) => e.toXDR('base64');

/** Builds the request from a prepared (simulated) transaction. */
export function makeRequest({ tx, source, validUntilLedger }) {
  if (!StrKey.isValidEd25519PublicKey(source)) throw new Error('the source must be a public address (G...)');
  if (!Number.isInteger(validUntilLedger) || validUntilLedger < 1) throw new Error('bad expiry ledger');
  const op = tx.operations[0];
  if (!op || op.type !== 'invokeHostFunction') throw new Error('the transaction is not a contract call');
  const needed = (op.auth ?? []).filter(isAddrEntry).map(addrOf);
  if (new Set(needed).size !== needed.length) throw new Error('an address appears twice among the entries');
  const txXdr = tx.toEnvelope().toXDR('base64');
  return { schema: REQUEST_SCHEMA, network: 'pi-testnet', passphrase: PASSPHRASE, id: idOf(txXdr), source, validUntilLedger, needed, txXdr };
}

/** Checks a request read from a file and returns it with its transaction decoded. Anything that does not add up is refused. */
export function readRequest(obj) {
  if (!obj || typeof obj !== 'object' || obj.schema !== REQUEST_SCHEMA) throw new Error('this is not a request file');
  if (obj.network !== 'pi-testnet' || obj.passphrase !== PASSPHRASE) throw new Error('the request is not for Pi Testnet');
  if (typeof obj.txXdr !== 'string' || obj.id !== idOf(obj.txXdr)) throw new Error('the request was changed: its id does not match');
  if (!StrKey.isValidEd25519PublicKey(obj.source)) throw new Error('bad source');
  if (!Number.isInteger(obj.validUntilLedger)) throw new Error('bad expiry ledger');
  let tx;
  try { tx = TransactionBuilder.fromXDR(obj.txXdr, PASSPHRASE); } catch { throw new Error('the request holds no readable transaction'); }
  const op = tx.operations[0];
  if (tx.operations.length !== 1 || op.type !== 'invokeHostFunction') throw new Error('the transaction is not one contract call');
  const needed = (op.auth ?? []).filter(isAddrEntry).map(addrOf);
  if (JSON.stringify(needed) !== JSON.stringify(obj.needed)) throw new Error('the list of signers does not match the transaction');
  return { ...obj, tx };
}

/** What the arbiter is about to approve, read from the transaction itself (not from any label in the file). */
export function describeRequest(req) {
  const op = req.tx.operations[0];
  const inv = op.func.invokeContract();
  const text = (v) => JSON.stringify(scValToNative(v), (_k, x) => (typeof x === 'bigint' ? x.toString() : x));
  return {
    contractId: Address.fromScAddress(inv.contractAddress()).toString(),
    fn: inv.functionName().toString(),
    args: inv.args().map(text),
    source: req.source,
    needed: req.needed,
    validUntilLedger: req.validUntilLedger,
    id: req.id,
  };
}

/**
 * Checks, with no network, that the signature inside an authorization entry is a real signature of THAT address over THAT call.
 * The network hashes (passphrase, nonce, expiry, call) the same way, so a signature made for another call, another nonce, another expiry,
 * another network or by another key does not pass. Returns { ok: true } or { ok: false, reason }.
 */
export function verifyEntry(entry, passphrase = PASSPHRASE) {
  if (!isAddrEntry(entry)) return { ok: false, reason: 'not an address entry' };
  const who = addrOf(entry);
  if (!StrKey.isValidEd25519PublicKey(who)) return { ok: false, reason: 'the signer is not an account address' };
  const c = entry.credentials().address();
  const sig = c.signature();
  if (sig.switch().name !== 'scvVec' || !sig.vec() || sig.vec().length !== 1) return { ok: false, reason: 'not signed' };
  const m = sig.vec()[0];
  if (m.switch().name !== 'scvMap' || !m.map()) return { ok: false, reason: 'not a signature' };
  const field = (name) => m.map().find((e) => e.key().switch().name === 'scvSymbol' && e.key().sym().toString() === name)?.val();
  const pk = field('public_key'); const sg = field('signature');
  if (!pk || !sg || pk.switch().name !== 'scvBytes' || sg.switch().name !== 'scvBytes') return { ok: false, reason: 'not a signature' };
  const kp = Keypair.fromPublicKey(who);
  if (!Buffer.from(pk.bytes()).equals(kp.rawPublicKey())) return { ok: false, reason: 'the key inside the signature is not the signer' };
  const pre = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(new xdr.HashIdPreimageSorobanAuthorization({
    networkId: hash(Buffer.from(passphrase)), nonce: c.nonce(), signatureExpirationLedger: c.signatureExpirationLedger(), invocation: entry.rootInvocation(),
  }));
  let good = false;
  try { good = kp.verify(hash(pre.toXDR()), Buffer.from(sg.bytes())); } catch { good = false; }
  return good ? { ok: true } : { ok: false, reason: 'the signature does not match the call' };
}

/** Signs only the entry of this key. Refuses if the key is not one of the required signers. */
export async function signRequest(req, keypair) {
  const me = keypair.publicKey();
  if (!req.needed.includes(me)) throw new Error(`${me} is not one of the signers this request needs`);
  const entries = [];
  for (const e of req.tx.operations[0].auth ?? []) {
    if (!isAddrEntry(e) || addrOf(e) !== me) continue;
    entries.push(entryToB64(await authorizeEntry(e, keypair, req.validUntilLedger, PASSPHRASE)));
  }
  return { schema: SIGNATURE_SCHEMA, requestId: req.id, signer: me, entries };
}

/** Puts the signed entries in the place of the unsigned ones. Returns the auth list and which signers are still missing. */
export function mergeSignatures(req, sigs) {
  const original = req.tx.operations[0].auth ?? [];
  const bySigner = new Map();
  for (const s of sigs) {
    if (!s || s.schema !== SIGNATURE_SCHEMA) throw new Error('this is not a signature file');
    if (s.requestId !== req.id) throw new Error('a signature belongs to a different request');
    if (!req.needed.includes(s.signer)) throw new Error(`${String(s.signer).slice(0, 12)}… is not a signer of this request`);
    if (bySigner.has(s.signer)) throw new Error(`two files for ${s.signer.slice(0, 12)}…`);
    if (!Array.isArray(s.entries) || s.entries.length === 0) throw new Error('a signature file has no entries');
    bySigner.set(s.signer, s.entries.map(entryFromB64));
  }
  const used = new Map();
  const auth = original.map((e) => {
    if (!isAddrEntry(e)) return e;
    const who = addrOf(e);
    const list = bySigner.get(who);
    if (!list) return e;
    const i = used.get(who) ?? 0; used.set(who, i + 1);
    const got = list[i];
    if (!got || !isAddrEntry(got) || addrOf(got) !== who) throw new Error(`the entry signed by ${who.slice(0, 12)}… is not his`);
    const a = got.credentials().address(); const b = e.credentials().address();
    if (String(a.nonce()) !== String(b.nonce()) || got.rootInvocation().toXDR('base64') !== e.rootInvocation().toXDR('base64')) throw new Error(`the entry signed by ${who.slice(0, 12)}… is for a different call`);
    if (a.signatureExpirationLedger() !== req.validUntilLedger) throw new Error(`the entry of ${who.slice(0, 12)}… has another expiry`);
    if (a.signature().switch().name !== 'scvVec') throw new Error(`the entry of ${who.slice(0, 12)}… is not signed`);
    const v = verifyEntry(got, req.passphrase);
    if (!v.ok) throw new Error(`the signature of ${who.slice(0, 12)}… is not valid: ${v.reason}`);
    return got;
  });
  for (const [who, list] of bySigner) if ((used.get(who) ?? 0) !== list.length) throw new Error(`${who.slice(0, 12)}… sent a different number of entries`);
  const missing = req.needed.filter((a) => !bySigner.has(a));
  return { auth, missing, signed: [...bySigner.keys()] };
}

/** The final call: a FRESH transaction (new sequence number and time window) carrying the call and the signed entries. */
export function rebuildTx(req, auth, account, fee) {
  const op = req.tx.operations[0];
  return new TransactionBuilder(account, { fee, networkPassphrase: PASSPHRASE })
    .addOperation(Operation.invokeHostFunction({ func: op.func, auth }))
    .setTimeout(300)
    .build();
}
