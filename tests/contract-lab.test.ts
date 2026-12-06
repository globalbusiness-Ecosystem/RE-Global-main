import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { catalog, type AuditRecord, type LabReport } from '@/lib/security-lab';
import { LABC } from '@/lib/admin-panels-i18n';
import { KINDS, STATUSES } from '@/lib/deployed-contracts';
import { contractChecks, kindScenarios, labKindOf, pageState } from '@/lib/contract-lab';
import type { DeployedContract } from '@/lib/deployed-contracts';

const H = (c: string) => c.repeat(64);
const cat = catalog();
const reportFor = (ok = true, wasm = { escrow: H('a'), shares: H('b'), deal: H('c') }): LabReport => ({
  passed: ok ? cat.length : 0, failed: ok ? 0 : cat.length, commit: '0'.repeat(40), wasm,
  results: cat.map((s) => ({ id: s.id, contract: s.contract, severity: s.severity, title: s.title, ok, message: '' })),
});
const audit = (wasm = { escrow: H('a'), shares: H('b'), deal: H('c') }): AuditRecord => ({ auditor: 'Firm', reference: 'ref-1', auditedAt: '2026-12-01', wasm, by: 'owner', note: '' });
const deal = (over: Partial<DeployedContract> = {}): DeployedContract => ({
  contractId: 'C' + 'A'.repeat(55), kind: 'deal', network: 'pi-testnet', status: 'candidate', visibility: 'private',
  arbiters: ['G1', 'G2', 'G3'], threshold: 2, wasmHash: H('c'), label: '', note: '', ...over,
});
const st = (c: ReturnType<typeof contractChecks>, id: string) => c.checks.find((x) => x.id === id)!.state;

describe('contract pages in the lab', () => {
  it('maps each kind to its scenarios; the registry has none yet', () => {
    expect(labKindOf('deal')).toBe('deal'); expect(labKindOf('registry')).toBeNull();
    expect(kindScenarios(cat, 'deal').every((s) => s.contract === 'deal')).toBe(true);
    expect(kindScenarios(cat, 'deal').length).toBeGreaterThan(0);
    expect(kindScenarios(cat, 'registry')).toEqual([]);
  });
  it('a 2-of-3 contract whose code was tested and audited is ready', () => {
    const c = contractChecks(deal(), reportFor(), audit(), cat);
    expect(c.ready).toBe(true); expect(pageState(c)).toBe('ready');
    expect(c.checks.map((x) => x.id)).toEqual(['lab_run', 'lab_pass', 'hash_recorded', 'hash_tested', 'audit_covers', 'threshold', 'active']);
  });
  it('flags each way a contract can fall short', () => {
    const bad = (e: Partial<DeployedContract>, r: LabReport | null, a: AuditRecord | null) => contractChecks(deal(e), r, a, cat);
    expect(st(bad({}, null, null), 'lab_run')).toBe('bad');
    expect(st(bad({}, null, null), 'lab_pass')).toBe('unknown');
    expect(st(bad({}, reportFor(false), audit()), 'lab_pass')).toBe('bad');
    expect(st(bad({ wasmHash: '' }, reportFor(), audit()), 'hash_recorded')).toBe('warn');
    expect(st(bad({ wasmHash: '' }, reportFor(), audit()), 'hash_tested')).toBe('unknown');
    expect(st(bad({ wasmHash: H('d') }, reportFor(), audit()), 'hash_tested')).toBe('bad');
    expect(st(bad({}, reportFor(), audit({ escrow: H('a'), shares: H('b'), deal: H('e') })), 'audit_covers')).toBe('bad');
    expect(st(bad({}, reportFor(), null), 'audit_covers')).toBe('unknown');
    expect(pageState(bad({ wasmHash: H('d') }, reportFor(), audit()))).toBe('problem');
    expect(pageState(bad({ wasmHash: '' }, reportFor(), audit()))).toBe('unproven');
  });
  it('judges the signers: 3-of-3 and 1-of-1 are not ready, 2-of-3 and 3-of-5 are', () => {
    const t = (arbiters: string[], threshold: number) => st(contractChecks(deal({ arbiters, threshold }), reportFor(), audit(), cat), 'threshold');
    expect(t(['a', 'b', 'c'], 3)).toBe('warn');
    expect(t(['a'], 1)).toBe('bad');
    expect(t(['a', 'b', 'c'], 1)).toBe('bad');
    expect(t(['a', 'b'], 2)).toBe('warn');
    expect(t(['a', 'b', 'c'], 2)).toBe('ok');
    expect(t(['a', 'b', 'c', 'd', 'e'], 3)).toBe('ok');
  });
  it('a retired contract is never ready, and a kind without scenarios skips the lab checks', () => {
    expect(contractChecks(deal({ status: 'retired' }), reportFor(), audit(), cat).ready).toBe(false);
    const reg = contractChecks(deal({ kind: 'registry', arbiters: [], threshold: 0 }), reportFor(), audit(), cat);
    expect(st(reg, 'lab_run')).toBe('na'); expect(st(reg, 'threshold')).toBe('na'); expect(st(reg, 'audit_covers')).toBe('na');
  });
  it('is pure: no server code, no network, no key', () => {
    const src = readFileSync('lib/contract-lab.ts', 'utf8');
    expect(src).not.toMatch(/server-only|fetch\(|process\.env|firebase/);
  });
  it('every check, kind and status has an Arabic and an English label', () => {
    const ids = contractChecks(deal(), reportFor(), audit(), cat).checks.map((c) => c.id);
    const labels = LABC as Record<string, { ar: string; en: string }>;
    for (const k of [...ids.map((i) => `check_${i}`), ...KINDS.map((x) => `kind_${x}`), ...STATUSES.map((x) => `status_${x}`), 'state_ready', 'state_problem', 'state_unproven']) {
      expect(labels[k], k).toBeTruthy(); expect(labels[k].ar.length).toBeGreaterThan(1); expect(labels[k].en.length).toBeGreaterThan(1);
    }
  });
  it('the page only reads: it calls the admin list, holds no key, and is shown inside the lab', () => {
    const page = readFileSync('components/admin/lab-contract-pages.tsx', 'utf8');
    expect(page).toContain('/api/admin/deployed-contracts');
    expect(page).not.toMatch(/method: 'POST'|secret|localStorage/i);
    expect(readFileSync('components/admin/security-lab-panel.tsx', 'utf8')).toContain('<LabContractPages');
  });
});
