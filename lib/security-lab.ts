import escrowFile from '@/contracts/scenarios/escrow.json';
import sharesFile from '@/contracts/scenarios/shares.json';
import dealFile from '@/contracts/scenarios/deal.json';
import cancelFile from '@/contracts/scenarios/cancel.json';
import gapsFile from '@/contracts/scenarios/mutation-gaps.json';

// The security lab, as the admin screen and the readiness list see it. Pure: no server code, safe to import in the browser.
// The scenarios are the JSON files the Rust runner (contracts/lab) executes; the runner itself only runs in CI or on the owner's machine.
// Design: docs/CONTRACT-SECURITY-LAB.md.

export const CONTRACTS = ['escrow', 'shares', 'deal'] as const;
export type LabContract = (typeof CONTRACTS)[number];
export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;
export type Severity = (typeof SEVERITIES)[number];

/** The steps the Rust runner knows, per contract. A test keeps this list equal to the runner. */
export const STEPS: Record<LabContract, readonly string[]> = {
  escrow: ['create', 'fund', 'approve', 'release', 'refund', 'dispute', 'resolve', 'pause', 'queue_arbiters', 'apply_arbiters', 'cancel_arbiters', 'time', 'assert_balance', 'assert_state', 'assert_solvent'],
  deal: ['create', 'fund', 'approve', 'release', 'refund', 'dispute', 'resolve', 'expire_dispute', 'cancel', 'pause', 'token_pause', 'lower_caps', 'queue_token', 'apply_token', 'cancel_token', 'queue_arbiters', 'apply_arbiters', 'cancel_arbiters', 'time', 'fuzz', 'assert_balance', 'assert_state', 'assert_milestone', 'assert_locked', 'assert_solvent', 'block', 'unblock', 'claim', 'assert_owed'],
  shares: ['transfer', 'deposit', 'claim', 'allow', 'disallow', 'pause', 'queue_arbiters', 'apply_arbiters', 'cancel_arbiters', 'time', 'fuzz', 'assert_balance', 'assert_claimable', 'assert_token_balance', 'assert_solvent'],
};

export type Step = { do: string; args?: Record<string, unknown>; expect?: string };
export type Scenario = { id: string; contract: LabContract; title: string; severity: Severity; setup?: Record<string, unknown>; steps: Step[] };

export const MAX_STEPS = 80;
export const MAX_SCENARIO_CHARS = 10_000;

export const catalog = (): Scenario[] => [...(escrowFile as unknown as Scenario[]), ...(sharesFile as unknown as Scenario[]), ...(dealFile as unknown as Scenario[]), ...(cancelFile as unknown as Scenario[]), ...(gapsFile as unknown as Scenario[])];

export type Issue = { code: string; n?: number };
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/** Checks a scenario the way the Rust loader does, before anyone commits it. `taken` are the ids that already exist. */
export function validateScenario(x: unknown, taken: string[] = []): { ok: true; value: Scenario } | { ok: false; issues: Issue[] } {
  const issues: Issue[] = [];
  if (!isObj(x)) return { ok: false, issues: [{ code: 'not_object' }] };
  if (JSON.stringify(x).length > MAX_SCENARIO_CHARS) issues.push({ code: 'too_big' });
  const { id, contract, title, severity, setup, steps } = x;
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{2,60}$/.test(id)) issues.push({ code: 'id_format' });
  else if (taken.includes(id)) issues.push({ code: 'id_taken' });
  if (typeof contract !== 'string' || !(CONTRACTS as readonly string[]).includes(contract)) issues.push({ code: 'contract' });
  if (typeof severity !== 'string' || !(SEVERITIES as readonly string[]).includes(severity)) issues.push({ code: 'severity' });
  if (typeof title !== 'string' || title.trim().length < 10 || title.length >= 200) issues.push({ code: 'title' });
  if (setup !== undefined && !isObj(setup)) issues.push({ code: 'setup_type' });
  if (!Array.isArray(steps) || steps.length === 0) issues.push({ code: 'steps_empty' });
  else {
    if (steps.length > MAX_STEPS) issues.push({ code: 'steps_many' });
    const known = typeof contract === 'string' && (CONTRACTS as readonly string[]).includes(contract) ? STEPS[contract as LabContract] : null;
    steps.forEach((s, i) => {
      if (!isObj(s) || typeof s.do !== 'string') { issues.push({ code: 'step_shape', n: i + 1 }); return; }
      if (known && !known.includes(s.do)) issues.push({ code: 'step_unknown', n: i + 1 });
      if (s.args !== undefined && !isObj(s.args)) issues.push({ code: 'args_type', n: i + 1 });
      if (s.expect !== undefined && !(typeof s.expect === 'string' && /^(ok|error|error:[A-Za-z]+)$/.test(s.expect))) issues.push({ code: 'expect_format', n: i + 1 });
    });
  }
  if (issues.length) return { ok: false, issues };
  return { ok: true, value: x as unknown as Scenario };
}

// ------------------------------------------------------------------------------------------------ the CI report

export type LabResult = { id: string; contract: string; severity: string; title: string; ok: boolean; message: string };
export type LabReport = { passed: number; failed: number; results: LabResult[]; commit: string; wasm: { escrow: string; shares: string; deal: string } };

