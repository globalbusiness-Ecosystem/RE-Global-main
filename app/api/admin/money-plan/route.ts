import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { FEE_KINDS, RAILS, quote, validatePlan, type FeeKind, type Rail } from '@/lib/money-plan';
import { getMoneyPlan, planAtRevision, planHistory, publishMoneyPlan } from '@/lib/money-plan-server';
import { COUNTRIES } from '@/lib/legal-profiles';
import { FX_CURRENCIES } from '@/lib/fx';
import { getEffectiveMode } from '@/lib/platform-mode-server';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// The plan is saved and simulated here. Nothing in the payment paths reads it yet.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) => NextResponse.json({ ok: false, error, ...extra }, { status, headers: HEADERS });
const unauthorized = () => NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  try {
    const { plan, revision } = await getMoneyPlan();
    return NextResponse.json({
      ok: true, plan, revision, history: await planHistory(), mode: await getEffectiveMode(),
      countries: Object.entries(COUNTRIES).map(([code, c]) => ({ code, ar: c.ar, en: c.en })), currencies: FX_CURRENCIES,
    }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/money-plan] read error:', err);
    return bad('Server error', 500);
  }
}

// { action: 'save', plan, note } -> next revision
// { action: 'rollback', revision } -> a copy of that old revision becomes the next revision
// { action: 'simulate', plan, kind, country, rail, amountUsd, kycApproved, spentTodayUsd } -> a quote on the plan as sent (nothing saved)
export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  const who = await adminWho(req);
  if (!who) return unauthorized();
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return bad('Invalid request');
  try {
    if (body.action === 'simulate') {
      const v = validatePlan(body.plan);
      if (!v.ok) return bad('Plan does not pass the rules', 400, { issues: v.issues });
      if (!(FEE_KINDS as readonly string[]).includes(body.kind) || !(RAILS as readonly string[]).includes(body.rail)) return bad('Invalid request');
      const q = quote(v.plan, {
        kind: body.kind as FeeKind, rail: body.rail as Rail, country: String(body.country ?? ''), amountUsd: Number(body.amountUsd), mode: await getEffectiveMode(),
        kycApproved: body.kycApproved === true, spentTodayUsd: Number.isFinite(Number(body.spentTodayUsd)) ? Number(body.spentTodayUsd) : 0,
      });
      return NextResponse.json({ ok: true, quote: q, mode: await getEffectiveMode() }, { headers: HEADERS });
    }
    if (body.action === 'rollback') {
      const n = Math.floor(Number(body.revision));
      if (!(n > 0)) return bad('Invalid revision');
      const old = await planAtRevision(n);
      if (!old) return bad('Revision not found', 404);
      const v = validatePlan(old);
      if (!v.ok) return bad('That revision no longer passes the rules', 400, { issues: v.issues });
      const revision = await publishMoneyPlan(v.plan, `rollback to r${n}`, who.name);
      await logAdmin('moneyplan.save', { revision, note: `rollback to r${n}`, by: who.name });
      return NextResponse.json({ ok: true, revision }, { headers: HEADERS });
    }
    if (body.action === 'save') {
      const v = validatePlan(body.plan);
      if (!v.ok) return bad('Plan does not pass the rules', 400, { issues: v.issues });
      const note = String(body.note ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 120);
      const revision = await publishMoneyPlan(v.plan, note, who.name);
      await logAdmin('moneyplan.save', { revision, note, by: who.name });
      return NextResponse.json({ ok: true, revision, plan: v.plan }, { headers: HEADERS });
    }
    return bad('Unknown action');
  } catch (err) {
    console.error('[admin/money-plan] error:', err);
    return bad('Server error', 500);
  }
}
