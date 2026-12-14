import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { Timestamp } from 'firebase-admin/firestore';

type Doc = Record<string, unknown>;
const store: Record<string, Record<string, Doc>> = {};
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 13, 12, 0, 0);

// A small in-memory Firestore: documents, equality queries, and transactions that write at the end.
const query = (name: string, conds: [string, unknown][] = []) => ({
  where: (f: string, _op: string, v: unknown) => query(name, [...conds, [f, v]]),
  _q: { name, conds },
});
const run = (q: { name: string; conds: [string, unknown][] }) => ({
  docs: Object.entries(store[q.name] ?? {}).filter(([, d]) => q.conds.every(([f, v]) => d[f] === v)).map(([id, d]) => ({ id, data: () => d })),
});
const docRef = (name: string, id: string) => ({ name, id, get: async () => ({ exists: !!store[name]?.[id], data: () => store[name]?.[id] }) });
const fakeDb = {
  collection: (name: string) => ({ doc: (id: string) => docRef(name, id), where: (f: string, op: string, v: unknown) => query(name).where(f, op, v) }),
  runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
    const writes: (() => void)[] = [];
    const tx = {
      get: async (r: { name: string; id?: string; _q?: { name: string; conds: [string, unknown][] } }) => (r._q ? run(r._q) : { exists: !!store[r.name]?.[r.id!], ref: r, data: () => store[r.name]?.[r.id!] }),
      update: (r: { name: string; id: string }, d: Doc) => writes.push(() => { store[r.name][r.id] = { ...store[r.name][r.id], ...d }; }),
      set: (r: { name: string; id: string }, d: Doc) => writes.push(() => { store[r.name] ??= {}; store[r.name][r.id] = d; }),
    };
    const out = await fn(tx);
    writes.forEach((w) => w());
    return out;
  },
};
const alerts: Record<string, string>[] = [];
vi.mock('@/lib/firebase-admin', () => ({ adminDb: { collection: (n: string) => fakeDb.collection(n), runTransaction: (f: (tx: unknown) => Promise<unknown>) => fakeDb.runTransaction(f) } }));
vi.mock('@/lib/admin-alert', () => ({ alertReview: async (_l: string, d: Record<string, string>) => { alerts.push(d); return true; } }));

import { SHARE_CANCEL_DAYS, cancelDaysLeft, investorCancelVerdict, withinCancelWindow } from '@/lib/share-cancel-rules';
import { investorCancelHolding } from '@/lib/share-cancel-server';

const reset = () => {
  for (const k of Object.keys(store)) delete store[k];
  alerts.length = 0;
  store.properties = { p1: { sharesSold: 30, totalShares: 100 } };
  store.share_holdings = { pay1: { uid: 'u1', username: 'amal', propertyId: 'p1', propertyTitle: 'Villa', shares: 10, totalShares: 100, amount: 250, status: 'confirmed', createdAt: Timestamp.fromMillis(NOW - 3 * DAY) } };
};
beforeEach(reset);

describe('the window and the verdict', () => {
  it('is 14 days, counted from the purchase, and an unknown time never counts', () => {
    expect(SHARE_CANCEL_DAYS).toBe(14);
    expect(withinCancelWindow(NOW - 14 * DAY, NOW)).toBe(true);
    expect(withinCancelWindow(NOW - 14 * DAY - 1, NOW)).toBe(false);
    expect(withinCancelWindow(NaN, NOW)).toBe(false);
    expect(withinCancelWindow(0, NOW)).toBe(false);
    expect(cancelDaysLeft(NOW - 3 * DAY, NOW)).toBe(11);
    expect(cancelDaysLeft(NOW - 14 * DAY + 1000, NOW)).toBe(1);
    expect(cancelDaysLeft(NOW - 15 * DAY, NOW)).toBe(0);
  });
  const base = { status: 'confirmed', ownerUid: 'u1', uid: 'u1', createdAtMs: NOW - DAY, nowMs: NOW, shares: 10, available: 10 };
  it('lets the owner cancel a confirmed purchase in the window', () => { expect(investorCancelVerdict(base)).toEqual({ ok: true, returnsShares: true }); });
  it('says "not found" to a stranger, and refuses the other cases with a reason', () => {
    expect(investorCancelVerdict({ ...base, uid: 'u2' })).toMatchObject({ ok: false, status: 404, code: 'not_found' });
    expect(investorCancelVerdict({ ...base, uid: '' })).toMatchObject({ ok: false, code: 'not_found' });
    expect(investorCancelVerdict({ ...base, status: 'review' })).toMatchObject({ ok: false, code: 'review' });
    expect(investorCancelVerdict({ ...base, status: 'cancelled' })).toMatchObject({ ok: false, code: 'cancelled' });
    expect(investorCancelVerdict({ ...base, createdAtMs: NOW - 20 * DAY })).toMatchObject({ ok: false, code: 'window' });
    expect(investorCancelVerdict({ ...base, available: 4 })).toMatchObject({ ok: false, code: 'resold' });
  });
});

