import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { verifyPiAccessToken, AuthError } from '@/lib/pi-auth';
import { publicOf } from '@/lib/signing-keys';
import { rateLimited } from '@/lib/rate-guard';
import { kycBlock } from '@/lib/kyc-gate';
import { resolveExpected, BookingInputError, type Quote } from '@/lib/property-price';
import { readIntent } from '@/lib/payment-intent';
import { recordPurchase } from '@/lib/purchase-record';
import { cleanText, isValidPaymentId, isValidTxid, validatePiPayment, PiPayment } from '@/lib/contract-guard';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const secretKey = process.env.PI_ISSUER_SECRET_KEY;
  const publicKey = publicOf(secretKey) ?? undefined; // always the key of the secret that signs
  if (!secretKey || !publicKey || !process.env.PI_API_KEY) {
    return NextResponse.json({ error: 'Platform signing is not configured' }, { status: 500 });
  }

  // 1) Who is calling? Proven by a real Pi access token, not by the request body.
  let user;
  try {
    const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    user = await verifyPiAccessToken(token);
  } catch (err) {
    const status = err instanceof AuthError ? err.status : 401;
    return NextResponse.json({ error: 'Not authenticated' }, { status });
  }
  const limited = await rateLimited('sign', user.uid, 30, 10 * 60 * 1000);
  if (limited) return limited;
  const blocked = await kycBlock(user.uid);
  if (blocked) return blocked;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }

  const paymentId = body.paymentId;
  const txid = body.txid;
  const propertyId = cleanText(body.propertyId, 128);
  if (!isValidPaymentId(paymentId) || !isValidTxid(txid) || !propertyId) {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 });
  }

  // 2) Was there a real, completed Pi payment by THIS user for THIS property?
  let payment: PiPayment;
  try {
    const piRes = await fetch(`https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `Key ${process.env.PI_API_KEY}` },
      cache: 'no-store',
    });
    if (piRes.status === 404) return NextResponse.json({ error: 'Payment not found' }, { status: 404 });
    if (!piRes.ok) return NextResponse.json({ error: 'Could not verify payment' }, { status: 502 });
    payment = (await piRes.json()) as PiPayment;
  } catch {
    return NextResponse.json({ error: 'Could not reach Pi Platform API' }, { status: 503 });
  }

  let quote: Quote;
  try {
    quote = (await readIntent(paymentId, propertyId)) ?? (await resolveExpected(propertyId, payment.metadata, { allowPast: true }));
  } catch (e) {
    if (e instanceof BookingInputError) return NextResponse.json({ error: e.message }, { status: 400 });
    return NextResponse.json({ error: 'Could not verify the property price' }, { status: 503 });
  }
  const check = validatePiPayment(payment, { uid: user.uid, txid, propertyId, expectedAmount: quote.amount });
  if (!check.ok) {
    return NextResponse.json({ error: check.error }, { status: check.status ?? 400 });
  }
  const paidAmount = check.amount as number;
  const paidType = check.type as NonNullable<typeof check.type>;

  // 3) Sign the contract and record the purchase.
  try {
    const r = await recordPurchase({ paymentId, txid, propertyId, clientTitle: body.propertyTitle, user, quote, paidAmount, paidType, secretKey, publicKey });
    if (r.conflict) return NextResponse.json({ error: 'Payment already used' }, { status: 409 });
    const { uid: _uid, ...publicRecord } = r.record;
    return NextResponse.json({ ...publicRecord, contractDocId: paymentId });
  } catch (e) {
    console.error('[contracts/sign] error:', e);
    return NextResponse.json({ error: 'Signing failed' }, { status: 500 });
  }
}
