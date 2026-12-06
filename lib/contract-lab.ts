import { verdict, type AuditRecord, type LabContract, type LabReport, type Scenario } from '@/lib/security-lab';
import type { DeployedContract } from '@/lib/deployed-contracts';

// One page per deployed contract in the security lab: what the lab proved about THIS contract's code, whether the code on the chain is the code
// that was tested and audited, and whether it is set up safely. Pure: no server code, no network, no key.

/** Which family of lab scenarios tests this kind of contract. The registry has none yet. */
export const labKindOf = (kind: DeployedContract['kind']): LabContract | null => (kind === 'deal' || kind === 'escrow' || kind === 'shares' ? kind : null);

export type CheckId = 'lab_run' | 'lab_pass' | 'hash_recorded' | 'hash_tested' | 'audit_covers' | 'threshold' | 'active';
export type CheckState = 'ok' | 'warn' | 'bad' | 'unknown' | 'na';
export type Check = { id: CheckId; state: CheckState };

export const kindScenarios = (cat: Scenario[], kind: DeployedContract['kind']): Scenario[] => {
  const k = labKindOf(kind);
  return k ? cat.filter((s) => s.contract === k) : [];
};

/** The checks behind "is this contract fit for real use". Nothing here moves money; it only reads what the lab and the owner recorded. */
export function contractChecks(entry: DeployedContract, report: LabReport | null, audit: AuditRecord | null, cat: Scenario[]): { checks: Check[]; ready: boolean } {
  const k = labKindOf(entry.kind);
  const mine = kindScenarios(cat, entry.kind);
  const checks: Check[] = [];
  // 1-2: the lab ran, and every scenario of this kind passes (the report must also be as new as the catalog)
  if (!k) { checks.push({ id: 'lab_run', state: 'na' }, { id: 'lab_pass', state: 'na' }); }
  else {
    checks.push({ id: 'lab_run', state: report ? 'ok' : 'bad' });
    const v = verdict(mine, report);
    checks.push({ id: 'lab_pass', state: v.state === 'passing' ? 'ok' : v.state === 'never' ? 'unknown' : 'bad' });
  }
  // 3-5: the code on the chain is the code that was tested and audited
  checks.push({ id: 'hash_recorded', state: entry.wasmHash ? 'ok' : 'warn' });
  if (!k) checks.push({ id: 'hash_tested', state: 'na' }, { id: 'audit_covers', state: 'na' });
  else {
    checks.push({ id: 'hash_tested', state: !entry.wasmHash || !report ? 'unknown' : report.wasm[k] === entry.wasmHash ? 'ok' : 'bad' });
    checks.push({ id: 'audit_covers', state: !entry.wasmHash || !audit ? 'unknown' : audit.wasm[k] === entry.wasmHash ? 'ok' : 'bad' });
  }
  // 6: the signers' setup (deal contracts only): at least 3 arbiters, a majority, and not every one of them required
  if (entry.kind !== 'deal') checks.push({ id: 'threshold', state: 'na' });
  else {
    const n = entry.arbiters.length; const th = entry.threshold;
    checks.push({ id: 'threshold', state: n >= 3 && th * 2 > n && th < n ? 'ok' : n >= 2 && th * 2 > n ? 'warn' : 'bad' });
  }
  // 7: not retired
  checks.push({ id: 'active', state: entry.status === 'retired' ? 'bad' : 'ok' });
  const ready = checks.every((c) => c.state === 'ok' || c.state === 'na');
  return { checks, ready };
}

/** One word for the list: ready, a problem, or still unproven. */
export function pageState(c: { checks: Check[]; ready: boolean }): 'ready' | 'problem' | 'unproven' {
  if (c.ready) return 'ready';
  return c.checks.some((x) => x.state === 'bad') ? 'problem' : 'unproven';
}
