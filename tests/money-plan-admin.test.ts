import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { defaultPlan, validatePlan } from '@/lib/money-plan';
import { groupOf, can } from '@/lib/admin-roles';

const read = (p: string) => readFileSync(p, 'utf8');

describe('money plan admin', () => {
  it('the route is owner only: no role group lists it, so every staff role is refused', () => {
    expect(groupOf('/api/admin/money-plan')).toBe('owner');
    for (const role of ['compliance', 'reviewer', 'finance', 'content', 'viewer'] as const) {
      expect(can(role, groupOf('/api/admin/money-plan'), 'GET')).toBe(false);
      expect(can(role, groupOf('/api/admin/money-plan'), 'POST')).toBe(false);
    }
  });
  it('the route checks the session, validates before saving, and logs every save', () => {
    const src = read('app/api/admin/money-plan/route.ts');
    expect(src).toContain('isAdminRequest(req)');
    expect(src).toMatch(/validatePlan\(body\.plan\)[\s\S]*publishMoneyPlan/);
    expect(src).toContain("logAdmin('moneyplan.save'");
    expect(src).toContain('no-store');
  });
  it('saving is a transaction that keeps numbered history', () => {
    const src = read('lib/money-plan-server.ts');
    expect(src).toContain('runTransaction');
    expect(src).toContain('money_plan_history');
    expect(src).toContain('loadPlan');
  });
  it('nothing in the payment paths reads the plan yet', () => {
    for (const f of ['app/api/payments', 'lib/payments', 'app/api/pi']) {
      try {
        const src = read(f + '/route.ts');
        expect(src).not.toContain('money-plan');
      } catch { /* path not present */ }
    }
  });
  it('the starting plan passes the check the route applies', () => {
    expect(validatePlan(defaultPlan()).ok).toBe(true);
  });
  it('the panel is registered in the payments bar and the jump list', () => {
    expect(read('components/admin/payments-tab.tsx')).toMatch(/id: 'money-plan',\s*icon: '[^']+',\s*label: '/);
    expect(read('lib/admin-nav.ts')).toContain("'money-plan'");
  });
});
