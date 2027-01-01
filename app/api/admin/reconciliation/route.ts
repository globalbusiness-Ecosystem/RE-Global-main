import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminWho, isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { problemsOf } from '@/lib/reconciliation';
import { lastReport, runReconciliation } from '@/lib/reconciliation-server';

export const dynamic = 'force-dynamic';

// Owner only: this path is in no role group, so every staff role is refused by default (see lib/admin-roles.ts).
// GET shows the last daily comparison. POST runs it now. It sends nothing to the chain and changes no contract or payment.

const HEADERS = { 'Cache-Control': 'no-store' };
const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return fail('Unauthorized', 401);
  try {
    return NextResponse.json({ ok: true, report: await lastReport() }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/reconciliation] read error:', err);
    return fail('Server error', 500);
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return fail('Unauthorized', 401);
  const who = await adminWho(req);
  if (!who) return fail('Unauthorized', 401);
  try {
    const report = await runReconciliation();
    await logAdmin('reconciliation.run', { ...problemsOf(report, report.atMs), settled: report.settled, by: who.name });
    return NextResponse.json({ ok: true, report }, { headers: HEADERS });
  } catch (err) {
    console.error('[admin/reconciliation] run error:', err);
    return fail('Server error', 500);
  }
}
