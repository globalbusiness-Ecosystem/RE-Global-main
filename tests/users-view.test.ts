import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { filterUsers, initials, userCounts, type UserRow } from '@/lib/users-view';

const rows: UserRow[] = [
  { username: 'sara', email: 'sara@x.com', emailVerified: true, contracts: 2, spent: 40, lastActivity: '2026-12-10T10:00:00Z' },
  { username: 'omar', email: 'omar@y.com', banned: true, lastActivity: '2026-12-12T10:00:00Z' },
  { username: 'adel', contracts: 1, lastActivity: null },
  { username: 'zed', emailVerified: true, lastActivity: '2026-12-12T10:00:00Z' },
];

describe('users list helpers', () => {
  it('counts each filter', () => { expect(userCounts(rows)).toEqual({ all: 4, buyers: 2, verified: 2, banned: 1 }); });
  it('sorts the latest activity first, then by name; nobody is lost', () => {
    expect(filterUsers(rows, { filter: 'all', q: '' }).map((u) => u.username)).toEqual(['omar', 'zed', 'sara', 'adel']);
  });
  it('filters by chip and by name or e-mail', () => {
    expect(filterUsers(rows, { filter: 'banned', q: '' }).map((u) => u.username)).toEqual(['omar']);
    expect(filterUsers(rows, { filter: 'buyers', q: '' }).map((u) => u.username)).toEqual(['sara', 'adel']);
    expect(filterUsers(rows, { filter: 'all', q: ' Y.COM ' }).map((u) => u.username)).toEqual(['omar']);
    expect(filterUsers(rows, { filter: 'verified', q: 'zz' })).toEqual([]);
  });
  it('the round mark shows one or two letters', () => {
    expect(initials('sara')).toBe('SA'); expect(initials('@omar.ali')).toBe('OA'); expect(initials('')).toBe('?');
  });
  it('the tab uses them and still bans through the same route, with the admin dialog instead of a browser box', () => {
    const c = readFileSync(join(process.cwd(), 'components/admin/users-tab.tsx'), 'utf8');
    expect(c).toContain('filterUsers'); expect(c).toContain("'/api/admin/users'"); expect(c).toContain('fb.confirm'); expect(c).toContain('reasonLabel'); expect(c).not.toMatch(/(?<![\w.])(?:window\.)?(prompt|confirm|alert)\(/);
    expect(c).not.toMatch(/stellar|secret/i);
  });
});