const HEX64 = /^[0-9a-f]{64}$/;
const str = (x: unknown, max: number) => (typeof x === 'string' ? x.replace(/[\x00-\x1f\x7f]+/g, ' ').slice(0, max) : '');

/** Reads the report the CI sends (target/lab-report.final.json). Returns null for anything that is not exactly that shape. */
export function parseReport(x: unknown): LabReport | null {
  if (!isObj(x) || !Array.isArray(x.results) || x.results.length === 0 || x.results.length > 300) return null;
  const wasm = x.wasm;
  if (!isObj(wasm) || typeof wasm.escrow !== 'string' || typeof wasm.shares !== 'string' || typeof wasm.deal !== 'string' || !HEX64.test(wasm.escrow) || !HEX64.test(wasm.shares) || !HEX64.test(wasm.deal)) return null;
  if (typeof x.commit !== 'string' || !/^[0-9a-f]{40}$/.test(x.commit)) return null;
  const results: LabResult[] = [];
  for (const r of x.results) {
    if (!isObj(r) || typeof r.id !== 'string' || typeof r.ok !== 'boolean') return null;
    results.push({ id: str(r.id, 80), contract: str(r.contract, 20), severity: str(r.severity, 20), title: str(r.title, 200), ok: r.ok, message: str(r.message, 400) });
  }
  const failed = results.filter((r) => !r.ok).length;
  // the counts are computed here, never trusted from the sender
  return { passed: results.length - failed, failed, results, commit: x.commit, wasm: { escrow: wasm.escrow, shares: wasm.shares, deal: wasm.deal } };
}

export type Status = 'pass' | 'fail' | 'missing';
/** The last known status of each scenario of the catalog. "missing": the report does not mention it (it is newer than the report). */
export function statuses(cat: Scenario[], report: LabReport | null): Record<string, Status> {
  const by = new Map((report?.results ?? []).map((r) => [r.id, r.ok] as const));
  return Object.fromEntries(cat.map((s) => [s.id, by.has(s.id) ? (by.get(s.id) ? 'pass' : 'fail') : 'missing'])) as Record<string, Status>;
}

export type Verdict = {
  state: 'never' | 'failing' | 'incomplete' | 'passing';
  total: number; passing: number; criticalTotal: number; criticalPassing: number;
  failedIds: string[]; missingIds: string[];
};
/** Passing means: a report exists, and EVERY scenario of the current catalog is in it and passed. */
export function verdict(cat: Scenario[], report: LabReport | null): Verdict {
  const st = statuses(cat, report);
  const ids = (f: (s: Scenario) => boolean) => cat.filter(f);
  const failedIds = ids((s) => st[s.id] === 'fail').map((s) => s.id);
  const missingIds = ids((s) => st[s.id] === 'missing').map((s) => s.id);
  const crit = ids((s) => s.severity === 'critical');
  const v = {
    total: cat.length, passing: ids((s) => st[s.id] === 'pass').length,
    criticalTotal: crit.length, criticalPassing: crit.filter((s) => st[s.id] === 'pass').length,
    failedIds, missingIds,
  };
  if (!report) return { state: 'never', ...v };
  if (failedIds.length) return { state: 'failing', ...v };
  if (missingIds.length) return { state: 'incomplete', ...v };
  return { state: 'passing', ...v };
}

// ------------------------------------------------------------------------------------------------ the external audit record

export type AuditRecord = { auditor: string; reference: string; auditedAt: string; wasm: { escrow: string; shares: string; deal: string }; by: string; note: string };

/** The audit counts only for the exact wasm files the lab last tested: any change to the code makes the audit stale. */
export function auditCovers(audit: AuditRecord | null, report: LabReport | null): boolean {
  return !!audit && !!report && audit.wasm.escrow === report.wasm.escrow && audit.wasm.shares === report.wasm.shares && audit.wasm.deal === report.wasm.deal;
}

export function validateAudit(x: unknown): { ok: true; value: Omit<AuditRecord, 'by'> } | { ok: false; issues: Issue[] } {
  const issues: Issue[] = [];
  if (!isObj(x)) return { ok: false, issues: [{ code: 'not_object' }] };
  const auditor = str(x.auditor, 80).trim();
  const reference = str(x.reference, 200).trim();
  const note = str(x.note, 200).trim();
  const date = typeof x.auditedAt === 'string' ? x.auditedAt : '';
  const wasm = isObj(x.wasm) ? x.wasm : {};
  if (auditor.length < 2) issues.push({ code: 'audit_auditor' });
  if (reference.length < 4) issues.push({ code: 'audit_reference' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) issues.push({ code: 'audit_date' });
  if (typeof wasm.escrow !== 'string' || !HEX64.test(wasm.escrow)) issues.push({ code: 'audit_hash_escrow' });
  if (typeof wasm.shares !== 'string' || !HEX64.test(wasm.shares)) issues.push({ code: 'audit_hash_shares' });
  if (typeof wasm.deal !== 'string' || !HEX64.test(wasm.deal)) issues.push({ code: 'audit_hash_deal' });
  if (issues.length) return { ok: false, issues };
  return { ok: true, value: { auditor, reference, auditedAt: date, wasm: { escrow: String(wasm.escrow), shares: String(wasm.shares), deal: String(wasm.deal) }, note } };
}
