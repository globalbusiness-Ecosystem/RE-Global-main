import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { splitBottom, MAX_PRIMARY } from '@/lib/admin-bottom-nav';
import { tr } from '@/lib/admin-i18n';
import { TAB_ACCESS } from '@/lib/admin-roles';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const owner = ['dashboard', 'properties', 'payments', 'trust', 'escrow', 'users', 'content', 'admins'];

describe('the phone bottom bar', () => {
  it('shows only a few sections and puts the rest behind More', () => {
    const s = splitBottom(owner, 'dashboard');
    expect(s.primary).toEqual(owner.slice(0, MAX_PRIMARY));
    expect([...s.primary, ...s.more].sort()).toEqual([...owner].sort());
  });
  it('the open section is always on the bar, in the last place', () => {
    const s = splitBottom(owner, 'admins');
    expect(s.primary).toHaveLength(MAX_PRIMARY);
    expect(s.primary[MAX_PRIMARY - 1]).toBe('admins');
    expect(s.more).not.toContain('admins');
  });
  it('a role with few sections sees all of them and no More', () => {
    const roleTabs = TAB_ACCESS.compliance.filter((t) => t !== 'alerts');
    expect(splitBottom(roleTabs, 'dashboard')).toEqual({ primary: roleTabs, more: [] });
  });
  it('never repeats an id and ignores an unknown active one', () => {
    const s = splitBottom([...owner, 'payments'], 'nope');
    expect(new Set([...s.primary, ...s.more]).size).toBe(owner.length);
  });
});

describe('the bar in the page', () => {
  it('the page uses it, and the security link stays reachable', () => {
    expect(read('app/admin/page.tsx')).toContain('<BottomNav tabs={bottomTabs}');
    const c = read('components/admin/bottom-nav.tsx');
    expect(c).toContain('/admin/security');
    expect(c).toContain('aria-expanded');
    expect(c).toContain("e.key === 'Escape'");
    expect(c).toContain('md:hidden');
  });
  it('More and Close have names in both languages', () => {
    expect(tr('more', 'en')).toBe('More'); expect(tr('close', 'en')).toBe('Close');
    expect(/\p{Script=Arabic}/u.test(tr('more', 'ar'))).toBe(true);
  });
});
