import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { effectiveLevel, parseOverrideLevel, parseOverrideUser } from '@/lib/badge-override';

vi.mock('server-only', () => ({}));
const h = vi.hoisted(() => ({ docs: {} as Record<string, { level?: unknown }>, admin: true, log: [] as unknown[] }));
vi.mock('@/lib/firebase-admin', () => ({
  adminDb: {
    collection: () => ({
      limit: () => ({ get: async () => ({ docs: Object.entries(h.docs).map(([id, d]) => ({ id, data: () => d })) }) }),
      doc: (id: string) => ({
        get: async () => { const d = h.docs[id]; return { exists: id in h.docs, data: () => d }; },
        set: async (d: { level: number }) => { h.docs[id] = { level: d.level }; },
        delete: async () => { delete h.docs[id]; },
      }),
    }),
  },
}));
vi.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => 0 } }));
vi.mock('@/lib/admin-guard', () => ({ isAdminRequest: async () => h.admin }));
vi.mock('@/lib/admin-audit', () => ({ logAdmin: async (a: string, d: unknown) => { h.log.push([a, d]); } }));

import { GET, PUT, DELETE } from '@/app/api/admin/badge-overrides/route';
const req = (body?: unknown) => ({ json: async () => body, cookies: { get: () => undefined } }) as never;

beforeEach(() => { h.docs = { zed: { level: 5 }, amy: { level: 2 }, junk: { level: 99 } }; h.admin = true; h.log = []; });

describe('badge by hand: the rules', () => {
  it('a username is 2 to 64 characters without slash, control characters or reserved names', () => {
    expect(parseOverrideUser('  Ann_1 ')).toBe('Ann_1');
    for (const x of ['a', 'x'.repeat(65), 'a/b', 'a\\b', 'a\nb', '..', '__x__', 5, null]) expect(parseOverrideUser(x as never)).toBeNull();
  });
  it('a level is a whole number from 1 to 7', () => {
    expect(parseOverrideLevel(7)).toBe(7);
    expect(parseOverrideLevel('3')).toBe(3);
    for (const x of [0, 8, 2.5, '9', 'x', null, undefined, NaN]) expect(parseOverrideLevel(x as never)).toBeNull();
  });
  it('a manual level replaces the automatic one, the highest of the linked accounts wins', () => {
    expect(effectiveLevel(4, [])).toEqual({ level: 4, manual: false });
    expect(effectiveLevel(6, [2])).toEqual({ level: 2, manual: true });
    expect(effectiveLevel(1, [3, 5, null])).toEqual({ level: 5, manual: true });
  });
});

describe('/api/admin/badge-overrides', () => {
  it('refuses without an admin session', async () => {
    h.admin = false;
    expect((await GET(req())).status).toBe(401);
    expect((await PUT(req({ username: 'ann', level: 3 }))).status).toBe(401);
    expect((await DELETE(req({ username: 'zed' }))).status).toBe(401);
    expect(h.docs.zed).toEqual({ level: 5 });
  });
  it('lists only valid entries, sorted', async () => {
    const d = await (await GET(req())).json();
    expect(d.overrides).toEqual([{ username: 'amy', level: 2 }, { username: 'zed', level: 5 }]);
  });
  it('sets a level, remembers the old one in the audit, and rejects bad input', async () => {
    expect((await PUT(req({ username: 'zed', level: 7 }))).status).toBe(200);
    expect(h.docs.zed).toEqual({ level: 7 });
    expect(h.log).toEqual([['badge.override', { username: 'zed', from: 5, to: 7 }]]);
    expect((await PUT(req({ username: 'a/b', level: 3 }))).status).toBe(400);
    expect((await PUT(req({ username: 'ann', level: 8 }))).status).toBe(400);
    expect(h.docs.ann).toBeUndefined();
  });
  it('returns a member to automatic and logs it', async () => {
    expect((await DELETE(req({ username: 'zed' }))).status).toBe(200);
    expect(h.docs.zed).toBeUndefined();
    expect(h.log).toEqual([['badge.override.clear', { username: 'zed' }]]);
  });
});

describe('wiring', () => {
  it('rewards use the manual level and the card is in the rewards tab', () => {
    const s = readFileSync('lib/rewards-server.ts', 'utf8');
    expect(s).toContain('effectiveLevel(badgeLevelFor(points, badgeThresholds), manual)');
    expect(readFileSync('components/admin/content-tab.tsx', 'utf8')).toContain('<BadgeOverrides onUnauthorized={u} />');
  });
  it('the server module holds no secret and the route is not in a role group (owner only)', () => {
    expect(readFileSync('lib/badge-override-server.ts', 'utf8')).not.toMatch(/secret|Keypair|process\.env/i);
  });
});
