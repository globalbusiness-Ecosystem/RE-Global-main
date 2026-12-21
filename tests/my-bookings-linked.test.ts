import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('server-only', () => ({}));
type Doc = Record<string, unknown>;
const h = vi.hoisted(() => ({ store: {} as Record<string, Record<string, Doc>>, accounts: [] as { uid: string; username: string }[] }));
vi.mock('@/lib/firebase-admin', () => ({
  adminDb: {
    collection: (name: string) => ({
      where: (field: string, _op: string, value: unknown) => ({
        get: async () => ({ docs: Object.entries(h.store[name] ?? {}).filter(([, d]) => d[field] === value).map(([id, d]) => ({ id, data: () => d })) }),
      }),
    }),
  },
}));
vi.mock('@/lib/pi-auth', () => ({ AuthError: class extends Error { status = 401; }, verifyPiAccessToken: async () => ({ uid: 'web_abc', username: 'web_abc' }) }));
vi.mock('@/lib/rate-guard', () => ({ rateLimited: async () => null }));
vi.mock('@/lib/person-store', () => ({ personAccounts: async () => h.accounts }));

import { GET } from '@/app/api/my-properties/route';
const req = () => ({ headers: new Headers({ authorization: 'Bearer t' }) }) as never;
type B = { id: string; own: boolean; reviewed: boolean; hostReply: string; uid?: string };
const body = async () => (await GET(req())).json() as Promise<{ bookings: B[] }>;

beforeEach(() => {
  h.accounts = [{ uid: 'web_abc', username: 'web_abc' }, { uid: 'pi1', username: 'ann' }];
  h.store = {
    bookings: {
      b1: { uid: 'pi1', start: '2026-03-01', end: '2026-03-03', status: 'confirmed' },
      b2: { uid: 'web_abc', start: '2026-02-01', end: '2026-02-03', status: 'confirmed' },
      b3: { uid: 'other', start: '2026-04-01', end: '2026-04-03', status: 'confirmed' },
    },
    stay_reviews: { b1: { uid: 'pi1', rating: 5, reply: 'Welcome back!' }, b3: { uid: 'other', rating: 1, reply: 'not yours' } },
  };
});

describe('bookings across linked accounts', () => {
  it('lists the bookings of every linked account, newest stay first, and none of anyone else', async () => {
    const d = await body();
    expect(d.bookings.map((x) => x.id)).toEqual(['b1', 'b2']);
  });
  it('marks own bookings, keeps the review state of a linked account, never leaks the uid', async () => {
    const d = await body();
    expect(Object.fromEntries(d.bookings.map((x) => [x.id, x.own]))).toEqual({ b1: false, b2: true });
    const b1 = d.bookings.find((x) => x.id === 'b1')!;
    expect(b1.reviewed).toBe(true);
    expect(b1.hostReply).toBe('Welcome back!');
    for (const x of d.bookings) expect(x.uid).toBeUndefined();
  });
  it('the list offers review, request, receipt and cancel only for own bookings', () => {
    const s = readFileSync('components/my-bookings-list.tsx', 'utf8');
    expect((s.match(/b\.own !== false && /g) ?? []).length).toBe(4);
  });
});
