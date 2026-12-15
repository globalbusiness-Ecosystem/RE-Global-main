import { CONTRACTS, SEVERITIES, type LabContract, type Scenario, type Severity, type Status } from '@/lib/security-lab';
import dealMut from '@/contracts/mutations/deal.json';
import sharesMut from '@/contracts/mutations/shares.json';
import escrowMut from '@/contracts/mutations/escrow.json';

// Pure numbers for the overview of the security lab. Nothing here runs a contract, holds a key or touches the network.

export type ContractStat = { contract: LabContract; total: number; pass: number; fail: number; missing: number; criticalTotal: number; criticalPass: number; pct: number };

export function contractStats(cat: Scenario[], st: Record<string, Status>): ContractStat[] {
  return CONTRACTS.map((contract) => {
    const mine = cat.filter((s) => s.contract === contract);
    const crit = mine.filter((s) => s.severity === 'critical');
    const pass = mine.filter((s) => st[s.id] === 'pass').length;
    const fail = mine.filter((s) => st[s.id] === 'fail').length;
    return {
      contract, total: mine.length, pass, fail, missing: mine.length - pass - fail,
      criticalTotal: crit.length, criticalPass: crit.filter((s) => st[s.id] === 'pass').length,
      pct: mine.length === 0 ? 0 : Math.floor((pass * 100) / mine.length),
    };
  });
}

export function severityCounts(cat: Scenario[]): Record<Severity, number> {
  const out = { critical: 0, high: 0, medium: 0, low: 0 } as Record<Severity, number>;
  for (const s of cat) if (s.severity in out) out[s.severity] += 1;
  return out;
}

export type Filters = { contract: string; status: string; severity: string; q: string };

export function filterScenarios(cat: Scenario[], st: Record<string, Status>, f: Filters): Scenario[] {
  const q = f.q.trim().toLowerCase().slice(0, 80);
  return cat.filter((s) =>
    (f.contract === 'all' || s.contract === f.contract) &&
    (f.status === 'all' || st[s.id] === f.status) &&
    (f.severity === 'all' || s.severity === f.severity) &&
    (q === '' || s.id.toLowerCase().includes(q) || s.title.toLowerCase().includes(q)));
}

// Injected bugs the monthly mutation test puts into each contract (contracts/mutations/*.json).
export type MutationStat = { contract: LabContract; total: number; critical: number };
export function mutationStats(): MutationStat[] {
  const sets: Record<LabContract, { severity: string }[]> = { deal: dealMut, shares: sharesMut, escrow: escrowMut };
  return CONTRACTS.map((contract) => ({ contract, total: sets[contract].length, critical: sets[contract].filter((m) => m.severity === 'critical').length }));
}

// Numbers follow the language of the admin screen; digits stay the plain 0-9 so hashes and counts read the same everywhere.
export const numLocale = (lang: string): string => (lang === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn');
export const fmtNum = (n: number, lang: string): string => new Intl.NumberFormat(numLocale(lang)).format(Number.isFinite(n) ? n : 0);
export const fmtPct = (n: number, lang: string): string => new Intl.NumberFormat(numLocale(lang), { style: 'percent', maximumFractionDigits: 0 }).format(Math.min(1, Math.max(0, (Number.isFinite(n) ? n : 0) / 100)));

export const shortHash = (h: string): string => (h.length > 16 ? `${h.slice(0, 8)}…${h.slice(-6)}` : h);

export { SEVERITIES };
