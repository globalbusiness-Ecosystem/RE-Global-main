import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { hasPathLabel, pathKey, pathKeys, pathLabel, pathRisk } from '@/lib/audit-paths';
import { actionKeyOf, auditStats, filterAudit, riskOfRow, type AuditRow } from '@/lib/audit-view';
import { rowTitle } from '@/lib/audit-labels';

const row = (id: string, path: string, method = 'POST'): AuditRow => ({ id, action: 'admin.write', at: '2026-12-17T10:00:00Z', detail: { name: 'owner', role: 'owner', method, path } });

describe('naming a recorded change by its route', () => {
  it('finds the route, with or without the api prefix and a query', () => {
    expect(pathKey('/api/admin/contract-paused')).toBe('contract-paused');
    expect(pathKey('/api/admin/payouts/abc123?x=1')).toBe('payouts');
    expect(pathKey('api/admin/passkeys/register/verify')).toBe('passkeys/register');
    expect(pathKey('/api/admin/passkeys')).toBe('passkeys');
    expect(pathKey('/api/admin/nothing-here')).toBe(''); expect(pathKey(undefined)).toBe('');
  });
  it('names it in both languages and falls back to the raw route', () => {
    expect(pathLabel('/api/admin/contract-paused', 'ar')).toBe('إيقاف عقد الضمان');
    expect(pathLabel('/api/admin/contract-paused', 'en')).toBe('Escrow contract pause');
    expect(pathLabel('/api/admin/nothing-here', 'en')).toBe('nothing-here');
  });
  it('the contract, money, identity and security routes are sensitive; plain content is routine', () => {
    for (const p of ['contract-paused', 'contract-settings', 'escrow-config', 'deployed-contracts', 'payouts', 'distributions', 'kyc', 'pricing', 'platform-mode', 'admins', 'wallet-blocklist', 'revoke-sessions', 'project-contract']) expect(pathRisk(`/api/admin/${p}`), p).toBe('critical');
    for (const p of ['texts', 'branding', 'announcements', 'translate']) expect(pathRisk(`/api/admin/${p}`), p).toBe('info');
  });
});

describe('the log uses it', () => {
  const rows = [row('1', '/api/admin/contract-paused'), row('2', '/api/admin/texts'), row('3', '/api/admin/properties', 'DELETE')];
  it('rates a recorded change by what it changed, and counts it', () => {
    expect(rows.map(riskOfRow)).toEqual(['critical', 'info', 'important']);
    expect(auditStats(rows)).toMatchObject({ total: 3, critical: 1, important: 1 });
    expect(filterAudit(rows, { risk: 'critical', action: 'all', actor: 'all', q: '' }).map((r) => r.id)).toEqual(['1']);
  });
  it('tells recorded changes apart in the action filter and finds them by their readable name', () => {
    expect(rows.map(actionKeyOf)).toEqual(['admin.write:contract-paused', 'admin.write:texts', 'admin.write:properties']);
    expect(filterAudit(rows, { risk: 'all', action: 'admin.write:texts', actor: 'all', q: '' }).map((r) => r.id)).toEqual(['2']);
    expect(filterAudit(rows, { risk: 'all', action: 'all', actor: 'all', q: 'إيقاف عقد' }, undefined, (r) => rowTitle(r, 'ar')).map((r) => r.id)).toEqual(['1']);
  });
  it('titles the row with the change and the verb', () => {
    expect(rowTitle(rows[0], 'ar')).toBe('تعديل: إيقاف عقد الضمان');
    expect(rowTitle(rows[2], 'en')).toBe('Delete: Properties');
  });
});

describe('every admin route that writes is named', () => {
  const dirs: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(join(process.cwd(), d))) { const p = `${d}/${f}`; if (statSync(join(process.cwd(), p)).isDirectory()) walk(p); else if (f === 'route.ts') dirs.push(p); } };
  walk('app/api/admin');
  const writers = dirs.filter((p) => /export (async function|const) (POST|PUT|PATCH|DELETE)\b/.test(readFileSync(join(process.cwd(), p), 'utf8')));
  it('finds the writing routes and names each one (a new one without a name fails here)', () => {
    expect(writers.length).toBeGreaterThan(60);
    for (const p of writers) { const route = p.replace(/^app\//, '/').replace(/\/route\.ts$/, '').replace(/\[[^\]]+\]/g, 'x'); expect(hasPathLabel(route), route).toBe(true); }
  });
  it('every name is in both languages, and Arabic is Arabic', () => {
    for (const k of pathKeys()) { expect(pathLabel(`/api/admin/${k}`, 'en').length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(pathLabel(`/api/admin/${k}`, 'ar')), k).toBe(true); expect(/\p{Script=Arabic}/u.test(pathLabel(`/api/admin/${k}`, 'en')), k).toBe(false); }
  });
});
