import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { StrKey } from '@stellar/stellar-sdk';
import { extendAllCommand } from '@/lib/ttl';
import { MAX_CONTRACTS, parseAllArgs } from '../scripts/ttl-lib.mjs';
import { TTLP } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const C1 = StrKey.encodeContract(Buffer.alloc(32, 1));
const C2 = StrKey.encodeContract(Buffer.alloc(32, 2));

describe('extending every live contract in one run', () => {
  it('reads and checks the arguments, and sends only with --send', () => {
    expect(parseAllArgs(['--contracts', `${C1},${C2}`])).toEqual({ contracts: [C1, C2], days: 90, send: false });
    expect(parseAllArgs(['--contracts', `${C1},${C1}`, '--days', '30', '--send'])).toEqual({ contracts: [C1], days: 30, send: true });
    const many = Array.from({ length: MAX_CONTRACTS + 1 }, (_, i) => StrKey.encodeContract(Buffer.alloc(32, i + 1))).join(',');
    for (const bad of [[], ['--contracts', ''], ['--contracts', 'nope'], ['--contracts', `${C1},x`], ['--contracts', C1, '--days', '0'], ['--contracts', C1, '--days', '366'], ['--contracts', many]]) expect(() => parseAllArgs(bad), bad.join(' ')).toThrow();
  });
  it('builds the command only for valid contracts and key names', () => {
    expect(extendAllCommand({ contractIds: [C1, C2], days: 90, alias: 'deployer', send: false })).toBe(`DEPLOYER_SECRET=$(stellar keys secret deployer) node scripts/ttl-extend-all.mjs --contracts ${C1},${C2} --days 90`);
    expect(extendAllCommand({ contractIds: [C1, C1], days: 7, alias: 'a_b', send: true })).toBe(`DEPLOYER_SECRET=$(stellar keys secret a_b) node scripts/ttl-extend-all.mjs --contracts ${C1} --days 7 --send`);
    expect(extendAllCommand({ contractIds: [], days: 90, alias: 'x', send: false })).toBeNull();
    expect(extendAllCommand({ contractIds: ['nope'], days: 90, alias: 'x', send: false })).toBeNull();
    expect(extendAllCommand({ contractIds: [C1], days: 90, alias: 'x; rm -rf', send: false })).toBeNull();
    expect(extendAllCommand({ contractIds: [C1], days: 9999, alias: 'x', send: false })).toContain('--days 90');
  });
  it('the script simulates first, sends one transaction per contract, holds no key and counts failures', () => {
    const s = read('scripts/ttl-extend-all.mjs');
    expect(s).toContain('process.env.DEPLOYER_SECRET'); expect(s).not.toMatch(/S[A-Z2-7]{55}/);
    expect(s).toContain("if (!args.send) return 'dry'");
    expect(s.indexOf("if (!args.send) return 'dry'")).toBeLessThan(s.indexOf('sendTransaction'));
    expect(s).toContain("'archived'"); expect(s).toContain('process.exit(bad.length === 0 ? 0 : 1)');
    expect((s.match(/sendTransaction/g) ?? []).length).toBe(1);
  });
  it('the screen only shows the command (simulation) and both languages have the words', () => {
    const p = read('components/admin/ttl-panel.tsx');
    expect(p).toContain('extendAllCommand'); expect(p).toContain('send: false'); expect(p).not.toMatch(/method:\s*'(PUT|DELETE)'/);
    for (const k of ['runAll', 'runAllHint'] as const) { expect(TTLP[k].ar.length).toBeGreaterThan(5); expect(/\p{Script=Arabic}/u.test(TTLP[k].en)).toBe(false); }
    expect(TTLP.runAll.ar).toContain('{n}'); expect(TTLP.runAll.en).toContain('{n}');
  });
});
