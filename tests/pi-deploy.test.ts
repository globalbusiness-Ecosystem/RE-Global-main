import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { constructorArgs, contractIdFor, parseConfig } from '../scripts/deploy-lib.mjs';

const acct = () => Keypair.random().publicKey();
const run = (env: Record<string, string>, args: string[]) => spawnSync('node', ['scripts/pi-deploy.mjs', ...args], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', ...env } as unknown as NodeJS.ProcessEnv });

describe('deploy config', () => {
  it('accepts 1 to 9 distinct arbiters and a threshold up to that number', () => {
    for (const n of [1, 3, 9]) expect(parseConfig(JSON.stringify(Array.from({ length: n }, acct)), String(n)).threshold).toBe(n);
  });
  it('refuses what the contract would refuse', () => {
    const a = acct();
    const bad: [string, string][] = [['[]', '1'], [JSON.stringify(Array.from({ length: 10 }, acct)), '1'], [JSON.stringify([a, a]), '1'], [JSON.stringify([a]), '0'], [JSON.stringify([a]), '2'], ['["nope"]', '1'], ['not json', '1'], [JSON.stringify([a]), '1.5']];
    for (const [l, t] of bad) expect(() => parseConfig(l, t), l.slice(0, 20) + ' ' + t).toThrow();
  });
  it('builds the constructor arguments: a list of addresses and a u32', () => {
    const cfg = parseConfig(JSON.stringify([acct(), acct()]), '2');
    const [v, t] = constructorArgs(cfg);
    expect(v.vec()).toHaveLength(2);
    expect(t.u32()).toBe(2);
  });
  it('computes a stable contract address that depends on the salt and the deployer', () => {
    const d = acct(); const s = Buffer.alloc(32, 1);
    const id = contractIdFor(d, s);
    expect(StrKey.isValidContract(id)).toBe(true);
    expect(contractIdFor(d, s)).toBe(id);
    expect(contractIdFor(d, Buffer.alloc(32, 2))).not.toBe(id);
    expect(contractIdFor(acct(), s)).not.toBe(id);
  });
});

describe('pi-deploy script', () => {
  const secret = Keypair.random().secret();
  const arbs = JSON.stringify([acct(), acct(), acct()]);
  const wasm = join(mkdtempSync(join(tmpdir(), 'pd-')), 'x.wasm');
  writeFileSync(wasm, 'fake');
  it('dry run builds the upload and the deploy for 2 of 3 and sends nothing', () => {
    const r = run({ DEPLOYER_SECRET: secret }, ['--wasm', wasm, '--arbiters', arbs, '--threshold', '2', '--dry-run']);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('arbiters: 3');
    expect(r.stdout).toContain('threshold: 2');
    expect(r.stdout).toMatch(/expected contract: C[A-Z2-7]{55}/);
    expect(r.stdout + r.stderr).not.toContain(secret);
  }, 120000);
  it('stops on a missing key, a threshold above the arbiters, and a bad hash, never printing the key', () => {
    const a = run({}, ['--wasm', wasm, '--arbiters', arbs, '--threshold', '2', '--dry-run']);
    expect(a.status).toBe(1);
    const b = run({ DEPLOYER_SECRET: secret }, ['--wasm', wasm, '--arbiters', arbs, '--threshold', '4', '--dry-run']);
    expect(b.status).toBe(1); expect(b.stderr).toContain('threshold');
    const c = run({ DEPLOYER_SECRET: secret }, ['--wasm-hash', 'zz', '--arbiters', arbs, '--threshold', '2', '--dry-run']);
    expect(c.status).toBe(1);
    for (const r of [a, b, c]) expect(r.stdout + r.stderr).not.toContain(secret);
  }, 120000);
});
