import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { buildTrustline, inspectTrustline, isAssetCode, isIssuer } from '@/lib/trustline';
import { readAccount, sendToHorizon } from '@/lib/trustline-server';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// POST { action: 'build', account, code, issuer }  an UNSIGNED "hold this token" transaction for that account, so its wallet can sign it
// POST { action: 'send', xdr }                     looks inside a transaction ALREADY SIGNED in the wallet and, if it is exactly that one operation, sends it
// This code holds no key and signs nothing. The only thing it can send is a signed request to hold a token (never to give one up).

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const o = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  try {
    if (o.action === 'build') {
      const account = typeof o.account === 'string' ? o.account.trim() : '';
      const code = typeof o.code === 'string' ? o.code.trim() : '';
      const issuer = typeof o.issuer === 'string' ? o.issuer.trim() : '';
      if (!isIssuer(account) || !isAssetCode(code) || !isIssuer(issuer)) return bad('Invalid request');
      const a = await readAccount(account, code, issuer);
      if (!a) return NextResponse.json({ ok: true, result: { built: false, reason: 'unreachable' } }, { headers: HEADERS });
      if (!a.exists) return NextResponse.json({ ok: true, result: { built: false, reason: 'no_account' } }, { headers: HEADERS });
      if (a.trusts) return NextResponse.json({ ok: true, result: { built: false, reason: 'already' } }, { headers: HEADERS });
      const b = buildTrustline(account, (BigInt(a.sequence) + BigInt(1)).toString(), code, issuer, Math.floor(Date.now() / 1000));
      return NextResponse.json({ ok: true, result: { built: true, ...b } }, { headers: HEADERS });
    }
    if (o.action === 'send') {
      const xdrText = typeof o.xdr === 'string' ? o.xdr : '';
      const r = inspectTrustline(xdrText, Math.floor(Date.now() / 1000));
      if (!r.ok) return NextResponse.json({ ok: true, result: { sent: false, reason: r.reason } }, { headers: HEADERS });
      const who = await adminWho(req);
      const sent = await sendToHorizon(xdrText);
      if (!sent) return NextResponse.json({ ok: true, result: { sent: false, reason: 'unreachable', info: r.info } }, { headers: HEADERS });
      await logAdmin('trustline.send', { hash: r.info.hash, source: r.info.source, code: r.info.code, issuer: r.info.issuer, ok: sent.ok, error: sent.error, by: who?.name ?? '' });
      return NextResponse.json({ ok: true, result: { sent: sent.ok, reason: sent.ok ? '' : 'rejected', error: sent.error, info: r.info } }, { headers: HEADERS });
    }
    return bad('Invalid request');
  } catch (err) {
    console.error('[admin/trustline] error:', err);
    return bad('Server error', 500);
  }
}
