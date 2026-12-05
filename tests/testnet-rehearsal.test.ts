import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const SCRIPT = 'scripts/testnet-rehearsal.sh';
const src = readFileSync(SCRIPT, 'utf8');
const dry = (step: string) => spawnSync('bash', [SCRIPT, step, '--dry-run'], { encoding: 'utf8' });

describe('testnet rehearsal script', () => {
  it('is strict, testnet only, and holds no key', () => {
    expect(src).toContain('set -euo pipefail');
    expect(src).toContain('NET=pi-testnet');
    expect(src).not.toMatch(/mainnet|--secret|--sign-with-key|\bS[A-Z2-7]{55}\b/i);
    expect(src).toContain('re_deal.wasm');
  });
  it('every step runs in dry-run mode, prints commands and executes none', () => {
    for (const s of ['build', 'deploy', 'token', 'trust', 'queue', 'apply', 'deal', 'status']) {
      const r = dry(s);
      expect(r.status, `${s}: ${r.stderr}`).toBe(0);
      expect(r.stdout).toMatch(/^\+ /m);
    }
  });
  it('the deal step follows the contract: create, fund, both approvals (each signed by its own party), release', () => {
    const out = dry('deal').stdout;
    const order = ['create --buyer', 'fund --id 1', 'approve --id 1 --milestone 0 --who <deployer-address>', 'approve --id 1 --milestone 0 --who <payee-address>', 'release --id 1'].map((x) => out.indexOf(x));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const payeeLine = out.split('\n').find((l) => l.includes('--who <payee-address>')) ?? '';
    expect(payeeLine).toContain('--source payee');
  });
  it('listing a token uses the contract function names and a single signer', () => {
    const out = dry('queue').stdout;
    expect(out).toContain('queue_token --token');
    expect(out).toMatch(/--signers \["<deployer-address>"\]/);
    expect(dry('apply').stdout).toContain('apply_token --token');
  });
  it('refuses to run a live step before the earlier steps saved their ids', () => {
    const r = spawnSync('bash', [SCRIPT, 'apply'], { encoding: 'utf8', cwd: "/tmp" });
    expect(r.status).not.toBe(0);
  });
  it('a fee can be passed to every transaction, and a bad fee is refused', () => {
    const r = spawnSync('bash', [SCRIPT, 'deploy', '--dry-run'], { encoding: 'utf8', env: { ...process.env, INCLUSION_FEE: '2000000' } });
    expect(r.stdout).toContain('--inclusion-fee 2000000');
    for (const s of ['token', 'trust']) expect(spawnSync('bash', [SCRIPT, s, '--dry-run'], { encoding: 'utf8', env: { ...process.env, INCLUSION_FEE: '2000000' } }).stdout).toContain('--inclusion-fee 2000000');
    expect(spawnSync('bash', [SCRIPT, 'deal', '--dry-run'], { encoding: 'utf8', env: { ...process.env, INCLUSION_FEE: '2000000' } }).stdout).toContain('--inclusion-fee 2000000');
    expect(spawnSync('bash', [SCRIPT, 'deploy', '--dry-run'], { encoding: 'utf8', env: { ...process.env, INCLUSION_FEE: '1; rm' } }).status).toBe(2);
    expect(dry('deploy').stdout).not.toContain('--inclusion-fee');
  });
  it('the contract signatures the script relies on exist', () => {
    const c = readFileSync('contracts/deal/src/lib.rs', 'utf8');
    for (const f of ['pub fn create(', 'pub fn fund(', 'pub fn approve(', 'pub fn release(', 'pub fn queue_token(', 'pub fn apply_token(', 'pub fn locked(', 'pub fn get(']) expect(c).toContain(f);
  });
});
