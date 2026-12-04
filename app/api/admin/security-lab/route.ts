import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { validateAudit } from '@/lib/security-lab';
import { getLabState, labHistory, saveAudit } from '@/lib/security-lab-server';

export const dynamic = 'force-dynamic';

// Owner only (this path is in no role group). It shows the last lab report and records the external audit. It never runs a scenario.

const HEADERS = { 'Cache-Control': 'no-store' };
const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) => NextResponse.json({ ok: false, error, ...extra }, { status, headers: HEADERS });

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const [state, history] = await Promise.all([getLabState(), labHistory()]);
    return NextResponse.json({ ok: true, state, history, reportConfigured: (process.env.LAB_REPORT_SECRET?.trim().length ?? 0) >= 32 }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/security-lab] read error:', err);
    return bad('Server error', 500);
  }
}

// { action: 'audit', auditor, reference, auditedAt, wasm: { escrow, shares, deal }, note }
export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const who = await adminWho(req);
  if (!who) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || body.action !== 'audit') return bad('Invalid request');
  const a = validateAudit(body);
  if (!a.ok) return bad('Invalid audit record', 400, { issues: a.issues });
  try {
    await saveAudit({ ...a.value, by: who.name });
    await logAdmin('securitylab.audit', { auditor: a.value.auditor, reference: a.value.reference, by: who.name });
    return NextResponse.json({ ok: true, state: await getLabState() }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/security-lab] error:', err);
    return bad('Server error', 500);
  }
}
