import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NAV } from '@/lib/admin-nav';
import { TAB_ACCESS, ROLES } from '@/lib/admin-roles';
import { tabLabel, subLabel } from '@/lib/admin-i18n';
import { buildAttention } from '@/lib/attention-rules';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('identity and compliance is a section of its own', () => {
  it('is a sidebar tab right after Payments, named in both languages', () => {
    const page = read('app/admin/page.tsx');
    expect(page).toContain("{ id: 'trust', icon: '🪪', label: 'الهوية والامتثال' }");
    expect(page.indexOf("id: 'payments', icon")).toBeLessThan(page.indexOf("id: 'trust', icon"));
    expect(page).toContain("tab === 'trust'");
    expect(tabLabel('trust', 'en')).toBe('Identity and compliance');
    expect(/\p{Script=Arabic}/u.test(tabLabel('trust', 'ar'))).toBe(true);
  });
  it('holds the identity and compliance screens, and Payments no longer does', () => {
    const t = read('components/admin/trust-tab.tsx');
    expect(t).toContain('storeKey="trust"');
    expect(t).toContain('KycPanel'); expect(t).toContain('CompliancePanel');
    const p = read('components/admin/payments-tab.tsx');
    expect(p).not.toContain('KycPanel'); expect(p).not.toContain('CompliancePanel');
  });
  it('the jump list sends identity and compliance to the new section', () => {
    expect(NAV.filter((n) => n.storeKey === 'trust').map((n) => n.sub)).toEqual(['kyc', 'card-orders', 'compliance']);
    expect(NAV.some((n) => n.storeKey === 'payments' && (n.sub === 'kyc' || n.sub === 'compliance'))).toBe(false);
    expect(NAV.some((n) => n.tab === 'trust' && !n.storeKey)).toBe(true);
    expect(subLabel('trust', 'compliance', 'en', 'x')).toBe('Compliance register');
  });
  it('the roles that review identity open this section; finance opens it for the card orders only; the rest do not', () => {
    expect(TAB_ACCESS.owner).toContain('trust');
    expect(TAB_ACCESS.compliance).toContain('trust');
    expect(TAB_ACCESS.reviewer).toContain('trust');
    expect(TAB_ACCESS.finance).toContain('trust');
    for (const r of ROLES) if (!['owner', 'compliance', 'reviewer', 'finance'].includes(r)) expect(TAB_ACCESS[r]).not.toContain('trust');
  });
  it('alerts about identity and compliance open the new section', () => {
    const base = { env: { PI_API_KEY: true, PI_ISSUER_SECRET_KEY: true, PI_ISSUER_PUBLIC_KEY: true, ADMIN_SESSION_SECRET: true }, usdProperties: 0, piRateSet: false, pendingPayouts: { count: 0, amount: 0 }, review: { bookings: 0, holdings: 0, transfers: 0 } };
    const items = buildAttention({ ...base, kycPending: 2, complianceLate: 1 } as unknown as Parameters<typeof buildAttention>[0]);
    for (const id of ['kyc-pending', 'compliance-late']) expect(items.find((x) => x.id === id)?.tab).toBe('trust');
    for (const x of items.filter((i) => i.id === 'kyc-pending' || i.id.startsWith('compliance'))) expect(x.text).not.toContain('المدفوعات ←');
  });
  it('every section bar shows where you are (group › tab)', () => {
    const s = read('components/admin/sub-tabs.tsx');
    expect(s).toContain('›');
    expect(s).toContain('subLabel(storeKey, current.id, lang, current.label)');
  });
});
