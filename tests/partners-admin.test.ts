import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { PARTNER_ROLES, PARTNER_STATUSES, COMMISSION_STATUSES } from '@/lib/partners';
import { PARTNER_STATUS_TONE, COMMISSION_STATUS_TONE } from '@/components/admin/partner-labels';
import { PARTNERS } from '@/lib/admin-panels-i18n';

const src = (p: string) => readFileSync(p, 'utf8');

describe('partner admin panels', () => {
  it('every role and status has a label in both languages and a badge color', () => {
    for (const r of PARTNER_ROLES) expect(PARTNERS[`role_${r}` as keyof typeof PARTNERS], r).toBeTruthy();
    for (const s of PARTNER_STATUSES) { expect(PARTNERS[`pstatus_${s}` as keyof typeof PARTNERS], s).toBeTruthy(); expect(PARTNER_STATUS_TONE[s]).toBeTruthy(); }
    for (const s of COMMISSION_STATUSES) { expect(PARTNERS[`cstatus_${s}` as keyof typeof PARTNERS], s).toBeTruthy(); expect(COMMISSION_STATUS_TONE[s]).toBeTruthy(); }
  });
  it('they sit in the partners section of the admin panel, not under payments', () => {
    const s = src('components/admin/partners-tab.tsx');
    expect(src('components/admin/payments-tab.tsx')).not.toContain('Partner');
    for (const c of ['PartnerApplicationsPanel', 'PartnerProgramSettings', 'PartnerCommissionsPanel']) expect(s, c).toContain(`<${c} onUnauthorized`);
  });
  it('the review buttons offer only the steps the server allows', () => {
    const panel = src('components/admin/partner-applications-panel.tsx');
    const route = src('app/api/admin/partners/route.ts');
    // server: approve from pending/rejected, reject from pending, suspend from approved, reinstate from suspended
    expect(route).toMatch(/approve: \{ from: \['pending', 'rejected'\]/);
    expect(route).toMatch(/reject: \{ from: \['pending'\]/);
    expect(route).toMatch(/suspend: \{ from: \['approved'\]/);
    expect(route).toMatch(/reinstate: \{ from: \['suspended'\]/);
    expect(panel).toMatch(/pending: \[\{ action: 'approve'.*\{ action: 'reject'/);
    expect(panel).toMatch(/rejected: \[\{ action: 'approve'/);
    expect(panel).toMatch(/approved: \[\{ action: 'suspend'/);
    expect(panel).toMatch(/suspended: \[\{ action: 'reinstate'/);
  });
  it('a rejection needs a reason, an approval asks for confirmation', () => {
    const s = src('components/admin/partner-applications-panel.tsx');
    expect(s).toContain("note: 'required'");
    expect(s).toContain('fb.confirm(');
    expect(s).toContain("requireReason: s.note === 'required'");
    expect(s).not.toContain('window.');
  });
  it('the panels call the three admin routes', () => {
    expect(src('components/admin/partner-applications-panel.tsx')).toContain('/api/admin/partners');
    expect(src('components/admin/partner-program-settings.tsx')).toContain('/api/admin/partner-program');
    expect(src('components/admin/partner-commissions-panel.tsx')).toContain('/api/admin/partner-commissions');
  });
  it('rates are limited to the same maximum as the server and every field is labelled', () => {
    const s = src('components/admin/partner-program-settings.tsx');
    expect(s).toContain('RATE_MAX');
    expect(s).toContain("aria-label={t('rateAria'");
    expect(s).toContain("aria-label={t('enabledAria')}");
    const lib = src('lib/admin-panels-i18n.ts');
    expect(lib).toContain('نسبة عمولة {role}');
    expect(lib).toContain('تشغيل برنامج العمولات');
  });
  it('paying or cancelling a commission asks first, and only a line still owed shows the buttons', () => {
    const s = src('components/admin/partner-commissions-panel.tsx');
    expect(s).toContain('fb.confirm(');
    expect(s).toContain("requireReason: action === 'void'");
    expect(s).not.toContain('window.');
    expect(s).toContain("r.status === 'accrued' &&");
  });
  it('a website from an applicant is only opened safely', () => {
    expect(src('components/admin/partner-applications-panel.tsx')).toContain('noopener noreferrer nofollow');
  });
});
