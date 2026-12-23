import 'server-only';
import { adminDb } from '@/lib/firebase-admin';
import { isUsdPegged, propertyPaymentAmount } from '@/lib/payment-rules';
import { getPiUsdRate } from '@/lib/pricing';
import { bookingTotal, isBookingType, stayLimits, validateBooking } from '@/lib/booking-rules';
import { parseGuests } from '@/lib/guests';
import { parseShares, sharesTotal, totalSharesOf } from '@/lib/share-rules';

// The caller sent dates that cannot be booked (client error, not an outage).
export class BookingInputError extends Error {}

export type Quote = {
  amount: number | null;
  booking?: { start: string; end: string; nights: number; type: string; guests: number };
  shares?: { count: number; totalShares: number; type: string };
};

// Like lookupExpectedAmount, but understands dated listings: for a rent / hotel property the
// expected amount is the price for the dates in the payment metadata.
// Throws BookingInputError for bad dates, any other Error when the server cannot decide (fail closed).
export async function resolveExpected(propertyId: string, metadata: unknown, opts: { allowPast?: boolean; newPayment?: boolean } = {}): Promise<Quote> {
  if (!propertyId || propertyId.includes('/')) return { amount: null };
  const snap = await Promise.race([
    adminDb.collection('properties').doc(propertyId).get(),
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error('property lookup timeout')), 4000)),
  ]);
  if (!snap.exists) return { amount: null };
  const d = snap.data() as Record<string, unknown>;
  // A frozen listing, or one offered in instalments, takes no new payment. Money already sent is still recorded.
  if (opts.newPayment && (d.hidden === true || d.type === 'installment')) throw new BookingInputError('This property is not open for payment');
  let unit = propertyPaymentAmount(d);
  if (unit === null && isUsdPegged(d.currency)) {
    const rate = await getPiUsdRate();
    unit = propertyPaymentAmount(d, rate);
    if (unit === null) throw new Error('Pi rate not set for a USD-priced property');
  }
  // A listing that has a price we cannot turn into Pi (e.g. EGP with no Pi amount) must not be approved for the flat
  // platform fee. `allowPast` is contract signing: that payment already went through, so it is not stranded here.
  if (unit === null && Number(d.price) > 0 && !opts.allowPast) throw new BookingInputError('This listing has no price in Pi yet');
  const type = String(d.type ?? '');
  const totalShares = totalSharesOf(d);
  if (totalShares !== null && unit !== null) {
    // Sold by shares: `unit` is the value of the whole asset; the buyer pays for the shares chosen.
    const mdS = (metadata && typeof metadata === 'object' ? metadata : {}) as Record<string, unknown>;
    const ps = parseShares(mdS.shares, totalShares);
    if (!ps.ok) throw new BookingInputError(ps.error);
    const amount = sharesTotal(unit, totalShares, ps.count);
    if (amount === null) throw new Error('Could not price the shares');
    return { amount, shares: { count: ps.count, totalShares, type } };
  }
  if (!isBookingType(type) || unit === null) return { amount: unit };
  const md = (metadata && typeof metadata === 'object' ? metadata : {}) as Record<string, unknown>;
  const v = validateBooking(type, md.booking, Date.now(), { ...opts, limits: stayLimits(type, d) });
  if (!v.ok) throw new BookingInputError(v.error);
  const g = parseGuests((md.booking as Record<string, unknown> | undefined)?.guests, d.maxGuests);
  if (!g.ok) throw new BookingInputError(g.error);
  const total = bookingTotal(type, unit, v.nights);
  if (total === null) throw new Error('Could not price the booking');
  return { amount: total, booking: { start: v.start, end: v.end, nights: v.nights, type, guests: g.guests } };
}
