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
const body = async () => (await GET(req())).json() as Promise<{ items: { id: string }[]; holdings: { id: string; own: boolean; uid?: string }[]; payouts: { id: string }[] }>;

beforeEach(() => {
  h.accounts = [{ uid: 'web_abc', username: 'web_abc' }, { uid: 'pi1', username: 'ann' }];
  h.store = {
    ownerships: { o1: { uid: 'pi1', propertyTitle: 'Villa' }, o2: { uid: 'web_abc', propertyTitle: 'Flat' }, o3: { uid: 'other', propertyTitle: 'Not mine' } },
    share_holdings: { s1: { uid: 'pi1', shares: 2, status: 'confirmed' }, s2: { uid: 'web_abc', shares: 1, status: 'confirmed' }, s3: { uid: 'other', shares: 9, status: 'confirmed' } },
    payouts: { p1: { uid: 'pi1', kind: 'refund', amount: 5, status: 'pending' }, p2: { uid: 'other', kind: 'refund', amount: 7, status: 'pending' } },
  };
});

describe('GET /api/my-properties across linked accounts', () => {
  it('shows what every linked account holds, and nothing of anyone else', async () => {
    const d = await body();
    expect(d.items.map((x) => x.id).sort()).toEqual(['o1', 'o2']);
    expect(d.holdings.map((x) => x.id).sort()).toEqual(['s1', 's2']);
    expect(d.payouts.map((x) => x.id)).toEqual(['p1']);
  });
  it('marks which holdings belong to the account that is signed in, and never leaks the uid', async () => {
    const d = await body();
    expect(Object.fromEntries(d.holdings.map((x) => [x.id, x.own]))).toEqual({ s1: false, s2: true });
    for (const x of d.holdings) expect(x.uid).toBeUndefined();
  });
  it('an account that is not linked sees only its own', async () => {
    h.accounts = [{ uid: 'web_abc', username: 'web_abc' }];
    const d = await body();
    expect(d.items.map((x) => x.id)).toEqual(['o2']);
    expect(d.holdings.map((x) => x.id)).toEqual(['s2']);
  });
  it('the signed-in uid is always included even if the link lookup returns nothing', async () => {
    h.accounts = [];
    expect((await body()).items.map((x) => x.id)).toEqual(['o2']);
  });
  it('the screen offers cancelling only for holdings of the signed-in account', () => {
    expect(readFileSync('components/my-properties.tsx', 'utf8')).toContain("h.own !== false && h.status === 'confirmed'");
  });
});
