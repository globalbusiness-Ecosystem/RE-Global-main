import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Account, Address, Contract, Keypair, Operation, StrKey, TransactionBuilder, hash, xdr } from '@stellar/stellar-sdk';
import { makeRequest, readRequest, PASSPHRASE as P0, REQUEST_SCHEMA as R0, SIGNATURE_SCHEMA as S0 } from '../scripts/arbiter-dist.mjs';
import { mergeChecked, openRequest } from '@/lib/arbiter-request';
import { PASSPHRASE, REQUEST_SCHEMA, SIGNATURE_SCHEMA, connectWallet, readRequestLite, signEnvelope, signRequestWithWallet, type FreighterLike } from '@/lib/wallet-adapter';
import { inspectSigned } from '@/lib/tx-inspect';
import { WLT } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const contract = () => StrKey.encodeContract(Buffer.from(Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))));
const entryFor = (addr: string, id: string, fn: string, nonce: string) => new xdr.SorobanAuthorizationEntry({
  credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: new Address(addr).toScAddress(), nonce: xdr.Int64.fromString(nonce), signatureExpirationLedger: 0, signature: xdr.ScVal.scvVec([]) })),
  rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({ contractAddress: new Address(id).toScAddress(), functionName: fn, args: [] })), subInvocations: [] }),
});
const setup = (n = 2) => {
  const keys = Array.from({ length: n }, () => Keypair.random()); const src = Keypair.random(); const id = contract();
  const base = new TransactionBuilder(new Account(src.publicKey(), '5'), { fee: '100', networkPassphrase: 'Pi Testnet' }).addOperation(new Contract(id).call('resolve')).setTimeout(30).build();
  const op = base.operations[0] as unknown as { func: xdr.HostFunction };
  const tx = new TransactionBuilder(new Account(src.publicKey(), '5'), { fee: '100', networkPassphrase: 'Pi Testnet' })
    .addOperation(Operation.invokeHostFunction({ func: op.func, auth: keys.map((k, i) => entryFor(k.publicKey(), id, 'resolve', String(i + 1))) })).setTimeout(30).build();
  const file = makeRequest({ tx, source: src.publicKey(), validUntilLedger: 5000 });
  return { keys, src, id, tx, file };
};

// A stand-in wallet backed by a real key.
const wallet = (kp: Keypair, o: { passphrase?: string; installed?: boolean; deny?: boolean; lie?: boolean } = {}): FreighterLike => ({
  isConnected: async () => ({ isConnected: o.installed !== false }),
  requestAccess: async () => (o.deny ? { address: '', error: 'no' } : { address: kp.publicKey() }),
  getNetworkDetails: async () => ({ networkPassphrase: o.passphrase ?? 'Pi Testnet' }),
  signTransaction: async (x, opts) => {
    if (o.deny) return { signedTxXdr: '', signerAddress: '', error: 'no' };
    const tx = TransactionBuilder.fromXDR(x, opts?.networkPassphrase ?? ''); tx.sign(kp);
    return { signedTxXdr: tx.toXDR(), signerAddress: o.lie ? Keypair.random().publicKey() : kp.publicKey() };
  },
  signAuthEntry: async (x) => {
    if (o.deny) return { signedAuthEntry: null, signerAddress: '', error: 'no' };
    return { signedAuthEntry: kp.sign(hash(Buffer.from(x, 'base64'))).toString('base64'), signerAddress: o.lie ? Keypair.random().publicKey() : kp.publicKey() };
  },
});

describe('constants', () => {
  it('equal the script constants', () => { expect([PASSPHRASE, REQUEST_SCHEMA, SIGNATURE_SCHEMA]).toEqual([P0, R0, S0]); });
});

describe('connecting', () => {
  const kp = Keypair.random();
  it('returns the address on Pi Testnet', async () => { expect(await connectWallet(wallet(kp))).toEqual({ ok: true, address: kp.publicKey() }); });
  it('names each failure', async () => {
    expect(await connectWallet(null)).toEqual({ ok: false, reason: 'not_installed' });
    expect(await connectWallet(wallet(kp, { installed: false }))).toEqual({ ok: false, reason: 'not_installed' });
    expect(await connectWallet(wallet(kp, { deny: true }))).toEqual({ ok: false, reason: 'denied' });
    expect(await connectWallet(wallet(kp, { passphrase: 'Public Global Stellar Network ; September 2015' }))).toEqual({ ok: false, reason: 'wrong_network', address: kp.publicKey() });
    expect(await connectWallet({ ...wallet(kp), isConnected: async () => { throw new Error('x'); } })).toEqual({ ok: false, reason: 'error' });
  });
});

