import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { LABP } from '@/lib/admin-panels-i18n';
import { can, groupOf, ROLES } from '@/lib/admin-roles';
import { auditCovers, catalog, parseReport, STEPS, statuses, validateAudit, validateScenario, verdict, type LabReport } from '@/lib/security-lab';
import { sign, verify } from '@/lib/security-lab-sign';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const H1 = 'a'.repeat(64);
const H2 = 'b'.repeat(64);
const H3 = 'd'.repeat(64);
const COMMIT = 'c'.repeat(40);

const reportFor = (cat = catalog(), over: (id: string) => boolean = () => true): LabReport => ({
  passed: 0, failed: 0, commit: COMMIT, wasm: { escrow: H1, shares: H2, deal: H3 },
  results: cat.map((s) => ({ id: s.id, contract: s.contract, severity: s.severity, title: s.title, ok: over(s.id), message: over(s.id) ? '' : 'broken' })),
});

describe('the runner and the screen agree', () => {
  it('the steps the screen accepts are exactly the steps the Rust runner implements', () => {
    const src = read('contracts/lab/src/lib.rs');
    const section = (from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to));
    const arms = (code: string) => [...code.matchAll(/^\s+((?:"[a-z_]+"\s*\|?\s*)+)=>/gm)].flatMap((m) => [...m[1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1]));
    const escrow = arms(section('fn run_escrow', 'fn run_shares'));
    const shares = arms(section('fn run_shares', 'const DEAL_MINT'));
    const deal = arms(section('fn run_deal', 'pub fn run('));
    expect([...new Set(escrow)].sort()).toEqual([...STEPS.escrow].sort());
    expect([...new Set(shares.filter((x) => x !== 'a' && x !== 'b' && x !== 'x'))].sort()).toEqual([...STEPS.shares].sort());
    expect([...new Set(deal.filter((x) => x !== 'b' && x !== 'x'))].sort()).toEqual([...STEPS.deal].sort());
  });
  it('every scenario in the catalog passes the screen validation', () => {
    for (const s of catalog()) {
      const r = validateScenario(s, []);
      expect(r.ok, `${s.id}: ${JSON.stringify(r)}`).toBe(true);
    }
  });
});

describe('validateScenario', () => {
  const good = { id: 'esc-new-one', contract: 'escrow', severity: 'high', title: 'A long enough title', steps: [{ do: 'create' }, { do: 'assert_solvent', expect: 'ok' }] };
  const codes = (x: unknown, taken: string[] = []) => { const r = validateScenario(x, taken); return r.ok ? [] : r.issues.map((i) => i.code); };
  it('accepts a good one and refuses each kind of mistake with its own code', () => {
    expect(codes(good)).toEqual([]);
    expect(codes(null)).toEqual(['not_object']);
    expect(codes([])).toEqual(['not_object']);
    expect(codes({ ...good, id: 'Bad Id' })).toContain('id_format');
    expect(codes(good, ['esc-new-one'])).toContain('id_taken');
    expect(codes({ ...good, contract: 'vault' })).toContain('contract');
    expect(codes({ ...good, severity: 'urgent' })).toContain('severity');
    expect(codes({ ...good, title: 'short' })).toContain('title');
    expect(codes({ ...good, setup: [] })).toContain('setup_type');
    expect(codes({ ...good, steps: [] })).toContain('steps_empty');
    expect(codes({ ...good, steps: Array(81).fill({ do: 'create' }) })).toContain('steps_many');
    expect(codes({ ...good, steps: [5] })).toContain('step_shape');
    expect(codes({ ...good, steps: [{ do: 'teleport' }] })).toContain('step_unknown');
    expect(codes({ ...good, steps: [{ do: 'transfer' }] })).toContain('step_unknown'); // a shares step in an escrow scenario
    expect(codes({ ...good, steps: [{ do: 'create', args: 3 }] })).toContain('args_type');
    expect(codes({ ...good, steps: [{ do: 'create', expect: 'maybe' }] })).toContain('expect_format');
    expect(codes({ ...good, steps: [{ do: 'create', expect: 'error:TooEarly' }] })).toEqual([]);
    expect(codes({ ...good, title: 'x'.repeat(10_001) })).toContain('too_big');
  });
});

describe('the CI report', () => {
  it('is read strictly and its counts are recomputed, never trusted', () => {
    const base = reportFor(undefined, (id) => id !== 'esc-fee-cap');
    const r = parseReport({ ...base, passed: 999, failed: 0 });
    expect(r?.failed).toBe(1);
    expect(r?.passed).toBe(catalog().length - 1);
    expect(parseReport(null)).toBeNull();
    expect(parseReport({ ...base, results: [] })).toBeNull();
    expect(parseReport({ ...base, commit: 'abc' })).toBeNull();
    expect(parseReport({ ...base, wasm: { escrow: 'zz', shares: H2, deal: H3 } })).toBeNull();
    expect(parseReport({ ...base, wasm: { escrow: H1, shares: H2 } })).toBeNull(); // a report without the deal hash is refused
    expect(parseReport({ ...base, wasm: { escrow: H1, shares: H2, deal: 'zz' } })).toBeNull();
    expect(parseReport({ ...base, wasm: { escrow: H1 } })).toBeNull();
    expect(parseReport({ ...base, results: [{ id: 1, ok: true }] })).toBeNull();
    expect(parseReport({ ...base, results: Array(301).fill(base.results[0]) })).toBeNull();
  });
  it('cleans control characters out of the text it keeps', () => {
    const base = reportFor();
    const r = parseReport({ ...base, results: [{ ...base.results[0], message: 'a\nb\u0000c' }] });
    expect(r?.results[0].message).toBe('a b c');
  });
});

