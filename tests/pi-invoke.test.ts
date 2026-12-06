import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Account, Address, Contract, Keypair, StrKey, TransactionBuilder, scValToNative, xdr } from '@stellar/stellar-sdk';
import { buildArgs, loadKeypairs, signAuthEntries, toScVal, withAuth } from '../scripts/arbiter-lib.mjs';

const contract = () => StrKey.encodeContract(Buffer.from(Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))));

describe('argument building', () => {
  it('turns typed values into the contract values, payee structs and lists included', () => {
    const a = Keypair.random().publicKey();
    expect(scValToNative(toScVal('i128', '123456789012345678901234567890'))).toBe(BigInt('123456789012345678901234567890'));
    expect(scValToNative(toScVal('u32', 7))).toBe(7);
    expect(scValToNative(toScVal('address', a))).toBe(a);
    expect(scValToNative(toScVal('payee', { addr: a, bps: 10000 }))).toEqual({ addr: a, bps: 10000 });
    expect(scValToNative(toScVal('vec:i128', ['1', '2']))).toEqual([BigInt(1), BigInt(2)]);
    // a struct is a map whose keys are in alphabetical order
    const keys = (toScVal('payee', { addr: a, bps: 1 }) as xdr.ScVal).map()!.map((e) => e.key().sym().toString());
    expect(keys).toEqual(['addr', 'bps']);
  });
  it('refuses wrong types and values', () => {
    for (const [t, v] of [['i128', 5], ['i128', '-1'], ['i128', '1.5'], ['u32', -1], ['u32', 1.5], ['address', 'nope'], ['bool', 'yes'], ['symbol', 'a b'], ['teleport', 1], ['vec:u32', 5], ['payee', null]] as const) {
      expect(() => toScVal(t, v), `${t} ${String(v)}`).toThrow();
    }
  });
  it('"@signers" becomes the list of the signing addresses', () => {
    const k = [Keypair.random(), Keypair.random()];
    const [, list] = buildArgs([['address', contract()], ['vec:address', '@signers']], k.map((x) => x.publicKey()));
    expect(scValToNative(list)).toEqual(k.map((x) => x.publicKey()));
  });
});

describe('keys', () => {
  it('are read by variable name, checked, and never quoted in an error', () => {
    const a = Keypair.random(); const b = Keypair.random();
    expect(loadKeypairs(['A', 'B'], { A: a.secret(), B: ` ${b.secret()} ` }).map((k: Keypair) => k.publicKey())).toEqual([a.publicKey(), b.publicKey()]);
    const secret = a.secret();
    for (const env of [{ A: 'junk' }, { A: a.publicKey() }, {}]) {
      try { loadKeypairs(['A'], env); throw new Error('should refuse'); } catch (e) { expect(String((e as Error).message)).not.toContain(secret); expect(String((e as Error).message)).not.toBe('should refuse'); }
    }
    expect(() => loadKeypairs(['A', 'B'], { A: a.secret(), B: a.secret() })).toThrow(/repeats/);
    expect(() => loadKeypairs(['a;b'], {})).toThrow();
    expect(() => loadKeypairs([], {})).toThrow();
  });
});

const entryFor = (addr: string, id: string) => new xdr.SorobanAuthorizationEntry({
  credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: new Address(addr).toScAddress(), nonce: xdr.Int64.fromString('1'), signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid() })),
  rootInvocation: new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({ contractAddress: new Address(id).toScAddress(), functionName: 'queue_token', args: [] })),
    subInvocations: [],
  }),
});

describe('signing authorizations', () => {
  it('signs the entry of each arbiter, sets the expiry, and refuses an address it has no key for', async () => {
    const [a, b] = [Keypair.random(), Keypair.random()]; const id = contract();
    const out = await signAuthEntries([entryFor(a.publicKey(), id), entryFor(b.publicKey(), id)], [a, b], 12345, 'Pi Testnet');
    for (const e of out) {
      const c = e.credentials().address();
      expect(c.signatureExpirationLedger()).toBe(12345);
      expect(c.signature().switch().name).toBe('scvVec');
    }
    await expect(signAuthEntries([entryFor(Keypair.random().publicKey(), id)], [a], 1, 'Pi Testnet')).rejects.toThrow(/no key/);
  });
  it('leaves an entry that the transaction source signs as it is', async () => {
    const e = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
      rootInvocation: entryFor(Keypair.random().publicKey(), contract()).rootInvocation(),
    });
    expect((await signAuthEntries([e], [], 1, 'Pi Testnet'))[0]).toBe(e);
  });
});

