import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bannerStats, firstConcern, QUICK } from '@/lib/escrow-header';
import { ESCH } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const row = (o: Record<string, unknown>) => ({ contractId: 'C1', kind: 'deal', status: 'test', visibility: 'private', arbiters: ['a', 'b', 'c'], threshold: 2, wasmHash: 'f'.repeat(64), label: '', note: '', network: 'pi-testnet', ...o }) as Parameters<typeof bannerStats>[0][number];

describe('the escrow banner numbers', () => {
  it('counts only live contracts and tells retired ones apart', () => {
    const b = bannerStats([row({}), row({ status: 'retired' }), row({ visibility: 'public' })]);
    expect(b.live).toBe(2); expect(b.retired).toBe(1); expect(b.visible).toBe(1); expect(b.hidden).toBe(1);
    expect(b.testnetOnly).toBe(true);
  });
  it('picks the most urgent concern first', () => {
    expect(firstConcern(bannerStats([]))).toBe('noLive');
    expect(firstConcern(bannerStats([row({ threshold: 3 })]))).toBe('allMustSign');
    expect(firstConcern(bannerStats([row({ wasmHash: '' })]))).toBe('noHash');
    expect(firstConcern(bannerStats([row({})]))).toBe('hiddenOnly');
    expect(firstConcern(bannerStats([row({ visibility: 'public' })]))).toBeNull();
  });
  it('a retired contract never raises a concern', () => {
    expect(firstConcern(bannerStats([row({ visibility: 'public' }), row({ status: 'retired', threshold: 3, wasmHash: '' })]))).toBeNull();
  });
});

describe('the banner in the escrow section', () => {
  const src = read('components/admin/escrow-tab.tsx');
  it('is drawn above the tab bar and its quick jumps are real tabs', () => {
    expect(src.indexOf('<EscrowHeader')).toBeGreaterThan(0);
    expect(src.indexOf('<EscrowHeader')).toBeLessThan(src.indexOf('<SubTabs'));
    for (const q of QUICK) expect(src, q.id).toContain(`id: '${q.id}'`);
  });
  it('only reads and switches tabs, and has every text in both languages with no Arabic in the English', () => {
    const h = read('components/admin/escrow-header.tsx');
    expect(h).not.toMatch(/fetch\(|adminApi|stellar|secret/i);
    expect(h).toContain('NAV_EVENT');
    for (const m of h.matchAll(/\bt\('([A-Za-z_]+)'/g)) expect(m[1] in ESCH, m[1]).toBe(true);
    for (const q of QUICK) expect(`go_${q.id}` in ESCH, q.id).toBe(true);
    for (const c of ['noLive', 'allMustSign', 'noHash', 'hiddenOnly']) expect(`concern_${c}` in ESCH, c).toBe(true);
    for (const [k, v] of Object.entries(ESCH)) { expect(v.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(v.en), k).toBe(false); }
  });
});
