import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Account, Address, Contract, Keypair, Operation, StrKey, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { makeRequest, signRequest } from '../scripts/arbiter-dist.mjs';
import { arbiterCommands, mergeChecked, openRequest, parseJsonValues, MAX_SIGNATURE_FILES } from '@/lib/arbiter-request';
import { ASG, TXB } from '@/lib/admin-panels-i18n';
import { ARBITER_REQUEST_EVENT } from '@/lib/tx-prefill';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const contract = () => StrKey.encodeContract(Buffer.from(Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))));
const entryFor = (addr: string, id: string, fn: string, nonce: string) => new xdr.SorobanAuthorizationEntry({
  credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: new Address(addr).toScAddress(), nonce: xdr.Int64.fromString(nonce), signatureExpirationLedger: 0, signature: xdr.ScVal.scvVec([]) })),
  rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({ contractAddress: new Address(id).toScAddress(), functionName: fn, args: [] })), subInvocations: [] }),
});
const setup = (fn = 'resolve', n = 2) => {
  const keys = Array.from({ length: n }, () => Keypair.random()); const src = Keypair.random(); const id = contract();
  const base = new TransactionBuilder(new Account(src.publicKey(), '5'), { fee: '100', networkPassphrase: 'Pi Testnet' }).addOperation(new Contract(id).call(fn)).setTimeout(30).build();
  const op = base.operations[0] as unknown as { func: xdr.HostFunction };
  const tx = new TransactionBuilder(new Account(src.publicKey(), '5'), { fee: '100', networkPassphrase: 'Pi Testnet' })
    .addOperation(Operation.invokeHostFunction({ func: op.func, auth: keys.map((k, i) => entryFor(k.publicKey(), id, fn, String(i + 1))) })).setTimeout(30).build();
  const file = makeRequest({ tx, source: src.publicKey(), validUntilLedger: 5000 });
  return { keys, src, id, file };
};

describe('opening a request', () => {
  it('reads the call from the transaction and accepts it for its own contract', () => {
    const { id, file, keys } = setup();
    const o = openRequest(file, id);
    expect(o.ok).toBe(true);
    if (!o.ok) return;
    expect(o.info.fn).toBe('resolve'); expect(o.info.contractId).toBe(id); expect(o.info.needed).toEqual(keys.map((k) => k.publicKey()));
  });
  it('refuses another contract, a function that is not a deal step, a changed file, and anything else', () => {
    const { id, file } = setup();
    expect(openRequest(file, contract())).toEqual({ ok: false, message: 'The request is for another contract.' });
    const w = setup('queue_arbiters'); const o = openRequest(w.file, w.id);
    expect(o.ok).toBe(false);
    expect(openRequest({ ...file, txXdr: file.txXdr.slice(0, 40) + (file.txXdr[40] === 'B' ? 'C' : 'B') + file.txXdr.slice(41) }, id).ok).toBe(false);
    for (const x of [null, 'x', 3, {}, { schema: 'x' }]) expect(openRequest(x, id).ok, String(x)).toBe(false);
  });
});

describe('merging the signatures', () => {
  it('tells who signed and who is missing, then accepts when everyone signed', async () => {
    const { id, file, keys } = setup();
    const o = openRequest(file, id); if (!o.ok) throw new Error('open');
    const s0 = await signRequest(o.req, keys[0]); const s1 = await signRequest(o.req, keys[1]);
    const partial = mergeChecked(o.req, [s0]);
    expect(partial.ok && partial.signed).toEqual([keys[0].publicKey()]); expect(partial.ok && partial.missing).toEqual([keys[1].publicKey()]);
    const full = mergeChecked(o.req, [s0, s1]);
    expect(full.ok && full.missing).toEqual([]); expect(full.ok && full.signed).toHaveLength(2);
  });
  it('refuses a signature made for another request, a repeated signer, a stranger and a tampered entry', async () => {
    const a = setup(); const b = setup();
    const oa = openRequest(a.file, a.id); const ob = openRequest(b.file, b.id);
    if (!oa.ok || !ob.ok) throw new Error('open');
    const sa = await signRequest(oa.req, a.keys[0]);
    const wrong = mergeChecked(ob.req, [sa]);
    expect(wrong.ok).toBe(false);
    expect(mergeChecked(oa.req, [sa, sa]).ok).toBe(false);
    const stranger = Keypair.random();
    expect(mergeChecked(oa.req, [{ ...sa, signer: stranger.publicKey() }]).ok).toBe(false);
    const entry = xdr.SorobanAuthorizationEntry.fromXDR(sa.entries[0], 'base64');
    entry.credentials().address().signatureExpirationLedger(1);
    expect(mergeChecked(oa.req, [{ ...sa, entries: [entry.toXDR('base64')] }]).ok).toBe(false);
  });
  it('refuses too many files', () => {
    const { id, file } = setup(); const o = openRequest(file, id); if (!o.ok) throw new Error('open');
    expect(mergeChecked(o.req, Array.from({ length: MAX_SIGNATURE_FILES + 1 }, () => ({}))).ok).toBe(false);
  });
});

