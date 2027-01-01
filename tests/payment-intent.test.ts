import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const store = new Map<string, any>();
vi.mock('@/lib/firebase-admin', () => ({
  adminDb: { collection: () => ({ doc: (id: string) => ({ set: async (v: any) => void store.set(id, v), get: async () => ({ data: () => store.get(id) }) }) }) },
}));
vi.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => 1 } }));

import { readIntent, saveIntent } from '@/lib/payment-intent';

describe('the price approved is the price recorded', () => {
  it('is read back for the same payment and listing only, without undefined fields', async () => {
    await saveIntent('pay1', { uid: 'u1', username: 'sara' }, { propertyId: 'a1', quote: { amount: 500, shares: undefined } });
    expect(await readIntent('pay1', 'a1')).toEqual({ amount: 500 });
    expect(await readIntent('pay1', 'other')).toBeNull();
    expect(await readIntent('pay2', 'a1')).toBeNull();
  });
  it('approval keeps it before the payment is approved, and signing uses it first', () => {
    const approve = readFileSync('app/api/payments/approve/route.ts', 'utf8');
    expect(approve.indexOf('saveIntent(')).toBeGreaterThan(0);
    expect(approve.indexOf('saveIntent(')).toBeLessThan(approve.indexOf('holdShares('  + '{'));
    expect(readFileSync('app/api/contracts/sign/route.ts', 'utf8')).toContain('(await readIntent(paymentId, propertyId)) ?? (await resolveExpected(');
  });
});
