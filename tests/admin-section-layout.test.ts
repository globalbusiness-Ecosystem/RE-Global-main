import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NAV } from '@/lib/admin-nav';
import { GROUPS } from '@/lib/admin-i18n';
import { groupTabs } from '@/lib/sub-tabs';
import { ROLES, TAB_ACCESS, groupOf } from '@/lib/admin-roles';
import { TRUST_SECTIONS } from '@/lib/trust-sections';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const idsOf = (file: string) => [...read(file).matchAll(/id: '([a-z-]+)', icon: '[^']+', label: '[^']+'(?:, group: '([a-z]+)')?/g)].map((m) => ({ id: m[1], group: m[2] }));

describe('every section holds what belongs to it', () => {
  it('card orders live in Identity and compliance, with a group of their own beside identity', () => {
    const t = idsOf('components/admin/trust-tab.tsx');
    expect(t.map((x) => x.id)).toEqual(['kyc', 'card-orders', 'compliance']);
    expect(t.map((x) => x.group)).toEqual(['identity', 'identity', 'compliance']);
    expect(groupTabs(t.map((x) => ({ id: x.id, group: x.group }))).map((r) => r.group)).toEqual(['identity', 'compliance']);
  });
  it('the Pi rate (a finance setting) is in Payments, and Content keeps pages, look and rules in one run each', () => {
    expect(idsOf('components/admin/payments-tab.tsx').map((x) => x.id)).toContain('pricing');
    const c = idsOf('components/admin/content-tab.tsx');
    expect(c.map((x) => x.id)).toEqual(['banners', 'announcements', 'homefeatures', 'texts', 'about', 'partners', 'branding', 'legal', 'rewards']);
    expect(groupTabs(c.map((x) => ({ id: x.id, group: x.group }))).map((r) => r.group)).toEqual(['pages', 'brand', 'rules']);
    expect(read('components/admin/content-tab.tsx')).not.toContain('PricingSettings');
  });
  it('Properties keeps only the properties, the unit projects that make them, and how they are shown', () => {
    expect(idsOf('components/admin/properties-tab.tsx').map((x) => x.id)).toEqual(['list', 'projects', 'display']);
  });
  it('every group used by a bar has a name, and the jump list follows each bar order', () => {
    for (const f of ['trust', 'payments', 'content']) {
      const rows = idsOf(`components/admin/${f}-tab.tsx`);
      for (const r of rows) if (r.group) expect(Object.keys(GROUPS)).toContain(r.group);
      expect(NAV.filter((n) => n.storeKey === f).map((n) => n.sub), f).toEqual(rows.map((x) => x.id));
    }
    expect(NAV.filter((n) => n.storeKey === 'properties').map((n) => n.sub)).toEqual(['list', 'projects', 'display']);
  });
  it('a role opens only the card orders it can use: the server keeps them in the finance grant', () => {
    expect(groupOf('/api/admin/card-orders')).toBe('finance');
    expect(TRUST_SECTIONS.finance).toEqual(['card-orders']);
    expect(TRUST_SECTIONS.compliance).not.toContain('card-orders');
    expect(TRUST_SECTIONS.reviewer).not.toContain('card-orders');
    for (const r of ROLES) if (!TAB_ACCESS[r].includes('trust')) expect(TRUST_SECTIONS[r]).toEqual([]);
    expect(read('app/admin/page.tsx')).toContain('<TrustTab onUnauthorized={expired} role={role} />');
  });
  it('the card alerts open the new place', () => {
    const a = read('lib/attention-rules.ts');
    expect(a).not.toContain('المدفوعات ← طلبات البطاقة');
    expect(a).toContain('الهوية والامتثال ← طلبات البطاقة');
  });
});
