import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { DEFAULT_DAYS, LEDGERS_PER_DAY, MAX_DAYS, URGENT_DAYS, WARN_DAYS, cleanDays, daysLeft, extendCommand, levelOf, worstLevel } from '@/lib/ttl';
import { footprintKeys, ledgersFor, parseArgs } from '../scripts/ttl-lib.mjs';
import { dealLedgerKey } from '@/lib/deal-id';
import { TTLP } from '@/lib/admin-panels-i18n';
import { groupOf } from '@/lib/admin-roles';

const read = (p: string) => readFileSync(p, 'utf8');
const C = StrKey.encodeContract(Buffer.alloc(32, 7));
const WASM = 'ab'.repeat(32);

describe('the numbers are the numbers of the contracts', () => {
  it('a day is 17280 ledgers in both contracts, the same as here, and deals renew themselves', () => {
    for (const f of ['contracts/deal/src/lib.rs', 'contracts/shares/src/lib.rs']) expect(read(f)).toContain(`const DAY: u32 = ${LEDGERS_PER_DAY.toLocaleString('en-US').replace(/,/g, '_')};`);
    const deal = read('contracts/deal/src/lib.rs');
    expect(deal).toContain('const TTL_MAX: u32 = 365 * DAY;');
    expect(deal).toContain('extend_ttl(&k, TTL_MIN, TTL_MAX)');
    expect(MAX_DAYS).toBe(365);
  });
  it('the panel says nothing renews the contract settings: that is true only while the contract never extends its instance', () => {
    for (const f of ['contracts/deal/src/lib.rs', 'contracts/shares/src/lib.rs']) expect(read(f)).not.toMatch(/instance\(\)\s*\.extend_ttl/);
  });
});

describe('days left and levels', () => {
  it('counts whole days from the ledgers', () => {
    expect(daysLeft({ liveUntil: 100 + 10 * LEDGERS_PER_DAY, latest: 100 })).toBe(10);
    expect(daysLeft({ liveUntil: 100 + 10 * LEDGERS_PER_DAY - 1, latest: 100 })).toBe(9);
    expect(daysLeft({ liveUntil: 50, latest: 100 })).toBeLessThanOrEqual(0);
  });
  it('draws the lines at a week and a month', () => {
    expect(levelOf(0)).toBe('expired'); expect(levelOf(-3)).toBe('expired');
    expect(levelOf(1)).toBe('urgent'); expect(levelOf(URGENT_DAYS - 1)).toBe('urgent');
    expect(levelOf(URGENT_DAYS)).toBe('soon'); expect(levelOf(WARN_DAYS - 1)).toBe('soon');
    expect(levelOf(WARN_DAYS)).toBe('ok'); expect(levelOf(365)).toBe('ok');
  });
  it('the most pressing level wins', () => {
    expect(worstLevel([])).toBe('ok'); expect(worstLevel(['ok', 'soon'])).toBe('soon'); expect(worstLevel(['soon', 'urgent', 'ok'])).toBe('urgent'); expect(worstLevel(['ok', 'expired', 'urgent'])).toBe('expired');
  });
  it('cleans the number of days', () => {
    expect(cleanDays(30)).toBe(30); expect(cleanDays('45')).toBe(45); expect(cleanDays(366)).toBe(DEFAULT_DAYS); expect(cleanDays(0)).toBe(DEFAULT_DAYS); expect(cleanDays(1.5)).toBe(DEFAULT_DAYS); expect(cleanDays('x')).toBe(DEFAULT_DAYS);
  });
});

