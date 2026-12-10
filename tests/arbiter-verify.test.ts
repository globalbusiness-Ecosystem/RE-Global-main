import { describe, it, expect } from 'vitest';
import { Account, Address, Contract, Keypair, Operation, StrKey, TransactionBuilder, authorizeEntry, xdr } from '@stellar/stellar-sdk';
import { makeRequest, mergeSignatures, readRequest, signRequest, verifyEntry } from '../scripts/arbiter-dist.mjs';

const contract = () => StrKey.encodeContract(Buffer.from(Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))));
const entryFor = (addr: string, id: string, nonce = '7') => new xdr.SorobanAuthorizationEntry({
  credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: new Address(addr).toScAddress(), nonce: xdr.Int64.fromString(nonce), signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid() })),
  rootInvocation: new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({ contractAddress: new Address(id).toScAddress(), functionName: 'resolve', args: [] })),
    subInvocations: [],
  }),
});
const PASS = 'Pi Testnet';
const signed = async (k: Keypair, id: string, nonce = '7', until = 5000, pass = PASS) => authorizeEntry(entryFor(k.publicKey(), id, nonce), k, until, pass);

describe('a signature is checked, not just present', () => {
  it('accepts the signature of the address it names, over that exact call', async () => {
    const k = Keypair.random();
    expect(verifyEntry(await signed(k, contract()))).toEqual({ ok: true });
  });
  it('refuses an entry that was never signed', () => {
    expect(verifyEntry(entryFor(Keypair.random().publicKey(), contract()))).toMatchObject({ ok: false, reason: 'not signed' });
  });
  it('refuses a signature made by another key', async () => {
    const id = contract(); const a = Keypair.random(); const b = Keypair.random();
    const e = await signed(b, id);
    // the same signature, but the entry now names address a
    e.credentials().address().address(new Address(a.publicKey()).toScAddress());
    expect(verifyEntry(e).ok).toBe(false);
  });
  it('refuses a signature for another call, another nonce, another expiry or another network', async () => {
    const k = Keypair.random(); const id = contract();
    const base = await signed(k, id);
    const other = await signed(k, contract());
    const swapped = xdr.SorobanAuthorizationEntry.fromXDR(base.toXDR('base64'), 'base64'); swapped.rootInvocation(other.rootInvocation());
    expect(verifyEntry(swapped).ok).toBe(false);
    const nonce = xdr.SorobanAuthorizationEntry.fromXDR(base.toXDR('base64'), 'base64'); nonce.credentials().address().nonce(xdr.Int64.fromString('99'));
    expect(verifyEntry(nonce).ok).toBe(false);
    const expiry = xdr.SorobanAuthorizationEntry.fromXDR(base.toXDR('base64'), 'base64'); expiry.credentials().address().signatureExpirationLedger(9999);
    expect(verifyEntry(expiry).ok).toBe(false);
    expect(verifyEntry(base, 'Public Global Stellar Network ; September 2015').ok).toBe(false);
  });
  it('refuses a damaged signature', async () => {
    const k = Keypair.random();
    const e = await signed(k, contract());
    const m = e.credentials().address().signature().vec()![0].map()!;
    const sig = m.find((x) => x.key().sym().toString() === 'signature')!;
    const bytes = Buffer.from(sig.val().bytes()); bytes[0] ^= 1;
    sig.val(xdr.ScVal.scvBytes(bytes));
    expect(verifyEntry(e)).toMatchObject({ ok: false });
  });
});

describe('merging refuses a bad signature before anything is sent', () => {
  const setup = () => {
    const keys = [Keypair.random(), Keypair.random(), Keypair.random()]; const src = Keypair.random(); const id = contract();
    const base = new TransactionBuilder(new Account(src.publicKey(), '5'), { fee: '100', networkPassphrase: PASS }).addOperation(new Contract(id).call('resolve')).setTimeout(30).build();
    const op = base.operations[0] as unknown as { func: xdr.HostFunction };
    const tx = new TransactionBuilder(new Account(src.publicKey(), '5'), { fee: '100', networkPassphrase: PASS })
      .addOperation(Operation.invokeHostFunction({ func: op.func, auth: keys.map((k, i) => entryFor(k.publicKey(), id, String(i + 1))) })).setTimeout(30).build();
    return { keys, req: readRequest(makeRequest({ tx, source: src.publicKey(), validUntilLedger: 5000 })) };
  };
  it('all three real signatures merge; the third one damaged does not', async () => {
    const { keys, req } = setup();
    const sigs = await Promise.all(keys.map((k) => signRequest(req, k)));
    const ok = mergeSignatures(req, sigs);
    expect(ok.signed).toHaveLength(3); expect(ok.missing).toEqual([]);
    const bad = JSON.parse(JSON.stringify(sigs[2]));
    const e = xdr.SorobanAuthorizationEntry.fromXDR(bad.entries[0], 'base64');
    const sg = e.credentials().address().signature().vec()![0].map()!.find((x) => x.key().sym().toString() === 'signature')!;
    const b = Buffer.from(sg.val().bytes()); b[5] ^= 255; sg.val(xdr.ScVal.scvBytes(b));
    bad.entries[0] = e.toXDR('base64');
    expect(() => mergeSignatures(req, [sigs[0], sigs[1], bad])).toThrow(/is not valid/);
  });
});
