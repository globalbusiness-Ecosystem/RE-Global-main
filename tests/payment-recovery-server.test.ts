import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

const { intents, record, settle, sign, release, alert } = vi.hoisted(() => ({
  intents: new Map<string, { state: string; reason: string }>(),
  record: vi.fn(), settle: vi.fn(), sign: vi.fn(), release: vi.fn(), alert: vi.fn(),
}));
vi.mock('@/lib/payment-intent', () => ({
  markIntent: async (id: string, state: string, reason = '') => void intents.set(id, { state, reason }),
  openIntents: async () => [], openIntentsOf: async () => [], touchIntent: async () => {},
}));
vi.mock('@/lib/purchase-record', () => ({ recordPurchase: record }));
vi.mock('@/lib/share-market', () => ({ settleResale: settle, releaseListing: release }));
vi.mock('@/lib/resale-contract', () => ({ signResaleContract: sign }));
vi.mock('@/lib/property-reserve', () => ({ releaseReservation: release }));
vi.mock('@/lib/booking-calendar', () => ({ releaseBooking: release }));
vi.mock('@/lib/share-inventory', () => ({ releaseShares: release }));
vi.mock('@/lib/admin-alert', () => ({ alertReview: alert }));
vi.mock('@/lib/signing-keys', () => ({ publicOf: () => 'GPUBLIC' }));

import { recoverPayment, ABANDONED_AFTER_MS } from '@/lib/payment-recovery-server';

const NOW = 1_800_000_000_000;
const TXID = 'a'.repeat(64);
const intent = (more: Record<string, unknown> = {}) => ({ paymentId: 'payment-1', uid: 'u1', username: 'sara', state: 'open', reason: '', createdMs: NOW - 60_000, kind: 'property', propertyId: 'a1', quote: { amount: 500 }, ...more }) as never;
const done = { developer_approved: true, transaction_verified: true, developer_completed: true };
const payment = (more: Record<string, unknown> = {}) => ({ user_uid: 'u1', amount: 500, metadata: { propertyId: 'a1', transactionType: 'buy' }, status: done, transaction: { txid: TXID }, ...more });
let calls: string[] = [];
const pi = (body: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  calls.push(`${init?.method ?? 'GET'} ${url.split('/payments/')[1]}`);
  return new Response(JSON.stringify(body), { status });
}));

beforeEach(() => {
  calls = []; intents.clear(); vi.unstubAllEnvs();
  vi.stubEnv('PI_API_KEY', 'k'); vi.stubEnv('PI_ISSUER_SECRET_KEY', 's');
  for (const f of [record, settle, sign, release, alert]) f.mockReset();
  release.mockResolvedValue(undefined);
  record.mockResolvedValue({ conflict: false, record: {}, recorded: true, review: false });
});

describe('a paid purchase that was never recorded', () => {
  it('is recorded for the buyer at the approved price', async () => {
    pi(payment());
    expect(await recoverPayment(intent(), NOW)).toBe('recorded');
    expect(record.mock.calls[0][0]).toMatchObject({ paymentId: 'payment-1', txid: TXID, propertyId: 'a1', paidAmount: 500, user: { uid: 'u1', username: 'sara' } });
    expect(intents.get('payment-1')?.state).toBe('recorded');
  });
  it('is completed on Pi first when the completion never happened', async () => {
    pi(payment({ status: { ...done, developer_completed: false } }));
    expect(await recoverPayment(intent(), NOW)).toBe('recorded');
    expect(calls).toEqual(['GET payment-1', 'POST payment-1/complete']);
  });
  it('is never recorded for money Pi has not verified, and nothing is completed', async () => {
    pi(payment({ status: { developer_approved: true }, transaction: null }));
    expect(await recoverPayment(intent(), NOW)).toBe('waiting');
    expect(await recoverPayment(intent({ createdMs: NOW - ABANDONED_AFTER_MS - 1 }), NOW)).toBe('closed');
    expect(record).not.toHaveBeenCalled();
    expect(calls.some((c) => c.startsWith('POST'))).toBe(false);
  });
  it('frees what a cancelled payment held', async () => {
    pi(payment({ status: { developer_approved: true, cancelled: true }, transaction: null }));
    expect(await recoverPayment(intent(), NOW)).toBe('closed');
    expect(release).toHaveBeenCalledTimes(3);
    expect(record).not.toHaveBeenCalled();
  });
  it('goes to a person, not to a record, when something does not match', async () => {
    for (const bad of [{ user_uid: 'someone-else' }, { amount: 5 }, { metadata: { propertyId: 'other', transactionType: 'buy' } }, { status: { ...done, cancelled: true } }]) {
      pi(payment(bad));
      expect(await recoverPayment(intent(), NOW), JSON.stringify(bad)).toBe('attention');
    }
    expect(record).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledTimes(4);
  });
  it('tells a person when the shares or dates ran out meanwhile', async () => {
    pi(payment());
    record.mockResolvedValue({ conflict: false, record: {}, recorded: true, review: true });
    expect(await recoverPayment(intent(), NOW)).toBe('attention');
    expect(intents.get('payment-1')?.reason).toBe('needs_refund_or_review');
  });
  it('stays open when Pi does not answer', async () => {
    pi({}, 500);
    expect(await recoverPayment(intent(), NOW)).toBe('unreachable');
    expect(intents.size).toBe(0);
  });
  it('a resale moves the shares and signs; without a signature it is tried again', async () => {
    const resale = intent({ kind: 'resale', listingId: 'l1', amount: 500 });
    pi(payment({ metadata: { listingId: 'l1', transactionType: 'resale' } }));
    settle.mockResolvedValue({ recorded: true, status: 'confirmed' });
    sign.mockResolvedValueOnce(null).mockResolvedValueOnce({ contractId: 'c1' });
    expect(await recoverPayment(resale, NOW)).toBe('waiting');
    expect(await recoverPayment(resale, NOW)).toBe('recorded');
  });
});

describe('who starts it', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  it('the buyer after signing in, the daily run, and the finance team', () => {
    expect(read('contexts/pi-auth-context.tsx')).toContain("fetch('/api/payments/recover'");
    expect(read('app/api/payments/recover/route.ts')).toContain('recoverMine(user.uid)');
    expect(read('app/api/cron/retention/route.ts')).toContain('await recoverDue()');
    expect(read('app/api/admin/payment-recovery/route.ts')).toContain("logAdmin('payment.recover'");
  });
  it('approval keeps who pays before the payment is approved, for resales too', () => {
    const a = read('app/api/payments/approve/route.ts');
    expect(a.match(/saveIntent\(ctx\.paymentId, ctx\.user,/g)?.length).toBe(2);
  });
});