describe('the command', () => {
  it('only simulates unless asked to send, and names the code when it is known', () => {
    expect(extendCommand({ contractId: C, wasmHash: WASM, days: 90, alias: 'deployer', send: false })).toBe(`DEPLOYER_SECRET=$(stellar keys secret deployer) node scripts/ttl-extend.mjs --contract ${C} --wasm ${WASM} --days 90`);
    expect(extendCommand({ contractId: C, wasmHash: null, days: 30, alias: 'a-b_1', send: true })).toBe(`DEPLOYER_SECRET=$(stellar keys secret a-b_1) node scripts/ttl-extend.mjs --contract ${C} --days 30 --send`);
  });
  it('builds nothing from an address or alias that could carry a command', () => {
    expect(extendCommand({ contractId: C + '; rm -rf', wasmHash: null, days: 30, alias: 'x', send: false })).toBeNull();
    expect(extendCommand({ contractId: C, wasmHash: null, days: 30, alias: 'x; rm', send: false })).toBeNull();
    expect(extendCommand({ contractId: C, wasmHash: 'not a hash; rm', days: 30, alias: 'x', send: false })).toBe(`DEPLOYER_SECRET=$(stellar keys secret x) node scripts/ttl-extend.mjs --contract ${C} --days 30`);
  });
});

describe('the script', () => {
  it('reads and checks its arguments', () => {
    expect(parseArgs(['--contract', C])).toEqual({ contract: C, wasm: null, deal: null, days: DEFAULT_DAYS, send: false });
    expect(parseArgs(['--contract', C, '--wasm', WASM, '--deal', '12', '--days', '30', '--send'])).toEqual({ contract: C, wasm: WASM, deal: '12', days: 30, send: true });
    for (const bad of [[], ['--contract', 'nope'], ['--contract', C, '--wasm', 'xyz'], ['--contract', C, '--deal', '0'], ['--contract', C, '--deal', 'a'], ['--contract', C, '--days', '0'], ['--contract', C, '--days', String(MAX_DAYS + 1)], ['--contract', C, '--days', '1.5']]) expect(() => parseArgs(bad), bad.join(' ')).toThrow();
    expect(ledgersFor(2)).toBe(2 * LEDGERS_PER_DAY);
  });
  it('extends the contract instance, then the code, then the deal, and the deal key is the one the contract uses', () => {
    const k = footprintKeys({ contract: C, wasm: WASM, deal: '5' });
    expect(k.length).toBe(3);
    expect(k[0].switch().name).toBe('contractData'); expect(k[1].switch().name).toBe('contractCode');
    expect(k[2].toXDR('base64')).toBe(dealLedgerKey(C, '5').toXDR('base64'));
    expect(footprintKeys({ contract: C, wasm: null, deal: null }).length).toBe(1);
  });
  it('simulates by default, sends only with --send, and holds no key of its own', () => {
    const s = read('scripts/ttl-extend.mjs');
    expect(s).toContain('if (!args.send)'); expect(s.indexOf('if (!args.send)')).toBeLessThan(s.indexOf('sendTransaction'));
    expect(s).toContain('process.env.DEPLOYER_SECRET'); expect(s).not.toMatch(/S[A-Z2-7]{55}/);
    expect(Keypair.random().secret().length).toBe(56);
  });
});

describe('the route, the server file and the screen', () => {
  it('the route is owner only, guarded on both methods and reads only', () => {
    expect(groupOf('/api/admin/ttl')).toBe('owner');
    const r = read('app/api/admin/ttl/route.ts');
    expect((r.match(/isAdminRequest\(req\)/g) ?? []).length).toBe(2);
    for (const f of [r, read('lib/ttl-server.ts')]) expect(f).not.toMatch(/sendTransaction|signTransaction|Keypair|\.set\(|\.update\(|\.delete\(/);
  });
  it('is a tab of the escrow section and only shows a command', () => {
    expect(read('components/admin/escrow-tab.tsx')).toContain('<TtlPanel onUnauthorized={u} />');
    const p = read('components/admin/ttl-panel.tsx');
    expect(p).toContain("'/api/admin/ttl'"); expect(p).not.toMatch(/method:\s*'(PUT|DELETE)'/); expect(p).toContain('send: false');
  });
  it('every word exists in both languages and every level has its text', () => {
    for (const [k, w] of Object.entries(TTLP)) { expect(w.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(w.en), k).toBe(false); }
    for (const l of ['ok', 'soon', 'urgent', 'expired']) expect((TTLP as Record<string, unknown>)[`l_${l}`], l).toBeTruthy();
  });
});
