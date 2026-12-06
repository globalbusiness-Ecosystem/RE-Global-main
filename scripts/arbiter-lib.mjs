// Pure helpers of scripts/arbiter-invoke.mjs, kept apart so tests/arbiter-invoke.test.ts can check them without a network.
// Nothing here prints or returns a secret: errors name the environment variable, never its value.
import { Address, Keypair, Operation, StrKey, TransactionBuilder, authorizeEntry, nativeToScVal, xdr } from '@stellar/stellar-sdk';

export const NETWORK = { id: 'pi-testnet', rpc: 'https://rpc.testnet.minepi.com', passphrase: 'Pi Testnet' };
export const ARG_TYPES = ['address', 'i128', 'u32', 'u64', 'bool', 'symbol', 'payee'];

/** One argument as [type, value]; "vec:address" is a list. The value "@signers" stands for the public addresses of the signing keys. */
export function toScVal(type, value) {
  if (typeof type === 'string' && type.startsWith('vec:')) {
    const inner = type.slice(4);
    if (!Array.isArray(value)) throw new Error('a vec argument needs a list');
    return xdr.ScVal.scvVec(value.map((v) => toScVal(inner, v)));
  }
  if (!ARG_TYPES.includes(type)) throw new Error(`unknown argument type: ${String(type).slice(0, 20)}`);
  if (type === 'payee') {
    // the deal contract's Payee struct: a map with the keys in alphabetical order
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('a payee is {addr, bps}');
    return xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('addr'), val: toScVal('address', value.addr) }),
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('bps'), val: toScVal('u32', value.bps) }),
    ]);
  }
  if (type === 'address') {
    if (typeof value !== 'string' || !(StrKey.isValidEd25519PublicKey(value) || StrKey.isValidContract(value))) throw new Error('bad address');
    return new Address(value).toScVal();
  }
  if (type === 'i128' || type === 'u64') {
    if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,38})$/.test(value)) throw new Error(`${type} must be a whole number written as text`);
    return nativeToScVal(BigInt(value), { type });
  }
  if (type === 'u32') {
    if (!Number.isInteger(value) || value < 0 || value > 4294967295) throw new Error('bad u32');
    return nativeToScVal(value, { type: 'u32' });
  }
  if (type === 'bool') {
    if (typeof value !== 'boolean') throw new Error('bad bool');
    return nativeToScVal(value, { type: 'bool' });
  }
  if (typeof value !== 'string' || !/^[A-Za-z0-9_]{1,32}$/.test(value)) throw new Error('bad symbol');
  return nativeToScVal(value, { type: 'symbol' });
}

export function buildArgs(spec, signerAddresses) {
  if (!Array.isArray(spec)) throw new Error('the arguments must be a list of [type, value]');
  return spec.map((a) => {
    if (!Array.isArray(a) || a.length !== 2) throw new Error('every argument is [type, value]');
    const [type, value] = a;
    return toScVal(type, value === '@signers' ? signerAddresses : value);
  });
}

/** Reads secret keys from environment variables by NAME. The names are public, the values never leave this function. */
export function loadKeypairs(names, env) {
  if (!Array.isArray(names) || names.length === 0) throw new Error('give at least one key variable name');
  const seen = new Set();
  return names.map((name) => {
    if (!/^[A-Z][A-Z0-9_]{0,40}$/.test(name)) throw new Error('a variable name is letters, digits and _ only');
    const v = env[name];
    if (typeof v !== 'string' || !StrKey.isValidEd25519SecretSeed(v.trim())) throw new Error(`${name} is missing or is not a secret key`);
    const kp = Keypair.fromSecret(v.trim());
    if (seen.has(kp.publicKey())) throw new Error(`${name} repeats another key`);
    seen.add(kp.publicKey());
    return kp;
  });
}

/** Signs every authorization entry that names an address. Fails if an entry needs an address we have no key for. */
export async function signAuthEntries(entries, keypairs, validUntilLedger, passphrase) {
  const by = new Map(keypairs.map((k) => [k.publicKey(), k]));
  const out = [];
  for (const e of entries) {
    if (e.credentials().switch().name !== 'sorobanCredentialsAddress') { out.push(e); continue; }
    const who = Address.fromScAddress(e.credentials().address().address()).toString();
    const kp = by.get(who);
    if (!kp) throw new Error(`no key for ${who}`);
    out.push(await authorizeEntry(e, kp, validUntilLedger, passphrase));
  }
  return out;
}

/** The same transaction with the signed authorization entries in place of the simulated ones. The operation is built again from its parts. */
export function withAuth(tx, auth) {
  const op = tx.operations[0];
  return TransactionBuilder.cloneFrom(tx).clearOperations().addOperation(Operation.invokeHostFunction({ func: op.func, auth })).build();
}
