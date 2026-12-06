import { describe, it, expect } from 'vitest';
import { Account, Address, Contract, Keypair, Operation, StrKey, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { describeRequest, makeRequest, mergeSignatures, readRequest, rebuildTx, signRequest } from '../scripts/arbiter-dist.mjs';

const contract = () => StrKey.encodeContract(Buffer.from(Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))));
const entryFor = (addr: string, id: string, nonce = '7') => new xdr.SorobanAuthorizationEntry({
  credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: new Address(addr).toScAddress(), nonce: xdr.Int64.fromString(nonce), signatureExpirationLedger: 0, signature: xdr.ScVal.scvVec([]) })),
  rootInvocation: new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({ contractAddress: new Address(id).toScAddress(), functionName: 'queue_token', args: [new Address(addr).toScVal()] })),
    subInvocations: [],
  }),
});
const setup = (n = 3) => {
  const keys = Array.from({ length: n }, () => Keypair.random()); const src = Keypair.random(); const id = contract();
  const base = new TransactionBuilder(new Account(src.publicKey(), '5'), { fee: '100', networkPassphrase: 'Pi Testnet' }).addOperation(new Contract(id).call('queue_token', new Address(keys[0].publicKey()).toScVal())).setTimeout(30).build();
  const op = base.operations[0] as unknown as { func: xdr.HostFunction };
  const tx = new TransactionBuilder(new Account(src.publicKey(), '5'), { fee: '100', networkPassphrase: 'Pi Testnet' })
    .addOperation(Operation.invokeHostFunction({ func: op.func, auth: keys.map((k, i) => entryFor(k.publicKey(), id, String(i + 1))) })).setTimeout(30).build();
  return { keys, src, id, req: readRequest(makeRequest({ tx, source: src.publicKey(), validUntilLedger: 5000 })) };
};

describe('distributed signing (pure parts)', () => {
  it('makes a request that has no secret, lists who must sign, and shows the call read from the transaction', () => {
    const { keys, src, id, req } = setup();
    expect(req.needed).toEqual(keys.map((k) => k.publicKey()));
    expect(JSON.stringify(req)).not.toMatch(/\bS[A-Z2-7]{55}\b/);
    const d = describeRequest(req);
    expect(d.contractId).toBe(id); expect(d.fn).toBe('queue_token'); expect(d.source).toBe(src.publicKey());
  });
  it('refuses a request that was changed, or that is not a request', () => {
    const { req } = setup();
    const { tx, ...file } = req; void tx;
    expect(() => readRequest({ ...file, validUntilLedger: 1 })).not.toThrow(); // expiry is not part of the id, it is checked when merging
    expect(() => readRequest({ ...file, txXdr: file.txXdr.slice(0, 40) + (file.txXdr[40] === 'B' ? 'C' : 'B') + file.txXdr.slice(41) })).toThrow(/changed/);
    expect(() => readRequest({ ...file, network: 'mainnet' })).toThrow(/Pi Testnet/);
    expect(() => readRequest({ ...file, needed: [] })).toThrow();
    expect(() => readRequest({ schema: 'x' })).toThrow(/not a request/);
  });
  it('each key signs only its own entry, and a stranger cannot sign', async () => {
    const { keys, req } = setup();
    const sig = await signRequest(req, keys[1]);
    expect(sig.signer).toBe(keys[1].publicKey()); expect(sig.entries).toHaveLength(1); expect(sig.requestId).toBe(req.id);
    await expect(signRequest(req, Keypair.random())).rejects.toThrow(/not one of the signers/);
  });
  it('merges the signatures in place, tells who is missing, and the rebuilt call is fresh and carries them', async () => {
    const { keys, src, req } = setup();
    const sigs = [await signRequest(req, keys[2]), await signRequest(req, keys[0])];
    const m = mergeSignatures(req, sigs);
    expect(m.missing).toEqual([keys[1].publicKey()]);
    expect(m.auth).toHaveLength(3);
    expect(m.auth[0].credentials().address().signature().switch().name).toBe('scvVec');
    expect(m.auth[0].credentials().address().signatureExpirationLedger()).toBe(5000);
    expect(m.auth[1].credentials().address().signatureExpirationLedger()).toBe(0); // the missing one stays as it was
    const tx = rebuildTx(req, m.auth, new Account(src.publicKey(), '99'), '200000');
    expect(tx.sequence).toBe('100');
    expect((tx.operations[0] as unknown as { auth: unknown[] }).auth).toHaveLength(3);
  });
  it('refuses files that do not belong: another request, a repeat, a stranger, a swapped or altered entry', async () => {
    const { keys, req } = setup(); const other = setup();
    const good = await signRequest(req, keys[0]);
    expect(() => mergeSignatures(req, [await0(other.req, other.keys[0])])).toThrow();
    expect(() => mergeSignatures(req, [{ ...good, requestId: 'x' }])).toThrow(/different request/);
    expect(() => mergeSignatures(req, [good, good])).toThrow(/two files/);
    expect(() => mergeSignatures(req, [{ ...good, signer: Keypair.random().publicKey() }])).toThrow(/not a signer/);
    const theirs = await signRequest(req, keys[1]);
    expect(() => mergeSignatures(req, [{ ...good, entries: theirs.entries }])).toThrow(/not his/);
    expect(() => mergeSignatures(req, [{ ...good, schema: 'x' }])).toThrow(/not a signature/);
    expect(() => mergeSignatures(req, [{ ...good, entries: [] }])).toThrow(/no entries/);
    const raw = xdr.SorobanAuthorizationEntry.fromXDR(good.entries[0], 'base64');
    raw.credentials().address().nonce(xdr.Int64.fromString('99'));
    expect(() => mergeSignatures(req, [{ ...good, entries: [raw.toXDR('base64')] }])).toThrow(/different call/);
  });
});
const await0 = (_r: unknown, _k: Keypair) => ({ schema: 're-arbiter-signature/1', requestId: 'other', signer: _k.publicKey(), entries: ['AAAA'] });

describe('the script', () => {
  it('holds no key and is testnet only', async () => {
    const { readFileSync } = await import('node:fs');
    for (const f of ['scripts/arbiter-sign.mjs', 'scripts/arbiter-dist.mjs']) expect(readFileSync(f, 'utf8')).not.toMatch(/mainnet|\bS[A-Z2-7]{55}\b/i);
    expect(readFileSync('scripts/arbiter-dist.mjs', 'utf8')).toContain("'Pi Testnet'");
  });
});