describe('the verdict', () => {
  const cat = catalog();
  it('never, failing, incomplete and passing are told apart', () => {
    expect(verdict(cat, null).state).toBe('never');
    expect(verdict(cat, reportFor(cat, (id) => id !== 'sh-fuzz-solvency'))).toMatchObject({ state: 'failing', failedIds: ['sh-fuzz-solvency'] });
    const old = reportFor(cat.slice(1));
    expect(verdict(cat, old)).toMatchObject({ state: 'incomplete', missingIds: [cat[0].id] });
    const ok = verdict(cat, reportFor(cat));
    expect(ok).toMatchObject({ state: 'passing', total: cat.length, passing: cat.length, failedIds: [], missingIds: [] });
    expect(ok.criticalPassing).toBe(ok.criticalTotal);
  });
  it('a failing scenario beats a missing one, and statuses name each scenario', () => {
    const r = reportFor(cat.slice(1), (id) => id !== cat[1].id);
    expect(verdict(cat, r).state).toBe('failing');
    const st = statuses(cat, r);
    expect(st[cat[0].id]).toBe('missing');
    expect(st[cat[1].id]).toBe('fail');
    expect(st[cat[2].id]).toBe('pass');
  });
});

describe('the external audit record', () => {
  const ok = { auditor: 'Some Auditor', reference: 'https://example.com/r/1', auditedAt: '2026-12-01', wasm: { escrow: H1, shares: H2, deal: H3 }, note: '' };
  it('is validated field by field', () => {
    expect(validateAudit(ok).ok).toBe(true);
    const codes = (x: unknown) => { const r = validateAudit(x); return r.ok ? [] : r.issues.map((i) => i.code); };
    expect(codes({ ...ok, auditor: 'x' })).toEqual(['audit_auditor']);
    expect(codes({ ...ok, reference: 'abc' })).toEqual(['audit_reference']);
    expect(codes({ ...ok, auditedAt: '01/12/2026' })).toEqual(['audit_date']);
    expect(codes({ ...ok, auditedAt: '2026-13-45' })).toEqual(['audit_date']);
    expect(codes({ ...ok, wasm: { escrow: 'nope', shares: H2, deal: H3 } })).toEqual(['audit_hash_escrow']);
    expect(codes({ ...ok, wasm: { escrow: H1, shares: H1.slice(1), deal: H3 } })).toEqual(['audit_hash_shares']);
    expect(codes({ ...ok, wasm: { escrow: H1, shares: H2, deal: H3.slice(1) } })).toEqual(['audit_hash_deal']);
    expect(codes({ ...ok, wasm: { escrow: H1, shares: H2 } })).toEqual(['audit_hash_deal']);
    expect(codes(null)).toEqual(['not_object']);
  });
  it('counts only for the exact wasm files the lab tested', () => {
    const a = { ...ok, by: 'owner' };
    const r = reportFor();
    expect(auditCovers(a, r)).toBe(true);
    expect(auditCovers(a, { ...r, wasm: { escrow: H1, shares: H1, deal: H3 } })).toBe(false);
    expect(auditCovers(a, { ...r, wasm: { escrow: H2, shares: H2, deal: H3 } })).toBe(false);
    expect(auditCovers(a, { ...r, wasm: { escrow: H1, shares: H2, deal: H1 } })).toBe(false); // a changed deal contract makes the audit stale
    expect(auditCovers(null, r)).toBe(false);
    expect(auditCovers(a, null)).toBe(false);
  });
});

describe('the signed upload', () => {
  const secret = 's'.repeat(40);
  const body = JSON.stringify({ hello: 'world' });
  const ts = String(Date.now());
  it('accepts the exact body with a fresh timestamp and nothing else', () => {
    const sig = sign(secret, ts, body);
    expect(verify(secret, ts, sig, body)).toBe(true);
    expect(verify(secret, ts, sig, body + ' ')).toBe(false);
    expect(verify('t'.repeat(40), ts, sig, body)).toBe(false);
    expect(verify(secret, String(Number(ts) + 1), sig, body)).toBe(false);
    expect(verify(secret, ts, sig.replace(/^./, sig[0] === 'a' ? 'b' : 'a'), body)).toBe(false);
  });
  it('refuses an old or future timestamp, a missing header, a short secret and a malformed signature', () => {
    const old = String(Date.now() - 11 * 60 * 1000);
    expect(verify(secret, old, sign(secret, old, body), body)).toBe(false);
    const future = String(Date.now() + 11 * 60 * 1000);
    expect(verify(secret, future, sign(secret, future, body), body)).toBe(false);
    expect(verify(secret, null, sign(secret, ts, body), body)).toBe(false);
    expect(verify(secret, ts, null, body)).toBe(false);
    expect(verify(secret, ts, 'xyz', body)).toBe(false);
    expect(verify('short', ts, sign('short', ts, body), body)).toBe(false);
    expect(verify('', ts, sign('', ts, body), body)).toBe(false);
  });
});

