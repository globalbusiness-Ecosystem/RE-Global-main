import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { CONFIRM_WORD, modeRank, planSwitch } from '@/lib/platform-mode';
import { getModeState, modeHistory, setChosenMode } from '@/lib/platform-mode-server';
import { gatherReadiness } from '@/lib/admin-readiness';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// The button lowers or raises the CHOSEN mode. The Vercel ceiling (PLATFORM_MODE) always wins, and going up needs a clean readiness list.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) => NextResponse.json({ ok: false, error, ...extra }, { status, headers: HEADERS });

async function blockingChecks() {
  const { checks, summary } = await gatherReadiness();
  return { summary, blocking: checks.filter((c) => !c.ok && c.blocking).map((c) => c.id) };
}

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const [state, ready, history] = await Promise.all([getModeState(), blockingChecks(), modeHistory()]);
    return NextResponse.json({ ok: true, state, blocking: ready.blocking, summary: ready.summary, history, confirmWord: CONFIRM_WORD }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/platform-mode] read error:', err);
    return bad('Server error', 500);
  }
}

// { target: 'SANDBOX' | 'SOFT_LAUNCH' | 'LIVE', ack: true, confirm: 'REAL MONEY', note }
export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const who = await adminWho(req);
  if (!who) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return bad('Invalid request');
  try {
    const state = await getModeState();
    const goingUp = typeof body.target === 'string' && modeRank(body.target as never) > modeRank(state.chosen);
    const blocking = goingUp ? (await blockingChecks()).blocking : [];
    const r = planSwitch({ ceiling: state.ceiling, chosen: state.chosen, target: body.target, blocking: blocking.length, ack: body.ack, confirm: body.confirm });
    if (!r.ok) return bad('Switch refused', 400, { reasons: r.reasons, blocking });
    const note = String(body.note ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 120);
    const revision = await setChosenMode(r.target, who.name, note);
    await logAdmin('platformmode.set', { revision, from: state.chosen, to: r.target, up: r.up, by: who.name, note });
    return NextResponse.json({ ok: true, revision, state: await getModeState() }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/platform-mode] error:', err);
    return bad('Server error', 500);
  }
}