describe('cancelling for real against the data (in-memory Firestore)', () => {
  it('cancels, gives the shares back, queues one refund to the same investor, and tells the team', async () => {
    const r = await investorCancelHolding('u1', 'pay1', { nowMs: NOW });
    expect(r).toMatchObject({ ok: true, amount: 250, shares: 10 });
    expect(store.share_holdings.pay1).toMatchObject({ status: 'cancelled', cancelledBy: 'investor' });
    expect(store.properties.p1.sharesSold).toBe(20);
    expect(store.payouts['refund-pay1']).toMatchObject({ kind: 'refund', uid: 'u1', amount: 250, status: 'pending', paymentId: 'pay1', reason: 'investor_cancel' });
    expect(alerts.length).toBe(1);
    expect(alerts[0]['المبلغ المطلوب رده']).toBe('250 Pi');
  });
  it('repeating it changes nothing and queues no second refund', async () => {
    await investorCancelHolding('u1', 'pay1', { nowMs: NOW });
    const again = await investorCancelHolding('u1', 'pay1', { nowMs: NOW });
    expect(again).toMatchObject({ ok: false, status: 409 });
    expect(store.properties.p1.sharesSold).toBe(20);
    expect(Object.keys(store.payouts)).toEqual(['refund-pay1']);
    expect(alerts.length).toBe(1);
  });
  it('a dry run writes nothing', async () => {
    const r = await investorCancelHolding('u1', 'pay1', { nowMs: NOW, dryRun: true });
    expect(r).toMatchObject({ ok: true, amount: 250, daysLeft: 11, dryRun: true });
    expect(store.share_holdings.pay1.status).toBe('confirmed');
    expect(store.properties.p1.sharesSold).toBe(30);
    expect(store.payouts).toBeUndefined();
    expect(alerts.length).toBe(0);
  });
  it('refuses someone else, an old purchase, a purchase under review, and shares that were already listed or resold', async () => {
    expect(await investorCancelHolding('u2', 'pay1', { nowMs: NOW })).toMatchObject({ ok: false, status: 404 });
    expect(await investorCancelHolding('u1', 'pay1', { nowMs: NOW + 12 * DAY })).toMatchObject({ ok: false, status: 409 });
    store.share_holdings.pay1.status = 'review';
    expect(await investorCancelHolding('u1', 'pay1', { nowMs: NOW })).toMatchObject({ ok: false, status: 409 });
    store.share_holdings.pay1.status = 'confirmed';
    store.share_listings = { l1: { sellerUid: 'u1', propertyId: 'p1', shares: 10, status: 'open' } };
    expect(await investorCancelHolding('u1', 'pay1', { nowMs: NOW })).toMatchObject({ ok: false, status: 409 });
    expect(store.share_holdings.pay1.status).toBe('confirmed');
    expect(store.properties.p1.sharesSold).toBe(30);
    expect(store.payouts).toBeUndefined();
  });
  it('refuses bad ids and a purchase that does not exist', async () => {
    expect(await investorCancelHolding('u1', 'a/b')).toMatchObject({ ok: false, status: 400 });
    expect(await investorCancelHolding('u1', 123)).toMatchObject({ ok: false, status: 400 });
    expect(await investorCancelHolding('u1', 'nope', { nowMs: NOW })).toMatchObject({ ok: false, status: 404 });
  });
});

describe('the route and the screen', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  it('the route needs the signed-in investor, is rate limited, and only sends the investor\'s own uid', () => {
    const r = read('app/api/shares/cancel/route.ts');
    expect(r).toContain('verifyPiAccessToken'); expect((r.match(/rateLimited\(/g) ?? []).length).toBe(2);
    expect(r).toContain('a.user!.uid'); expect(r).not.toMatch(/isAdminRequest|body\?*\.uid|body\?*\.userId/);
  });
  it('the server holds no key and sends no money: it only queues the refund', () => {
    const s = read('lib/share-cancel-server.ts');
    expect(s).not.toMatch(/PI_API_KEY|Keypair|sendTransaction|app-to-user|api\.minepi\.com/);
    expect(s).toContain("status: 'pending'"); expect(s).toContain('refund-${paymentId}');
  });
  it('the screen asks first, shows the days left, and the words exist in all languages', async () => {
    const p = read('components/my-properties.tsx');
    expect(p).toContain("'/api/shares/cancel'"); expect(p).toContain('cancelDaysLeft'); expect(p).toContain("al('cancelAsk', language)");
    const { ASSET_LABELS } = await import('@/lib/asset-labels');
    for (const k of ['cancelBuy', 'cancelAsk', 'cancelYes', 'cancelKeep', 'cancelDone', 'cancelDays', 'cancelFail'] as const) expect(Object.keys(ASSET_LABELS[k]).length, k).toBe(7);
    expect(ASSET_LABELS.cancelAsk.ar).toContain('{n}'); expect(ASSET_LABELS.cancelDays.zh).toContain('{n}');
  });
});
