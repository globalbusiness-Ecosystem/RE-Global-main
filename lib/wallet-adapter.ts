// Signing from the person's own wallet in the browser (the Freighter extension). The site never sees a key: it hands the wallet a transaction or an authorisation
// to sign, and gets the signature back. The wallet is passed in, so every rule here is tested with a stand-in wallet and no extension.
// Pi Testnet must be added to the wallet as a custom network (passphrase "Pi Testnet"); a wallet on another network is refused before anything is signed.
import { Address, StrKey, Transaction, TransactionBuilder, authorizeEntry, hash, type xdr } from '@stellar/stellar-sdk';

// The same constants as scripts/arbiter-dist.mjs (that file uses node:crypto, so the browser cannot import it); tests/wallet-adapter.test.ts checks they are equal.
export const PASSPHRASE = 'Pi Testnet';
export const REQUEST_SCHEMA = 're-arbiter-request/1';
export const SIGNATURE_SCHEMA = 're-arbiter-signature/1';

type Err = { error?: { message?: string; code?: number } | string };
export type FreighterLike = {
  isConnected(): Promise<{ isConnected: boolean } & Err>;
  requestAccess(): Promise<{ address: string } & Err>;
  getNetworkDetails(): Promise<{ networkPassphrase: string } & Err>;
  signTransaction(xdr: string, opts?: { networkPassphrase?: string; address?: string }): Promise<{ signedTxXdr: string; signerAddress: string } & Err>;
  signAuthEntry(xdr: string, opts?: { networkPassphrase?: string; address?: string }): Promise<{ signedAuthEntry: string | Uint8Array | null; signerAddress: string } & Err>;
};

export type ConnectResult = { ok: true; address: string } | { ok: false; reason: 'not_installed' | 'denied' | 'wrong_network' | 'error'; address?: string };
export type SignResult = { ok: true; xdr: string } | { ok: false; reason: 'denied' | 'wrong_network' | 'wrong_signer' | 'error' };
export type AuthResult = { ok: true; file: { schema: string; requestId: string; signer: string; entries: string[] } } | { ok: false; reason: 'not_a_signer' | 'denied' | 'wrong_signer' | 'error' };

const failed = (r: Err): boolean => !!r.error;

/** Asks the wallet for the account (the wallet shows its own approval) and checks it is on Pi Testnet. */
export async function connectWallet(api: FreighterLike | null): Promise<ConnectResult> {
  try {
    if (!api) return { ok: false, reason: 'not_installed' };
    const c = await api.isConnected();
    if (failed(c) || !c.isConnected) return { ok: false, reason: 'not_installed' };
    const a = await api.requestAccess();
    if (failed(a) || !a.address) return { ok: false, reason: 'denied' };
    const n = await api.getNetworkDetails();
    if (failed(n)) return { ok: false, reason: 'error', address: a.address };
    if (n.networkPassphrase !== PASSPHRASE) return { ok: false, reason: 'wrong_network', address: a.address };
    return { ok: true, address: a.address };
  } catch { return { ok: false, reason: 'error' }; }
}

/** The wallet signs a whole transaction as the paying account. The answer must come from the account that was asked. */
export async function signEnvelope(api: FreighterLike, xdrText: string, address: string): Promise<SignResult> {
  try {
    const r = await api.signTransaction(xdrText, { networkPassphrase: PASSPHRASE, address });
    if (failed(r) || !r.signedTxXdr) return { ok: false, reason: 'denied' };
    if (r.signerAddress && r.signerAddress !== address) return { ok: false, reason: 'wrong_signer' };
    return { ok: true, xdr: r.signedTxXdr };
  } catch { return { ok: false, reason: 'error' }; }
}

/** The wallet signs this account's own authorisation entries of an arbiter request, and the result is a signature file like the one the arbiter script writes. */
const authOf = (tx: Transaction): xdr.SorobanAuthorizationEntry[] => (tx.operations[0] as unknown as { auth?: xdr.SorobanAuthorizationEntry[] }).auth ?? [];
export type LiteRequest = { id: string; needed: string[]; validUntilLedger: number; tx: Transaction };

/** Reads a request file in the browser with the same checks as the script (schema, network, id = hash of the transaction, list of signers = the entries). The server checks again. */
export function readRequestLite(obj: unknown): LiteRequest {
  const o = obj as { schema?: unknown; network?: unknown; passphrase?: unknown; txXdr?: unknown; id?: unknown; source?: unknown; validUntilLedger?: unknown; needed?: unknown } | null;
  if (!o || typeof o !== 'object' || o.schema !== REQUEST_SCHEMA) throw new Error('not a request file');
  if (o.network !== 'pi-testnet' || o.passphrase !== PASSPHRASE) throw new Error('not for Pi Testnet');
  if (typeof o.txXdr !== 'string' || o.id !== hash(Buffer.from(o.txXdr)).toString('hex')) throw new Error('the request was changed');
  if (typeof o.source !== 'string' || !StrKey.isValidEd25519PublicKey(o.source)) throw new Error('bad source');
  if (!Number.isInteger(o.validUntilLedger)) throw new Error('bad expiry ledger');
  const tx = TransactionBuilder.fromXDR(o.txXdr, PASSPHRASE);
  if (!(tx instanceof Transaction) || tx.operations.length !== 1 || tx.operations[0].type !== 'invokeHostFunction') throw new Error('not one contract call');
  const needed = authOf(tx).flatMap((e) => (e.credentials().switch().name === 'sorobanCredentialsAddress' ? [Address.fromScAddress(e.credentials().address().address()).toString()] : []));
  if (JSON.stringify(needed) !== JSON.stringify(o.needed)) throw new Error('the signers do not match');
  return { id: o.id as string, needed, validUntilLedger: o.validUntilLedger as number, tx };
}

export async function signRequestWithWallet(api: FreighterLike, req: LiteRequest, address: string): Promise<AuthResult> {
  try {
    if (!req.needed.includes(address)) return { ok: false, reason: 'not_a_signer' };
    const entries: string[] = [];
    for (const e of authOf(req.tx)) {
      const c = e.credentials();
      if (c.switch().name !== 'sorobanCredentialsAddress') continue;
      if (Address.fromScAddress(c.address().address()).toString() !== address) continue; // the other arbiters' entries are theirs to sign
      const signed = await authorizeEntry(e, async (preimage) => {
        const r = await api.signAuthEntry(preimage.toXDR('base64'), { networkPassphrase: PASSPHRASE, address });
        if (failed(r) || !r.signedAuthEntry) throw new Error('denied');
        if (r.signerAddress && r.signerAddress !== address) throw new Error('wrong_signer');
        return Buffer.from(typeof r.signedAuthEntry === 'string' ? Buffer.from(r.signedAuthEntry, 'base64') : r.signedAuthEntry);
      }, req.validUntilLedger, PASSPHRASE);
      entries.push(signed.toXDR('base64'));
    }
    if (!entries.length) return { ok: false, reason: 'not_a_signer' };
    return { ok: true, file: { schema: SIGNATURE_SCHEMA, requestId: req.id, signer: address, entries } };
  } catch (e) {
    const m = e instanceof Error ? e.message : '';
    return { ok: false, reason: m === 'wrong_signer' ? 'wrong_signer' : m === 'denied' ? 'denied' : 'error' };
  }
}