describe('who can reach it', () => {
  it('the admin route is owner only; every other role is refused', () => {
    expect(groupOf('/api/admin/security-lab')).toBe('owner');
    for (const role of ROLES.filter((r) => r !== 'owner')) {
      expect(can(role, groupOf('/api/admin/security-lab'), 'GET')).toBe(false);
      expect(can(role, groupOf('/api/admin/security-lab'), 'POST')).toBe(false);
    }
  });
  it('the admin route checks the session and records the audit in the activity log', () => {
    const src = read('app/api/admin/security-lab/route.ts');
    expect(src.match(/isAdminRequest/g)?.length).toBeGreaterThanOrEqual(2);
    expect(src).toContain('adminWho');
    expect(src).toContain("logAdmin('securitylab.audit'");
    expect(src).not.toMatch(/Keypair|signTransaction/);
  });
  it('the CI route is closed without a long secret, limits callers, caps the body and checks the signature before reading the report', () => {
    const src = read('app/api/security-lab/report/route.ts');
    expect(src).toContain('length < 32');
    expect(src).toContain('ipLimited');
    expect(src).toContain('MAX_BODY_BYTES');
    expect(src.indexOf('verify(')).toBeGreaterThan(0);
    expect(src.indexOf('verify(')).toBeLessThan(src.indexOf('JSON.parse'));
    expect(src.indexOf('verify(')).toBeLessThan(src.indexOf('await saveReport('));
    expect(src).not.toMatch(/adminDb/);
  });
  it('the readiness flags fail closed', () => {
    const src = read('lib/security-lab-server.ts');
    expect(src).toMatch(/catch\s*\{\s*return \{ labOk: false, auditOk: false \}/);
    expect(src).toContain("state === 'passing'");
    expect(src).toContain('auditCovers(');
  });
});

describe('wiring', () => {
  it('the readiness list has both items, both blocking, and the input carries them', () => {
    const src = read('lib/launch-readiness.ts');
    expect(src).toMatch(/c\('contract-lab', 'pi', i\.contractsLabOk, true,/);
    expect(src).toMatch(/c\('contract-audit', 'pi', i\.contractsAuditOk, true,/);
    expect(read('lib/admin-readiness.ts')).toContain('labFlags()');
  });
  it('the CI posts the report with the signature, only on main, and never fails the build for it', () => {
    const y = read('.github/workflows/contracts.yml');
    expect(y).toContain('x-lab-signature');
    expect(y).toContain('x-lab-timestamp');
    expect(y).toContain("github.ref == 'refs/heads/main'");
    expect(y).toMatch(/continue-on-error: true\n\s+env:\n\s+LAB_REPORT_SECRET/);
  });
  it('the panel reads the language, is mounted under the escrow section, and every text it asks for exists', () => {
    const src = read('components/admin/security-lab-panel.tsx');
    expect(src).toContain('useLabels(LABP)');
    expect(read('components/admin/payments-tab.tsx')).toContain('<SecurityLabPanel onUnauthorized={u} />');
    for (const m of src.matchAll(/\bt\('([A-Za-z_]+)'/g)) expect(m[1] in LABP, m[1]).toBe(true);
    for (const code of ['not_object', 'too_big', 'id_format', 'id_taken', 'contract', 'severity', 'title', 'setup_type', 'steps_empty', 'steps_many', 'step_shape', 'step_unknown', 'args_type', 'expect_format', 'audit_auditor', 'audit_reference', 'audit_date', 'audit_hash_escrow', 'audit_hash_shares', 'audit_hash_deal']) expect(`issue_${code}` in LABP, code).toBe(true);
    for (const k of ['state_never', 'state_failing', 'state_incomplete', 'state_passing', 'st_pass', 'st_fail', 'st_missing', 'sev_critical', 'sev_high', 'sev_medium', 'sev_low', 'contract_escrow', 'contract_shares', 'contract_deal', 'wasmDeal', 'kind_report', 'kind_audit']) expect(k in LABP, k).toBe(true);
  });
  it('both languages exist for every text, and the English has no Arabic letters', () => {
    for (const [k, v] of Object.entries(LABP)) {
      expect(v.ar.length, k).toBeGreaterThan(0);
      expect(v.en.length, k).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), k).toBe(false);
    }
  });
});
