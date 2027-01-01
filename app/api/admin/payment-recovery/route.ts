import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { intentsToShow, oneIntent } from '@/lib/payment-intent';
import { recoverPayment } from '@/lib/payment-recovery-server';
import { isValidPaymentId } from '@/lib/contract-guard';

export const dynamic = 'force-dynamic';
const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });

const rows = async () =>
  (await intentsToShow()).map((i) => ({
    paymentId: i.paymentId, username: i.username, state: i.state, reason: i.reason, createdMs: i.createdMs,
    amount: i.kind === 'resale' ? i.amount : i.quote.amount, what: i.kind === 'resale' ? i.listingId : i.propertyId,
  }));

// Finance role: payments that were approved and are not recorded yet, or need a person.
export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return bad('Unauthorized', 401);
  try {
    return NextResponse.json({ ok: true, rows: await rows() }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/payment-recovery] read error:', err);
    return bad('Server error', 500);
  }
}

// { paymentId }: ask Pi about this payment again and record it if the money arrived.
export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return bad('Unauthorized', 401);
  const who = await adminWho(req);
  const body = await req.json().catch(() => null);
  const paymentId = body?.paymentId;
  if (!isValidPaymentId(paymentId)) return bad('Invalid request');
  try {
    const i = await oneIntent(paymentId);
    if (!i) return bad('Not found', 404);
    const result = await recoverPayment(i);
    await logAdmin('payment.recover', { paymentId, result, by: who?.name ?? '' });
    return NextResponse.json({ ok: true, result, rows: await rows() }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/payment-recovery] error:', err);
    return bad('Server error', 500);
  }
}
