import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { actorOf, actorsOf, auditStats, dayKey, filterAudit, groupByDay, riskOf, type AuditRow } from '@/lib/audit-view';
import { auditLabel, auditSummary, hasAuditLabel } from '@/lib/audit-labels';
import { AUDV } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const row = (id: string, action: string, detail: Record<string, unknown> = {}, at: string | null = '2026-12-17T10:00:00Z'): AuditRow => ({ id, action, detail, at });

describe('how risky an action is', () => {
  it('money, identity data, sign-in security, contracts and blocking are sensitive', () => {
    for (const a of ['payout.paid', 'distribution.approve', 'shares.cancel', 'kyc.view-file', 'kyc.purge', 'kyc.rejected', 'user.ban', 'walletblock.add', 'pricing.rate', 'platformmode.set', 'escrowconfig.contract', 'deployedcontracts.visibility', 'admin.account.delete', 'admin.login.badcode', 'admin.revoke', 'admin.totp.enabled', 'card-order.handed-over']) expect(riskOf(a), a).toBe('critical');
  });
  it('property and register work is important; plain content and recorded writes are routine', () => {
    for (const a of ['property.edit', 'compliance.request.update', 'legal.save', 'user.unban', 'admin.login', 'kyc.proposed', 'partner.approve']) expect(riskOf(a), a).toBe('important');
    for (const a of ['content.update', 'texts.save', 'display.tours', 'admin.write', 'some.unknown.thing']) expect(riskOf(a), a).toBe('info');
  });
});

describe('who, filters, numbers and days', () => {
  const rows = [
    row('1', 'admin.write', { name: 'Sara', actor: 's1', role: 'finance', method: 'POST', path: '/api/admin/payouts' }),
    row('2', 'payout.paid', { id: 'p9' }),
    row('3', 'kyc.rejected', { uid: 'u', by: 'Omar' }, '2026-12-16T23:30:00Z'),
    row('4', 'admin.login', {}, '2026-12-16T08:00:00Z'),
    row('5', 'admin.login.badcode', {}, '2026-12-16T07:00:00Z'),
  ];
  it('names the person from a recorded write or from "by"', () => {
    expect(actorOf(rows[0])).toBe('Sara'); expect(actorOf(rows[2])).toBe('Omar'); expect(actorOf(rows[1])).toBe('');
    expect(actorsOf(rows)).toEqual(['Omar', 'Sara']);
  });
  it('filters by importance, person, action and a word (also a word of the readable name)', () => {
    const f = { risk: 'all', action: 'all', actor: 'all', q: '' };
    expect(filterAudit(rows, { ...f, risk: 'critical' }).map((r) => r.id)).toEqual(['2', '3', '5']);
    expect(filterAudit(rows, { ...f, actor: 'Sara' }).map((r) => r.id)).toEqual(['1']);
    expect(filterAudit(rows, { ...f, action: 'admin.login' }).map((r) => r.id)).toEqual(['4']);
    expect(filterAudit(rows, { ...f, q: ' PAYOUTS ' }).map((r) => r.id)).toEqual(['1']);
    expect(filterAudit(rows, { ...f, q: 'مدفوع' }, (a) => auditLabel(a)).map((r) => r.id)).toEqual(['2']);
  });
  it('counts what matters on top', () => {
    expect(auditStats(rows)).toEqual({ total: 5, critical: 3, important: 1, actors: 2, signIns: 1, failedSignIns: 1 });
  });
  it('cuts the list into days in the viewer\'s own time zone, keeping the order', () => {
    expect(dayKey('2026-12-16T23:30:00Z', 120)).toBe('2026-12-17'); expect(dayKey('2026-12-16T23:30:00Z', 0)).toBe('2026-12-16'); expect(dayKey(null, 0)).toBe('');
    expect(groupByDay(rows, 120).map((g) => [g.day, g.rows.map((r) => r.id)])).toEqual([['2026-12-17', ['1', '2', '3']], ['2026-12-16', ['4', '5']]]);
  });
});

describe('every action the server records has a name in the log', () => {
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(join(process.cwd(), d))) { const p = `${d}/${f}`; if (statSync(join(process.cwd(), p)).isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) files.push(p); } };
  walk('app'); walk('lib');
  const actions = new Set<string>();
  for (const f of files) for (const m of read(f).matchAll(/logAdmin\(\s*'([^']+)'/g)) actions.add(m[1]);
  it('finds the calls and names each in both languages (a new action without a label fails here)', () => {
    expect(actions.size).toBeGreaterThan(70);
    for (const a of actions) { expect(hasAuditLabel(a), a).toBe(true); expect(auditLabel(a, 'en'), a).not.toBe(a); expect(auditLabel(a, 'ar'), a).not.toBe(a); }
  });
  it('a family with a variable last word is named too', () => {
    expect(auditLabel('admin.account.suspend', 'en')).toBe('Staff account: suspend');
    expect(auditLabel('partner.commission.pay', 'ar')).toBe('عمولة شريك: pay');
    expect(hasAuditLabel('totally.unknown')).toBe(false);
  });
  it('a recorded write shows the person, the role and the route, without the api prefix', () => {
    expect(auditSummary('admin.write', { name: 'Sara', actor: 's1', role: 'finance', method: 'POST', path: '/api/admin/payouts' }, 'en')).toBe('Sara (finance) · POST payouts');
  });
});

describe('the screen and the route', () => {
  it('the route reads a period and a limit, bounded, and says when it cut', () => {
    const r = read('app/api/admin/audit/route.ts');
    for (const s of ['Math.min(90', 'Math.min(1000', "where('at', '>='", 'truncated', 'isAdminRequest']) expect(r, s).toContain(s);
    expect(r).not.toMatch(/\.(set|add|update|delete)\(/);
  });
  it('the screen only reads, shows the importance as a word (not only a colour) and exports what is on screen', () => {
    const c = read('components/admin/activity-log.tsx');
    expect(c).not.toMatch(/method: '(POST|PUT|PATCH|DELETE)'|stellar|secret/i);
    expect(c).toContain("a(`risk_${rk}` as Key)"); expect(c).toContain('filtered.map((r) =>');
    expect(c).toContain('<LoadState error={error} retry={load} />');
    for (const m of c.matchAll(/\ba\('([A-Za-z_0-9]+)'/g)) expect(m[1] in AUDV, m[1]).toBe(true);
    for (const [k, v] of Object.entries(AUDV)) { expect(v.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(v.en), k).toBe(false); }
  });
});
