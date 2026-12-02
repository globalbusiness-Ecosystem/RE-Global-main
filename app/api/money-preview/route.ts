import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { ipLimited } from '@/lib/rate-guard';
import { FEE_KINDS, publicPreview, type FeeKind } from '@/lib/money-plan';
import { getMoneyPlan } from '@/lib/money-plan-server';
import { getEffectiveMode } from '@/lib/platform-mode-server';

export const dynamic = 'force-dynamic';

// Public: the payment methods and the service fee a visitor may see for a country and a kind of listing.
// While the mode in force is SANDBOX (or the country is off) the answer is { preview: false } and the page shows nothing.
export async function GET(req: NextRequest) {
  const limited = await ipLimited('money-preview', req, 60, 10 * 60 * 1000);
  if (limited) return limited;
  const kindRaw = req.nextUrl.searchParams.get('kind') ?? '';
  const kind = (FEE_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as FeeKind) : 'sale';
  const country = (req.nextUrl.searchParams.get('country') ?? '').toUpperCase().slice(0, 2);
  const [{ plan }, mode] = await Promise.all([getMoneyPlan(), getEffectiveMode()]);
  const p = publicPreview(plan, country, kind, mode);
  return NextResponse.json(p ? { preview: true, ...p } : { preview: false }, { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } });
}