describe('the scripts', () => {
  const src = (p: string) => readFileSync(p, 'utf8');
  it('hold no key, use testnet only, and never print a secret', () => {
    for (const f of ['scripts/arbiter-invoke.mjs', 'scripts/arbiter-lib.mjs', 'scripts/pi-rehearsal.sh']) {
      expect(src(f)).not.toMatch(/mainnet|\bS[A-Z2-7]{55}\b/i);
    }
    expect(src('scripts/arbiter-lib.mjs')).toContain("passphrase: 'Pi Testnet'");
    expect(src('scripts/arbiter-invoke.mjs')).not.toMatch(/console\.(log|error)\([^)]*secret/i);
  });
  it('the rehearsal wrapper builds every call in dry-run mode (with a stand-in for the stellar CLI)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pirh-'));
    mkdirSync(join(dir, 'bin')); mkdirSync(join(dir, '.rehearsal'));
    const addr = Keypair.random().publicKey();
    writeFileSync(join(dir, 'bin/stellar'), `#!/usr/bin/env bash\necho ${addr}\n`); chmodSync(join(dir, 'bin/stellar'), 0o755);
    const id = contract();
    writeFileSync(join(dir, '.rehearsal/state.env'), `DEAL_ID=${id}\nTOKEN_ID=${id}\n`);
    const run = (step: string) => spawnSync('bash', [join(process.cwd(), 'scripts/pi-rehearsal.sh'), step, '--dry-run'], { encoding: 'utf8', cwd: dir, env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, NODE_PATH: join(process.cwd(), 'node_modules') } });
    // the node scripts must be found from the working directory: link them
    spawnSync('ln', ['-s', join(process.cwd(), 'scripts'), join(dir, 'scripts')]);
    spawnSync('ln', ['-s', join(process.cwd(), 'node_modules'), join(dir, 'node_modules')]);
    const outs: Record<string, string> = {};
    for (const s of ['queue', 'apply', 'deal', 'status']) {
      const r = run(s);
      expect(r.status, `${s}: ${r.stdout}${r.stderr}`).toBe(0);
      expect(r.stdout).toContain('dry run: the call builds');
      outs[s] = r.stdout;
    }
    const deal = outs.deal;
    const order = ['== create', '== fund', '== approve as deployer', '== approve as payee', '== release', '== get', '== locked'].map((x) => deal.indexOf(x));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const bad = spawnSync('bash', [join(process.cwd(), 'scripts/pi-rehearsal.sh'), 'queue', '--dry-run'], { encoding: 'utf8', cwd: tmpdir() });
    expect(bad.status).not.toBe(0);
  }, 120000);
});

describe('rebuilding with signed entries', () => {
  it('keeps the call and puts the signed entries in (a decoded operation cannot be added again)', async () => {
    const [a, b] = [Keypair.random(), Keypair.random()]; const id = contract();
    const tx = new TransactionBuilder(new Account(a.publicKey(), '1'), { fee: '100', networkPassphrase: 'Pi Testnet' }).addOperation(new Contract(id).call('queue_token')).setTimeout(30).build();
    const signed = await signAuthEntries([entryFor(a.publicKey(), id), entryFor(b.publicKey(), id)], [a, b], 99, 'Pi Testnet');
    const out = withAuth(tx, signed);
    const op = out.operations[0] as unknown as { type: string; auth: xdr.SorobanAuthorizationEntry[] };
    expect(op.type).toBe('invokeHostFunction');
    expect(op.auth).toHaveLength(2);
    expect(op.auth[1].credentials().address().signatureExpirationLedger()).toBe(99);
    expect(out.source).toBe(tx.source);
  });
});
