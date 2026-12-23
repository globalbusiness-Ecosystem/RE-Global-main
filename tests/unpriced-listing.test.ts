import { describe, it, expect, vi } from 'vitest';

const docs: Record<string, Record<string, unknown>> = {
  egp: { type: 'buy', price: 5_000_000, currency: 'EGP' },
  egpRent: { type: 'rent', price: 9000, currency: 'EGP' },
  egpPi: { type: 'buy', price: 5_000_000, currency: 'EGP', payAmountPi: 40 },
  free: { type: 'buy', price: 0, currency: 'Pi' },
};
vi.mock('@/lib/firebase-admin', () => ({
  adminDb: { collection: () => ({ doc: (id: string) => ({ get: async () => ({ exists: id in docs, data: () => docs[id] }) }) }) },
}));
import { resolveExpected, BookingInputError } from '@/lib/property-price';

describe('a listing whose price cannot be turned into Pi', () => {
  it('is refused before approval instead of being sold for the flat fee', async () => {
    await expect(resolveExpected('egp', {})).rejects.toBeInstanceOf(BookingInputError);
    await expect(resolveExpected('egpRent', {})).rejects.toBeInstanceOf(BookingInputError);
  });
  it('does not strand a payment that is already being signed', async () => {
    expect(await resolveExpected('egp', {}, { allowPast: true })).toEqual({ amount: null });
  });
  it('is accepted with an explicit Pi amount, and a listing with no price keeps the platform fee', async () => {
    expect(await resolveExpected('egpPi', {})).toEqual({ amount: 40 });
    expect(await resolveExpected('free', {})).toEqual({ amount: null });
  });
});