describe('signing a whole transaction', () => {
  it('returns a transaction the relay check accepts', async () => {
    const cid = contract(); const kp = Keypair.random(); const tx = new TransactionBuilder(new Account(kp.publicKey(), '5'), { fee: '100', networkPassphrase: 'Pi Testnet' }).addOperation(new Contract(cid).call('fund')).setTimeout(30).build();
    const r = await signEnvelope(wallet(kp), tx.toXDR(), kp.publicKey());
    expect(r.ok).toBe(true);
    if (r.ok) expect(inspectSigned(r.xdr, cid, 'Pi Testnet', Math.floor(Date.now() / 1000) - 60).ok).toBe(true);
  });
  it('refuses a denial and an answer from another account', async () => {
    const kp = Keypair.random(); const tx = new TransactionBuilder(new Account(kp.publicKey(), '5'), { fee: '100', networkPassphrase: 'Pi Testnet' }).addOperation(new Contract(contract()).call('fund')).setTimeout(30).build();
    expect(await signEnvelope(wallet(kp, { deny: true }), tx.toXDR(), kp.publicKey())).toEqual({ ok: false, reason: 'denied' });
    expect(await signEnvelope(wallet(kp, { lie: true }), tx.toXDR(), kp.publicKey())).toEqual({ ok: false, reason: 'wrong_signer' });
  });
});

describe('signing an arbiter request', () => {
  it('reads a request like the script does', () => {
    const { file, id, keys } = setup();
    const lite = readRequestLite(file); const o = openRequest(file, id); if (!o.ok) throw new Error('open');
    expect(lite.id).toBe(readRequest(file).id); expect(lite.needed).toEqual(keys.map((k) => k.publicKey()));
    expect(() => readRequestLite({ ...file, id: 'x' })).toThrow(); expect(() => readRequestLite(null)).toThrow(); expect(() => readRequestLite({ ...file, needed: [] })).toThrow();
  });
  it('produces signature files the server-side merge accepts', async () => {
    const { file, id, keys } = setup();
    const lite = readRequestLite(file); const o = openRequest(file, id); if (!o.ok) throw new Error('open');
    const files = [];
    for (const k of keys) { const r = await signRequestWithWallet(wallet(k), lite, k.publicKey()); expect(r.ok).toBe(true); if (r.ok) files.push(r.file); }
    const m = mergeChecked(o.req, files);
    expect(m.ok && m.missing).toEqual([]); expect(m.ok && m.signed).toHaveLength(2);
  });
  it('refuses a stranger, a denial and a lying wallet', async () => {
    const { file, keys } = setup(); const lite = readRequestLite(file);
    expect(await signRequestWithWallet(wallet(Keypair.random()), lite, Keypair.random().publicKey())).toEqual({ ok: false, reason: 'not_a_signer' });
    expect(await signRequestWithWallet(wallet(keys[0], { deny: true }), lite, keys[0].publicKey())).toEqual({ ok: false, reason: 'denied' });
    expect(await signRequestWithWallet(wallet(keys[0], { lie: true }), lite, keys[0].publicKey())).toEqual({ ok: false, reason: 'wrong_signer' });
  });
});

describe('source rules', () => {
  const clientFiles = ['lib/wallet-adapter.ts', 'lib/wallet-store.ts', 'lib/arbiter-input.ts', 'components/admin/wallet-bar.tsx', 'components/admin/wallet-sign-button.tsx', 'components/admin/arbiter-sign-card.tsx'];
  it('holds no key and keeps node-only code out of the browser', () => {
    for (const f of ['lib/wallet-adapter.ts', 'lib/wallet-store.ts', 'components/admin/wallet-bar.tsx', 'components/admin/wallet-sign-button.tsx']) expect(read(f), f).not.toMatch(/secret|Keypair|\.sign\(/i);
    for (const f of clientFiles) expect(read(f).split('\n').filter((l) => !l.trim().startsWith('//')).join('\n'), f).not.toMatch(/node:crypto|arbiter-dist|from '[^']*arbiter-request(-server)?'/);
  });
  it('has every wallet word in both languages', () => {
    const keys = ['title', 'intro', 'connect', 'connecting', 'connected', 'disconnect', 'network', 'sign', 'signing', 'connectFirst', 'notThisWallet', 'signedToSend', 'signedAdded',
      'r_not_installed', 'r_denied', 'r_wrong_network', 'r_error', 'e_denied', 'e_wrong_network', 'e_wrong_signer', 'e_not_a_signer', 'e_error'];
    for (const k of keys) { const v = (WLT as Record<string, { en: string; ar: string }>)[k]; expect(v?.en, k).toBeTruthy(); expect(v?.ar, k).toBeTruthy(); }
  });
});
