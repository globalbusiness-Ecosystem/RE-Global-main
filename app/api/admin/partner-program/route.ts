import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { getProgramRules } from '@/lib/partners-server';
import { parseProgramRules, RATE_MAX } from '@/lib/partners';
import { parseTierRules } from '@/lib/partner-tiers';
import { getTierRules } from '@/lib/partner-tiers-server';

export const dynamic = 'force-dynamic';
const unauthorized = () => NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  return NextResponse.json({ ok: true, rules: await getProgramRules(), tiers: await getTierRules(), max: RATE_MAX }, { headers: { 'Cache-Control': 'no-store' } });
}

// { enabled: boolean, rates: { broker, developer, investor, sales } } as percentages of a purchase (0 to 20).
// A new percentage applies to commission lines created from then on; lines already written keep theirs.
export async function PUT(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  const body = await req.json().catch(() => null);
  const rules = parseProgramRules(body);
  if (!rules) return NextResponse.json({ ok: false, error: 'Invalid rules' }, { status: 400 });
  // The levels are optional in the body: left out, the saved ones stay; sent, they must be valid.
  const sentTiers = body && typeof body === 'object' && 'tiers' in body;
  const tiers = sentTiers ? parseTierRules((body as Record<string, unknown>).tiers) : await getTierRules();
  if (!tiers) return NextResponse.json({ ok: false, error: 'Invalid tiers' }, { status: 400 });
  try {
    const before = { rules: await getProgramRules(), tiers: await getTierRules() };
    await adminDb.collection('settings').doc('partnerProgram').set({ ...rules, tiers, updatedAt: Timestamp.now() });
    await logAdmin('partners.program', { from: before, to: { rules, tiers } });
    return NextResponse.json({ ok: true, rules, tiers });
  } catch (err) {
    console.error('[admin/partner-program] save error:', err);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}
