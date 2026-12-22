import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parsePayout, payoutPath, readPayout } from '@/lib/partner-payout';
import { PARTNER_TEXT } from '@/lib/partners-i18n';

const src = (p: string) => readFileSync(p, 'utf8');

describe('partner payout', () => {
  it('a web account is on the web path, anything else on the Pi path', () => {
    expect(payoutPath('web_abc123')).toBe('web');
    expect(payoutPath('pi-uid-1')).toBe('pi');
    expect(payoutPath(undefined)).toBe('pi');
    expect(payoutPath('web_')).toBe('pi');
  });
  it('Pi partners are paid in Pi, details optional', () => {
    expect(parsePayout('pi', {})).toEqual({ method: 'pi', details: '' });
    expect(parsePayout('pi', { method: 'pi', details: ' GABC  note ' })).toEqual({ method: 'pi', details: 'GABC note' });
    expect(parsePayout('pi', { method: 'bank', details: 'x' })).toBeNull();
  });
  it('web partners need a known method and real details', () => {
    expect(parsePayout('web', { method: 'bank', details: 'IBAN EG12 3456' })).toEqual({ method: 'bank', details: 'IBAN EG12 3456' });
    expect(parsePayout('web', { method: 'pi', details: 'GABCDEF' })).toBeNull();
    expect(parsePayout('web', { method: 'bank', details: 'abc' })).toBeNull();
    expect(parsePayout('web', { method: 'wallet', details: 'a'.repeat(201) })).toBeNull();
    expect(parsePayout('web', { method: 'wallet', details: 'a\u0000bcd' })).toBeNull();
    expect(parsePayout('web', null)).toBeNull();
  });
  it('a bad stored value reads as nothing', () => {
    expect(readPayout({ method: 'crypto', details: 'x' })).toBeNull();
    expect(readPayout('junk')).toBeNull();
    expect(readPayout({ method: 'bank', details: 'IBAN' })).toEqual({ method: 'bank', details: 'IBAN' });
  });
  it('the details never reach a public screen or the audit log', () => {
    expect(src('lib/partners-server.ts')).toMatch(/function publicProfile[\s\S]*?\n}/);
    const pub = /export function publicProfile[\s\S]*?\n}/.exec(src('lib/partners-server.ts'))![0];
    expect(pub).not.toContain('payout');
    expect(src('lib/partners-server.ts')).not.toMatch(/partnerDirectory[\s\S]*payout/);
    expect(src('app/api/partners/payout/route.ts')).not.toContain('logAdmin');
  });
  it('only an approved partner can save, and the route is rate limited', () => {
    const r = src('app/api/partners/payout/route.ts');
    expect(r).toContain("p.status !== 'approved'");
    expect(r).toContain('rateLimited(');
  });
  it('all texts exist in the seven languages', () => {
    for (const k of ['payoutTitle', 'payoutPiNote', 'payoutWebNote', 'payoutMethod', 'payout_bank', 'payout_wallet', 'payout_other', 'payoutDetails', 'payoutPiDetails', 'payoutSave', 'payoutSaved', 'payoutError'] as const) {
      for (const l of ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh'] as const) expect(PARTNER_TEXT[k][l].length, `${k}.${l}`).toBeGreaterThan(1);
    }
  });
});
