// The view of the admin activity log: how risky an action is, who did it, filters, day groups and the numbers on top. Pure.

export type AuditRow = { id: string; action: string; detail: Record<string, unknown>; at: string | null };
export type Risk = 'critical' | 'important' | 'info';
export const RISKS: Risk[] = ['critical', 'important', 'info'];
export const PERIODS = [1, 7, 30, 90] as const;
export const PAGE = 50;

import { pathKey, pathRisk } from './audit-paths';

// First match wins. Critical: money, identity data, sign-in security, the contracts and the platform mode, blocking people.
const RULES: [string, Risk][] = [
  ['admin.write', 'info'],
  ['admin.login.', 'critical'], ['admin.account.', 'critical'], ['admin.passkey.', 'critical'], ['admin.totp.', 'critical'], ['admin.staffTotp.', 'critical'], ['admin.revoke', 'critical'], ['admin.backup', 'critical'],
  ['admin.login', 'important'],
  ['payout.', 'critical'], ['distribution.approve', 'critical'], ['shares.cancel', 'critical'], ['booking.cancel', 'important'],
  ['kyc.view-file', 'critical'], ['kyc.purge', 'critical'], ['kyc.approved', 'critical'], ['kyc.rejected', 'critical'], ['kyc.policy', 'critical'], ['kyc.fourEyes', 'critical'], ['kyc.retention', 'critical'], ['kyc.vault', 'critical'], ['kyc.hold', 'critical'], ['kyc.watchlist', 'critical'], ['kyc.', 'important'],
  ['user.ban', 'critical'], ['user.passkeys.reset', 'critical'], ['walletblock.', 'critical'],
  ['pricing.rate', 'critical'], ['market.fee', 'critical'], ['moneyplan.', 'critical'], ['platformmode.', 'critical'],
  ['escrowconfig.', 'critical'], ['deployedcontracts.', 'critical'], ['contracts.anchor', 'critical'], ['card-order.', 'critical'],
  ['partner.commission.', 'important'], ['partners.program', 'important'], ['partner.', 'important'],
  ['property.', 'important'], ['dealbinding.', 'important'], ['propertypath.', 'important'], ['drill.', 'important'], ['compliance.', 'important'],
  ['legal.save', 'important'], ['contract.terms', 'important'], ['user.unban', 'important'], ['market.listing.cancel', 'important'], ['booking.policy', 'important'], ['rewards.rules', 'important'], ['distribution.', 'important'],
];
export function riskOf(action: string): Risk {
  for (const [p, r] of RULES) if (action === p || (p.endsWith('.') || p.length < action.length) && action.startsWith(p)) return r;
  return 'info';
}

const text = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');

/** The person behind a row: for a recorded change it is the signed-in staff member; other rows may carry "by". */
export function actorOf(r: AuditRow): string {
  const d = r.detail ?? {};
  return (r.action === 'admin.write' ? text(d.name) || text(d.actor) : text(d.by) || text(d.actor)).slice(0, 60);
}

/** A recorded change (admin.write) is as risky as the route it went through; any other row by its action. */
export function riskOfRow(r: AuditRow): Risk {
  return r.action === 'admin.write' ? pathRisk(r.detail?.path) : riskOf(r.action);
}
/** What the action filter picks: a recorded change is told apart by its route, the rest by their action. */
export function actionKeyOf(r: AuditRow): string {
  return r.action === 'admin.write' ? `admin.write:${pathKey(r.detail?.path) || 'other'}` : r.action;
}

export const actorsOf = (rows: AuditRow[]): string[] => [...new Set(rows.map(actorOf).filter(Boolean))].sort((a, b) => a.localeCompare(b));

export type AuditFilter = { risk: string; action: string; actor: string; q: string };

/** `label` is the readable name of the action in the shown language, so a word typed in the search box finds it. */
export function filterAudit(rows: AuditRow[], f: AuditFilter, label: (action: string) => string = (a) => a, rowLabel?: (r: AuditRow) => string): AuditRow[] {
  const q = f.q.trim().toLowerCase().slice(0, 80);
  return rows.filter((r) =>
    (f.risk === 'all' || riskOfRow(r) === f.risk) &&
    (f.action === 'all' || actionKeyOf(r) === f.action) &&
    (f.actor === 'all' || actorOf(r) === f.actor) &&
    (!q || `${r.action} ${label(r.action)} ${rowLabel ? rowLabel(r) : ''} ${actorOf(r)} ${JSON.stringify(r.detail ?? {})}`.toLowerCase().includes(q)));
}

export type AuditStats = { total: number; critical: number; important: number; actors: number; signIns: number; failedSignIns: number };
export function auditStats(rows: AuditRow[]): AuditStats {
  return {
    total: rows.length,
    critical: rows.filter((r) => riskOfRow(r) === 'critical').length,
    important: rows.filter((r) => riskOfRow(r) === 'important').length,
    actors: actorsOf(rows).length,
    signIns: rows.filter((r) => r.action === 'admin.login').length,
    failedSignIns: rows.filter((r) => r.action === 'admin.login.badcode' || r.action === 'admin.login.suspended').length,
  };
}

/** The day (YYYY-MM-DD) of a moment in the viewer's own time zone, given its offset in minutes east of UTC. */
export function dayKey(iso: string | null, offsetMin: number): string {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t + offsetMin * 60000).toISOString().slice(0, 10) : '';
}

/** Rows (already newest first) cut into days, keeping the order. */
export function groupByDay(rows: AuditRow[], offsetMin: number): { day: string; rows: AuditRow[] }[] {
  const out: { day: string; rows: AuditRow[] }[] = [];
  for (const r of rows) {
    const day = dayKey(r.at, offsetMin);
    const last = out[out.length - 1];
    if (last && last.day === day) last.rows.push(r); else out.push({ day, rows: [r] });
  }
  return out;
}
