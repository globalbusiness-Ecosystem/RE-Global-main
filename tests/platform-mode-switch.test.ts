import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CONFIRM_WORD, MODES, effectiveMode, planSwitch, type PlatformMode } from '@/lib/platform-mode';
import { groupOf, can } from '@/lib/admin-roles';

const read = (p: string) => readFileSync(p, 'utf8');
const ok = { blocking: 0, ack: true, confirm: CONFIRM_WORD };

describe('effectiveMode: the lower of the two keys', () => {
  it('never exceeds the Vercel ceiling or the chosen mode', () => {
    for (const c of MODES) for (const x of MODES) {
      const e = effectiveMode(c, x);
      expect(MODES.indexOf(e)).toBeLessThanOrEqual(MODES.indexOf(c));
      expect(MODES.indexOf(e)).toBeLessThanOrEqual(MODES.indexOf(x));
    }
    expect(effectiveMode('SANDBOX', 'LIVE')).toBe('SANDBOX');
    expect(effectiveMode('LIVE', 'SANDBOX')).toBe('SANDBOX');
    expect(effectiveMode('LIVE', 'SOFT_LAUNCH')).toBe('SOFT_LAUNCH');
  });
});

describe('planSwitch', () => {
  const sw = (over: Partial<Parameters<typeof planSwitch>[0]>) => planSwitch({ ceiling: 'LIVE', chosen: 'SANDBOX', target: 'SOFT_LAUNCH', ...ok, ...over });
  it('opens real money only with everything in place', () => {
    expect(sw({})).toEqual({ ok: true, target: 'SOFT_LAUNCH', up: true });
  });
  it('each missing key is its own reason', () => {
    expect(sw({ ceiling: 'SANDBOX' })).toEqual({ ok: false, reasons: ['above_ceiling'] });
    expect(sw({ ceiling: 'SOFT_LAUNCH', target: 'LIVE' })).toEqual({ ok: false, reasons: ['above_ceiling'] });
    expect(sw({ blocking: 2 })).toEqual({ ok: false, reasons: ['not_ready'] });
    expect(sw({ ack: false })).toEqual({ ok: false, reasons: ['no_ack'] });
    expect(sw({ ack: 'true' })).toEqual({ ok: false, reasons: ['no_ack'] });
    expect(sw({ confirm: 'real money' })).toEqual({ ok: false, reasons: ['not_confirmed'] });
    expect(sw({ confirm: undefined, ack: undefined, blocking: 1, ceiling: 'SANDBOX' })).toEqual({ ok: false, reasons: ['above_ceiling', 'not_ready', 'no_ack', 'not_confirmed'] });
  });
  it('going down is always allowed, even with nothing confirmed and a broken list', () => {
    expect(planSwitch({ ceiling: 'SANDBOX', chosen: 'LIVE', target: 'SANDBOX', blocking: 9, ack: false, confirm: '' })).toEqual({ ok: true, target: 'SANDBOX', up: false });
    expect(planSwitch({ ceiling: 'LIVE', chosen: 'LIVE', target: 'SOFT_LAUNCH', blocking: 9, ack: false, confirm: '' })).toEqual({ ok: true, target: 'SOFT_LAUNCH', up: false });
  });
  it('refuses unknown modes and the mode already chosen', () => {
    for (const t of [undefined, null, '', 'live', 'PROD', 1, {}]) expect(sw({ target: t }), String(t)).toEqual({ ok: false, reasons: ['invalid'] });
    expect(sw({ target: 'SANDBOX' })).toEqual({ ok: false, reasons: ['same_mode'] });
  });
  it('every upward step needs the same checks (SOFT_LAUNCH to LIVE too)', () => {
    const t: PlatformMode = 'LIVE';
    expect(planSwitch({ ceiling: 'LIVE', chosen: 'SOFT_LAUNCH', target: t, blocking: 1, ack: true, confirm: CONFIRM_WORD })).toEqual({ ok: false, reasons: ['not_ready'] });
  });
});

describe('the button in the code', () => {
  it('the route is owner only, checks the session, and logs every switch', () => {
    expect(groupOf('/api/admin/platform-mode')).toBe('owner');
    for (const role of ['compliance', 'reviewer', 'finance', 'content', 'viewer'] as const) expect(can(role, groupOf('/api/admin/platform-mode'), 'POST')).toBe(false);
    const src = read('app/api/admin/platform-mode/route.ts');
    expect(src).toContain('isAdminRequest(req)');
    expect(src.indexOf('planSwitch(')).toBeLessThan(src.indexOf('setChosenMode('));
    expect(src).toContain("logAdmin('platformmode.set'");
    expect(src).toContain('state.ceiling');
  });
  it('an unreadable saved mode means SANDBOX', () => {
    const src = read('lib/platform-mode-server.ts');
    expect(src).toMatch(/catch \{\s*return \{ ceiling, chosen: 'SANDBOX', effective: 'SANDBOX'/);
    expect(src).toContain("v === 'SOFT_LAUNCH' || v === 'LIVE' ? v : 'SANDBOX'");
    expect(src).toContain('runTransaction');
  });
  it('what pays real money asks the mode in force, not the environment alone', () => {
    expect(read('lib/distribution-server.ts')).toContain('getEffectiveMode()');
    expect(read('lib/admin-readiness.ts')).toContain('getEffectiveMode()');
    expect(read('app/api/admin/money-plan/route.ts')).not.toContain('platformMode()');
  });
  it('the panel sits in the readiness tab', () => {
    expect(read('components/admin/alerts-tab.tsx')).toContain('PlatformModePanel');
  });
});
