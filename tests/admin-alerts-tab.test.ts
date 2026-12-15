import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { groupTabs } from '@/lib/sub-tabs';
import { GROUPS, groupLabel, tabLabel } from '@/lib/admin-i18n';
import { TAB_ACCESS, ROLES } from '@/lib/admin-roles';
import { NAV } from '@/lib/admin-nav';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');

describe('groupTabs', () => {
  it('keeps the order and starts a new run when the group changes', () => {
    const t = [{ id: 'a', group: 'x' }, { id: 'b', group: 'x' }, { id: 'c', group: 'y' }, { id: 'd', group: 'x' }];
    expect(groupTabs(t).map((s) => [s.group, s.tabs.map((x) => x.id)])).toEqual([['x', ['a', 'b']], ['y', ['c']], ['x', ['d']]]);
  });
  it('tabs without a group make one unnamed run, and nothing gives nothing', () => {
    const plain: { id: string; group?: string }[] = [{ id: 'a' }, { id: 'b' }];
    expect(groupTabs(plain)).toEqual([{ group: undefined, tabs: plain }]);
    expect(groupTabs<{ group?: string }>([])).toEqual([]);
  });
});

describe('group names', () => {
  it('every group has both languages and the English one has no Arabic letters', () => {
    for (const [k, v] of Object.entries(GROUPS)) {
      expect(v.ar.length, k).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), k).toBe(false);
      expect(groupLabel(k, 'en')).toBe(v.en);
      expect(groupLabel(k, 'ar')).toBe(v.ar);
    }
    expect(groupLabel('unknown', 'en')).toBe('unknown');
  });
});

describe('payments sections are grouped and ordered', () => {
  const src = read('components/admin/payments-tab.tsx');
  const ids = [...src.matchAll(/id: '([a-z-]+)', icon: '[^']+', label: '[^']+', group: '([a-z]+)'/g)].map((m) => [m[1], m[2]]);
  it('all eleven sections are still there and each one names a known group', () => {
    expect(ids.map((x) => x[0]).sort()).toEqual(['bookings', 'card-orders', 'compliance', 'distributions', 'kyc', 'money-plan', 'partners', 'payments', 'payouts', 'policies', 'shares']);
    for (const [, g] of ids) expect(Object.keys(GROUPS)).toContain(g);
  });
  it('each group sits in one run (the bar draws a group once)', () => {
    const runs = groupTabs(ids.map(([id, group]) => ({ id, group })));
    expect(runs.map((r) => r.group)).toEqual(['money', 'trust', 'stays']);
  });
  it('the jump list follows the same order', () => {
    const order = NAV.filter((n) => n.storeKey === 'payments').map((n) => n.sub);
    expect(order).toEqual(ids.map((x) => x[0]));
  });
  it('the bar draws the group name and wraps without clipping on a laptop', () => {
    const s = read('components/admin/sub-tabs.tsx');
    expect(s).toContain('groupLabel(sec.group, lang)');
    expect(s).toContain('md:static md:flex-col md:overflow-visible');
    expect(s).toContain('md:flex-1 md:flex-wrap');
  });
});

describe('the Alerts tab', () => {
  it('is a sidebar tab right after Home, open to every role, with names in both languages', () => {
    const page = read('app/admin/page.tsx');
    expect(page.indexOf("id: 'alerts'")).toBeGreaterThan(page.indexOf("id: 'dashboard'"));
    expect(page.indexOf("id: 'alerts'")).toBeLessThan(page.indexOf("id: 'properties'"));
    for (const r of ROLES) expect(TAB_ACCESS[r], r).toContain('alerts');
    expect(tabLabel('alerts', 'en')).toBe('Alerts');
    expect(ARABIC.test(tabLabel('alerts', 'ar'))).toBe(true);
  });
  it('holds the attention list and the launch readiness on one shared tab bar', () => {
    const s = read('components/admin/alerts-tab.tsx');
    expect(s).toContain('storeKey="alerts"');
    expect(s).toContain('<AttentionPanel');
    expect(s).toContain('<ReadinessPanel');
  });
  it('the home page keeps only a one-line summary that opens the tab', () => {
    const d = read('components/admin/dashboard-tab.tsx');
    expect(d).not.toContain('<AttentionPanel');
    expect(d).not.toContain('<ReadinessPanel');
    expect(d).toContain("goto('alerts')");
  });
  it('the page shows a count on the tab, a bell on the phone, and keeps the phone bottom bar the same size', () => {
    const page = read('app/admin/page.tsx');
    expect(page).toContain("'/api/admin/attention'");
    expect(page).toContain("<AlertsTab onUnauthorized={expired} goto={go} />");
    expect(page).toContain("go('alerts')");
    expect(page).toContain("tabs.filter((t) => t.id !== 'alerts')");
    expect(page).toContain('{bottomTabs.map((t) => (');
  });
  it('the jump box lists the tab and both of its sections', () => {
    const keys = NAV.filter((n) => n.tab === 'alerts').map((n) => n.sub ?? 'tab');
    expect(keys).toEqual(['tab', 'attention', 'readiness']);
  });
});

describe('the two panels', () => {
  it('readiness has a score bar, one card per area, and shows what is open first', () => {
    const s = read('components/admin/readiness-panel.tsx');
    expect(s).toContain('role="progressbar"');
    expect(s).toContain('aria-valuenow={pct}');
    expect(s).toContain('[...open, ...done]');
    expect(s).toContain('md:grid-cols-2');
  });
  it('attention puts urgent items first and does not use left/right classes', () => {
    const s = read('components/admin/attention-panel.tsx');
    expect(s).toContain("items.filter((i) => i.level === 'bad'), ...items.filter((i) => i.level !== 'bad')");
    expect(s).toContain('text-start');
    expect(s).not.toContain('text-right');
    expect(read('components/admin/readiness-panel.tsx')).not.toMatch(/\bp[rl]-\d|text-right|text-left/);
  });
});
