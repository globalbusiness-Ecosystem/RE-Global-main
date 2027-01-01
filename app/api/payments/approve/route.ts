import { NextRequest, NextResponse } from 'next/server';
import { checkPropertyPaymentIntent } from '@/lib/payment-rules';
import { resolveExpected, BookingInputError, type Quote } from '@/lib/property-price';
import { holdBooking } from '@/lib/booking-calendar';
import { BOOKING_ERRORS } from '@/lib/booking-rules';
import { holdShares } from '@/lib/share-inventory';
import { reserveListing, releaseListing } from '@/lib/share-market';
import { MARKET_ERRORS } from '@/lib/market-rules';
import { SHARE_ERRORS } from '@/lib/share-rules';
import { saveIntent } from '@/lib/payment-intent';
import { authorizePayment, piPaymentAction } from '@/lib/pi-payment-guard';
import { reserveForPayment } from '@/lib/property-reserve';
import { RESERVE_ERRORS } from '@/lib/property-lifecycle';
import { stepUpGate } from '@/lib/stepup-server';
import { kycBlock } from '@/lib/kyc-gate';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const ctx = await authorizePayment(req, body?.paymentId);
  if (ctx instanceof NextResponse) return ctx;
  // Accounts that asked for it must confirm with their fingerprint before any payment is approved.
  const gate = await stepUpGate(ctx.user, req);
  if (gate) return gate;
  // Before any money moves: when the team requires an identity check for everyone, Pi accounts need it too.
  const kycStop = await kycBlock(ctx.user.uid);
  if (kycStop) return kycStop;
  // Resale of shares between users: the amount is the listing's price, and the listing is held for this buyer.
  if (ctx.payment.metadata?.transactionType === 'resale') {
    try {
      const r = await reserveListing(ctx.payment.metadata?.listingId, ctx.user.uid, ctx.paymentId);
      if (!r.ok) {
        const msg = 'code' in r && r.code ? MARKET_ERRORS[r.code as keyof typeof MARKET_ERRORS] : r.error;
        return NextResponse.json({ error: msg }, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
      }
      if (Math.round(Number(ctx.payment.amount) * 100) !== Math.round(r.total * 100)) {
        await releaseListing(ctx.payment.metadata?.listingId, ctx.paymentId).catch(() => undefined);
        return NextResponse.json({ error: 'Unexpected payment amount' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
      }
      await saveIntent(ctx.paymentId, ctx.user, { listingId: String(ctx.payment.metadata?.listingId), amount: r.total });
    } catch {
      return NextResponse.json({ error: 'Could not reserve the listing, try again' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
    return piPaymentAction(ctx.paymentId, 'approve');
  }
  let quote: Quote;
  try {
    quote = await resolveExpected(String(ctx.payment.metadata?.propertyId ?? ''), ctx.payment.metadata, { newPayment: true });
  } catch (e) {
    if (e instanceof BookingInputError) return NextResponse.json({ error: e.message }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
    return NextResponse.json({ error: 'Could not verify the property price, try again' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const intent = checkPropertyPaymentIntent(ctx.payment, quote.amount);
  if (!intent.ok) {
    return NextResponse.json({ error: intent.error }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }
  // The price approved here is the one the purchase is recorded against, whatever the listing says later.
  try {
    await saveIntent(ctx.paymentId, ctx.user, { propertyId: String(ctx.payment.metadata?.propertyId ?? ''), quote });
  } catch {
    return NextResponse.json({ error: 'Could not record the price, try again' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  // Listings sold by shares (invest / tokenized): hold the shares for this buyer, or refuse if they ran out.
  if (quote.shares) {
    try {
      const h = await holdShares({ propertyId: String(ctx.payment.metadata?.propertyId), uid: ctx.user.uid, paymentId: ctx.paymentId, count: quote.shares.count });
      if (!h.ok) return NextResponse.json({ error: SHARE_ERRORS.unavailable }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
    } catch {
      return NextResponse.json({ error: 'Could not hold the shares, try again' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
    return piPaymentAction(ctx.paymentId, 'approve');
  }
  // Dated listings (rent / hotel): hold the dates for this guest, or refuse if they are taken.
  if (quote.booking) {
    try {
      const h = await holdBooking({ propertyId: String(ctx.payment.metadata?.propertyId), uid: ctx.user.uid, username: ctx.user.username, paymentId: ctx.paymentId, start: quote.booking.start, end: quote.booking.end });
      if (!h.ok) return NextResponse.json({ error: BOOKING_ERRORS.unavailable }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
    } catch {
      return NextResponse.json({ error: 'Could not hold the dates, try again' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
    return piPaymentAction(ctx.paymentId, 'approve');
  }
  // Exclusive listings (buy / off-plan / abroad): hold the property for this buyer, or refuse if it is sold or held.
  try {
    const v = await reserveForPayment(String(ctx.payment.metadata?.propertyId ?? ''), ctx.user.uid, ctx.user.username, ctx.paymentId);
    if (!v.ok) return NextResponse.json({ error: RESERVE_ERRORS[v.code] }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not reserve the property, try again' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  return piPaymentAction(ctx.paymentId, 'approve');
}
