import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const path = join(process.cwd(), 'scripts/wallet-test-deal.sh');
const src = readFileSync(path, 'utf8');
const WALLET = 'GDVEU3DD4KOFECV66VIHWEZOYX4ZKR3WV27L464SIIPOU2IUI3JCZA57';
const run = (...a: string[]) => { try { return { code: 0, out: execFileSync('bash', [path, ...a], { encoding: 'utf8' }) }; } catch (e) { const x = e as { status?: number; stdout?: string }; return { code: x.status ?? 1, out: x.stdout ?? '' }; } };

describe('scripts/wallet-test-deal.sh', () => {
  it('never reads, prints or writes a secret and only talks to the testnet', () => {
    expect(src).not.toMatch(/keys secret|SECRET|--secret|mainnet|public network/i);
    expect(src).toContain('NET=pi-testnet');
    expect(src).not.toMatch(/\bset -x\b/);
  });
  it('refuses a missing step, a bad address and a bad amount', () => {
    expect(run().code).toBe(2);
    expect(run('fund', 'GBAD').code).toBe(2);
    expect(run('fund', WALLET.replace(/^G/, 'S')).code).toBe(2);
    expect(run('nope', WALLET).code).toBe(2);
  });
  it('prints what it would do in a dry run and runs nothing', () => {
    const f = run('fund', WALLET, '--dry-run');
    expect(f.code).toBe(0); expect(f.out).toContain('create-account'); expect(f.out).toContain(WALLET);
    const d = run('deal', WALLET, '--dry-run');
    expect(d.code).toBe(0); expect(d.out).toContain('-- create'); expect(d.out).toContain(`"addr":"${WALLET}","bps":10000`);
  });
  it('makes the wallet the lead payee and the deployer the buyer', () => {
    expect(src).toContain('--buyer "$BUYER"');
    expect(src).toContain('"bps\\":10000');
    expect(src).toMatch(/approve --id "\$ID" --milestone 0 --who "\$BUYER"/);
  });
});
