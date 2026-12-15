import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { filterRows, registryStats } from '@/lib/registry-overview';
import { DEPC } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const row = (o: Record<string, unknown>) => ({ contractId: 'C' + 'A'.repeat(55), kind: 'deal', status: 'test', visibility: 'private', arbiters: ['a', 'b', 'c'], threshold: 2, wasmHash: 'f'.repeat(64), label: '', note: '', ...o }) as Parameters<typeof registryStats>[0][number];

describe('registry counts and filters', () => {
  const rows = [
    row({ contractId: 'CAAA1', label: 'Deal2' }),
    row({ contractId: 'CBBB2', status: 'retired', visibility: 'public', threshold: 3, label: 'old' }),
    row({ contractId: 'CCCC3', kind: 'shares', arbiters: [], threshold: 0, wasmHash: '', note: 'DMWT' }),
  ];
  it('counts status, kind, visibility, missing hash and the all-must-sign risk', () => {
    const s = registryStats(rows);
    expect(s.total).toBe(3);
    expect(s.byStatus).toEqual({ test: 2, candidate: 0, retired: 1 });
    expect(s.byKind.deal).toBe(2); expect(s.byKind.shares).toBe(1);
    expect(s.visible).toBe(1); expect(s.hidden).toBe(2);
    expect(s.noHash).toBe(1);
    expect(s.allMustSign).toBe(1);
  });
  it('an empty list gives zeros', () => {
    const s = registryStats([]);
    expect(s.total + s.visible + s.hidden + s.noHash + s.allMustSign).toBe(0);
  });
  it('filters together and the text matches address, name and note without case', () => {
    const all = { kind: 'all', status: 'all', visibility: 'all', q: '' };
    expect(filterRows(rows, all)).toHaveLength(3);
    expect(filterRows(rows, { ...all, kind: 'shares' }).map((r) => r.contractId)).toEqual(['CCCC3']);
    expect(filterRows(rows, { ...all, status: 'retired', visibility: 'public' }).map((r) => r.contractId)).toEqual(['CBBB2']);
    expect(filterRows(rows, { ...all, q: 'deal2' })).toHaveLength(1);
    expect(filterRows(rows, { ...all, q: 'dmwt' })).toHaveLength(1);
    expect(filterRows(rows, { ...all, q: 'cbbb' })).toHaveLength(1);
    expect(filterRows(rows, { ...all, q: 'nothing-like-this' })).toEqual([]);
  });
});

describe('the registry panel', () => {
  const p = read('components/admin/deployed-contracts-panel.tsx');
  it('shows the result of a button at the top, next to the list, not under the form', () => {
    const top = p.indexOf('role="status">{busy ? t(\'working\') : msg}');
    expect(top).toBeGreaterThan(0);
    expect(top).toBeLessThan(p.indexOf("t('addTitle')"));
    expect(p).not.toContain('<p className="mt-2 text-xs text-foreground" role="status">{msg}</p>');
  });
  it('has its filters and counts, copies the address, and sends nothing new', () => {
    expect(p).toContain('filterRows(rows ?? []');
    expect(p).toContain('registryStats(rows ?? [])');
    expect(p).toContain('copyId(r.contractId)');
    expect(p.match(/adminApi/g)?.length).toBeGreaterThanOrEqual(3);
    expect(p).not.toMatch(/stellar|secret|signTransaction/i);
  });
  it('every text it asks for exists in both languages, English with no Arabic letters', () => {
    for (const m of p.matchAll(/\bt\('([A-Za-z_]+)'/g)) expect(m[1] in DEPC, m[1]).toBe(true);
    for (const k of ['sumTotal', 'sumVisible', 'sumHidden', 'sumNoHash', 'sumAllSign', 'allOpt', 'fKind', 'fStatus', 'fVisibility', 'fSearch', 'shownOf', 'noMatch', 'copyId', 'idCopied', 'working'] as const) {
      expect(DEPC[k].ar.length, k).toBeGreaterThan(1);
      expect(/\p{Script=Arabic}/u.test(DEPC[k].en), k).toBe(false);
    }
  });
});
