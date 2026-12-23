import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { verifyPiAccessToken, AuthError } from '@/lib/pi-auth';
import { rateLimited } from '@/lib/rate-guard';
import { getPartner } from '@/lib/partners-server';
import { geocodeQuery } from '@/lib/geocode';
import { geocode } from '@/lib/geocode-server';
import { COUNTRIES } from '@/lib/legal-profiles';

export const dynamic = 'force-dynamic';
const HEADERS = { 'Cache-Control': 'no-store' };

// An approved partner turns a typed address into map coordinates for their project.
export async function POST(req: NextRequest) {
  let user;
  try {
    user = await verifyPiAccessToken(req.headers.get('authorization')?.replace(/^Bearer\s+/i, ''));
  } catch (err) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: err instanceof AuthError ? err.status : 401, headers: HEADERS });
  }
  const limited = await rateLimited('partner-geocode', user.uid, 30, 60 * 60 * 1000);
  if (limited) return limited;
  const b = await req.json().catch(() => null);
  const code = typeof b?.country === 'string' && /^[A-Za-z]{2}$/.test(b.country) ? b.country.toUpperCase() : '';
  const q = geocodeQuery(b?.location, code ? (COUNTRIES as Record<string, { en?: string }>)[code]?.en : '');
  if (!q) return NextResponse.json({ error: 'Location is required' }, { status: 400, headers: HEADERS });
  try {
    const partner = await getPartner(user.username);
    if (!partner || partner.status !== 'approved') return NextResponse.json({ error: 'not_partner' }, { status: 403, headers: HEADERS });
    const hit = await geocode(q, code);
    if (!hit) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: HEADERS });
    return NextResponse.json(hit, { headers: HEADERS });
  } catch (err) {
    console.error('[partners/geocode] error:', err);
    return NextResponse.json({ error: 'Server error' }, { status: 500, headers: HEADERS });
  }
}