describe('reading what was pasted', () => {
  it('one file, a list of files, several files in a row, pretty printed or not', () => {
    expect(parseJsonValues('{"a":1}')).toEqual([{ a: 1 }]);
    expect(parseJsonValues('[{"a":1},{"b":2}]')).toEqual([{ a: 1 }, { b: 2 }]);
    expect(parseJsonValues('{"a":1}{"b":2}')).toEqual([{ a: 1 }, { b: 2 }]);
    expect(parseJsonValues('{\n  "a": 1\n}\n\n{\n  "b": { "c": 2 }\n}\n')).toEqual([{ a: 1 }, { b: { c: 2 } }]);
    expect(parseJsonValues('{"a":"}{"}\n{"b":2}')).toEqual([{ a: '}{' }, { b: 2 }]);
    expect(parseJsonValues('')).toEqual([]);
  });
  it('anything else is refused', () => {
    for (const x of ['hello', '{"a":1', '{"a":1} junk', '}', '{"a":1}}']) expect(parseJsonValues(x), x).toBeNull();
  });
});

describe('what each arbiter runs', () => {
  it('names his own file and reads his secret from his own environment variable, never from this screen', () => {
    const c = arbiterCommands('GCK5NPM2EJIVHGJAO5GOMZEVULHCPCPMVNB3PFTHGD4SJ4TXXHWTRDLA', 2);
    expect(c.file).toBe('sig-GCK5RDLA.json'); expect(c.show).toContain('show request.json');
    expect(c.sign).toContain('ARB2=$(stellar keys secret <IDENTITY>)'); expect(c.sign).toContain('--key ARB2'); expect(c.sign).toContain('--out sig-GCK5RDLA.json');
    expect(c.sign + c.show).not.toMatch(/\bS[A-Z2-7]{55}\b/);
  });
});

describe('it collects and prepares only, and holds no key', () => {
  it('server, route and card hold no key and never sign or send', () => {
    for (const f of ['lib/arbiter-request.ts', 'lib/arbiter-request-server.ts', 'app/api/admin/arbiter-request/route.ts', 'components/admin/arbiter-sign-card.tsx']) {
      expect(read(f), f).not.toMatch(/Keypair|fromSecret|\.sign\(|signTransaction|sendTransaction|process\.env|SECRET/);
    }
    const r = read('app/api/admin/arbiter-request/route.ts');
    for (const x of ['isAdminRequest', 'Not a listed deal contract', 'MAX_SIGNATURE_FILES', 'MAX_REQUEST_CHARS']) expect(r, x).toContain(x);
    expect(read('lib/arbiter-request-server.ts')).toContain('simulateTransaction');
  });
  it('every text the cards use exists in both languages', () => {
    const c = read('components/admin/arbiter-sign-card.tsx');
    for (const m of c.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in ASG, m[1]).toBe(true);
    for (const e of ['bad_request', 'bad_signatures', 'expired', 'unreachable']) expect(`err_${e}` in ASG, e).toBe(true);
    const b = read('components/admin/tx-build-card.tsx');
    for (const m of b.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in TXB, m[1]).toBe(true);
    for (const [k, v] of Object.entries({ ...ASG, arbBtn: TXB.arbBtn, arbDone: TXB.arbDone, arbNone: TXB.arbNone, arbFail: TXB.arbFail, arbBusy: TXB.arbBusy })) { expect(v.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(v.en), k).toBe(false); }
  });
  it('the form hands the request to the signing card, which sits above the send card', () => {
    expect(ARBITER_REQUEST_EVENT).toBe('arbiter-request-ready');
    expect(read('components/admin/tx-build-card.tsx')).toContain('ARBITER_REQUEST_EVENT');
    expect(read('components/admin/arbiter-sign-card.tsx')).toContain('ARBITER_REQUEST_EVENT');
    const p = read('components/admin/lab-contract-pages.tsx');
    expect(p).toContain('<ArbiterSignCard contractId={contractId}');
    expect(p.indexOf('<TxBuildCard')).toBeLessThan(p.indexOf('<ArbiterSignCard'));
    expect(p.indexOf('<ArbiterSignCard')).toBeLessThan(p.indexOf('<TxSubmitCard'));
  });
});
