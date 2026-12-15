import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { catalog, statuses, type LabReport } from '@/lib/security-lab';
import { contractStats, filterScenarios, fmtNum, fmtPct, mutationStats, severityCounts, shortHash } from '@/lib/lab-overview';
import { LABP } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const cat = catalog();
const rep = (fail: string[] = []): LabReport => ({
  passed: 0, failed: 0, commit: 'a'.repeat(40), wasm: { escrow: 'a'.repeat(64), shares: 'b'.repeat(64), deal: 'c'.repeat(64) },
  results: cat.map((s) => ({ id: s.id, contract: s.contract, severity: s.severity, title: s.title, ok: !fail.includes(s.id), message: '' })),
});

describe('the lab overview numbers', () => {
  it('counts every scenario once and the parts add up', () => {
    const st = statuses(cat, rep([cat[0].id]));
    const stats = contractStats(cat, st);
    expect(stats.reduce((a, s) => a + s.total, 0)).toBe(cat.length);
    for (const s of stats) { expect(s.pass + s.fail + s.missing).toBe(s.total); expect(s.criticalPass).toBeLessThanOrEqual(s.criticalTotal); expect(s.pct).toBeGreaterThanOrEqual(0); expect(s.pct).toBeLessThanOrEqual(100); }
    expect(stats.reduce((a, s) => a + s.fail, 0)).toBe(1);
  });
  it('without a report everything is "missing" and nothing is shown as passing', () => {
    const stats = contractStats(cat, statuses(cat, null));
    for (const s of stats) { expect(s.pass).toBe(0); expect(s.pct).toBe(0); expect(s.missing).toBe(s.total); }
  });
  it('the severity counts cover the catalog', () => {
    const c = severityCounts(cat);
    expect(c.critical + c.high + c.medium + c.low).toBe(cat.length);
  });
  it('filters by contract, status, severity and text, together', () => {
    const st = statuses(cat, rep([cat[0].id]));
    const all = { contract: 'all', status: 'all', severity: 'all', q: '' };
    expect(filterScenarios(cat, st, all).length).toBe(cat.length);
    expect(filterScenarios(cat, st, { ...all, status: 'fail' }).map((s) => s.id)).toEqual([cat[0].id]);
    expect(filterScenarios(cat, st, { ...all, contract: 'deal' }).every((s) => s.contract === 'deal')).toBe(true);
    expect(filterScenarios(cat, st, { ...all, severity: 'critical' }).every((s) => s.severity === 'critical')).toBe(true);
    expect(filterScenarios(cat, st, { ...all, q: cat[3].id.toUpperCase() }).map((s) => s.id)).toContain(cat[3].id);
    expect(filterScenarios(cat, st, { ...all, q: 'zzzz-no-such-thing' })).toEqual([]);
  });
  it('counts the injected bugs of the three contracts', () => {
    const m = mutationStats();
    expect(m.map((x) => x.contract).sort()).toEqual(['deal', 'escrow', 'shares']);
    expect(m.reduce((a, x) => a + x.total, 0)).toBeGreaterThanOrEqual(79);
  });
  it('formats numbers per language with plain digits and survives bad input', () => {
    expect(fmtNum(1234, 'en')).toBe('1,234');
    expect(fmtNum(1234, 'ar')).toMatch(/^1.234$/);
    expect(fmtNum(NaN, 'ar')).toBe('0');
    expect(fmtPct(150, 'en')).toBe('100%');
    expect(fmtPct(-5, 'en')).toBe('0%');
    expect(shortHash('a'.repeat(64))).toBe('aaaaaaaa…aaaaaa');
    expect(shortHash('abc')).toBe('abc');
  });
});

describe('the overview in the panel', () => {
  it('is mounted, reads only, and every text it asks for exists in both languages', () => {
    expect(read('components/admin/security-lab-panel.tsx')).toContain('<LabOverview cat={cat} st={st} />');
    const src = read('components/admin/lab-overview.tsx');
    expect(src).not.toMatch(/fetch\(|adminApi|stellar|secret/i);
    for (const f of ['components/admin/lab-overview.tsx', 'components/admin/security-lab-panel.tsx']) {
      for (const m of read(f).matchAll(/\bt\('([A-Za-z_]+)'/g)) expect(m[1] in LABP, m[1]).toBe(true);
    }
    for (const k of ['ovTitle', 'ovPass', 'ovCritical', 'ovBugs', 'ovMutations', 'filterStatus', 'filterSeverity', 'searchPlaceholder', 'shownCount', 'noMatch']) expect(k in LABP, k).toBe(true);
    expect(src).toContain('role="progressbar"');
  });
});
