import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { catalog } from '@/lib/security-lab';
import { ITEMS, readiness, type ReadinessInput } from '@/lib/go-live';
import { GOLIVE } from '@/lib/admin-panels-i18n';
import type { DeployedContract } from '@/lib/deployed-contracts';

const read = (p: string) => readFileSync(p, 'utf8');
const A = 'CCRENVNPQNRC434NRALED3KWIXFQ3XQXUPVCIGQQ2FB6VWGR4YE4YAJX';
const deal = (o: Partial<DeployedContract> = {}): DeployedContract => ({ contractId: A, kind: 'deal', network: 'pi-testnet', status: 'test', visibility: 'public', arbiters: [], threshold: 0, wasmHash: '', label: '', note: '', ...o });
const base = (o: Partial<ReadinessInput> = {}): ReadinessInput => ({ reportConfigured: false, report: null, audit: null, cat: catalog(), contracts: [], properties: [], links: {}, drills: [], chain: {}, ttl: {}, now: Date.parse('2030-01-01T00:00:00.000Z'), ...o });
const state = (r: ReturnType<typeof readiness>, id: string) => r.items.find((x) => x.id === id)!.state;

describe('go-live list', () => {
  it('has one item per id, in order, and an empty setup is not ready', () => {
    const r = readiness(base());
    expect(r.items.map((x) => x.id)).toEqual([...ITEMS]);
    expect(r.ready).toBe(false);
    expect(state(r, 'report_open')).toBe('bad'); expect(state(r, 'report_received')).toBe('bad'); expect(state(r, 'contract_deal')).toBe('bad');
  });
  it('the shares contract is only needed when a property is sold in shares', () => {
    expect(state(readiness(base()), 'contract_shares')).toBe('na');
    const p = { id: 'p1', title: 't', type: 'invest', status: 'active', price: 1, totalShares: 10, sharesSold: 0 };
    expect(state(readiness(base({ properties: [p] })), 'contract_shares')).toBe('bad');
  });
  it('counts contracts without a recorded hash and properties without a tie', () => {
    const p = { id: 'p1', title: 't', type: 'buy', status: 'active', price: 1, totalShares: 0, sharesSold: 0 };
    const r = readiness(base({ contracts: [deal()], properties: [p] }));
    expect(r.items.find((x) => x.id === 'hash_recorded')).toMatchObject({ state: 'bad', n: 0, of: 1 });
    expect(r.items.find((x) => x.id === 'properties_tied')).toMatchObject({ state: 'bad', n: 0, of: 1 });
    expect(readiness(base({ contracts: [deal()], properties: [p], links: { p1: A } })).items.find((x) => x.id === 'properties_tied')!.state).toBe('ok');
  });
  it('a retired contract is ignored, and the audit is advice that never blocks', () => {
    const r = readiness(base({ contracts: [deal({ status: 'retired' })] }));
    expect(state(r, 'hash_recorded')).toBe('na');
    expect(state(r, 'audit')).toBe('warn');
    expect(readiness(base()).ready).toBe(false);
  });
});

describe('go-live screen', () => {
  it('is a tab of the escrow section and only reads', () => {
    expect(read('components/admin/escrow-tab.tsx')).toContain('<GoLivePanel onUnauthorized={u} />');
    const s = read('components/admin/go-live-panel.tsx');
    expect(s).not.toMatch(/method:\s*'(POST|PUT|DELETE)'/);
    for (const u of ['/api/admin/deployed-contracts', '/api/admin/security-lab', '/api/admin/property-path', '/api/admin/emergency-drill']) expect(s).toContain(u);
  });
  it('every item has its name, state and a hint in both languages', () => {
    for (const id of ITEMS) for (const k of [`i_${id}`, `h_${id}`] as const) {
      const w = (GOLIVE as Record<string, { ar: string; en: string }>)[k];
      expect(w, k).toBeTruthy(); expect(w.ar.length).toBeGreaterThan(3); expect(/[\u0600-\u06FF]/.test(w.en), k).toBe(false);
    }
    for (const s of ['ok', 'bad', 'warn', 'na']) expect((GOLIVE as Record<string, unknown>)[`s_${s}`], s).toBeTruthy();
  });
});
