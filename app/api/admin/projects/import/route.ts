import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { importUnits } from '@/lib/projects-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 120; // up to 500 units, each in its own transaction

const reply = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

// { projectId, csv, confirm?, hidden?, createOnly? }. Without confirm it is a dry run that writes nothing.
export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return reply({ ok: false, error: 'Unauthorized' }, 401);
  const b = await req.json().catch(() => null);
  if (typeof b?.projectId !== 'string' || typeof b.csv !== 'string') return reply({ ok: false, error: 'Bad request' }, 400);
  try {
    // Imported units stay hidden unless the caller says otherwise.
    const done = await importUnits(b.projectId, b.csv, { confirm: b.confirm === true, hidden: b.hidden !== false, createOnly: b.createOnly === true });
    if (!done.ok) return reply({ ok: false, error: done.error }, done.status);
    if (done.written) await logAdmin('project.import', { id: b.projectId, created: done.created, updated: done.updated, skipped: done.skipped });
    return reply(done);
  } catch (err) {
    console.error('[admin/projects/import] error:', err);
    return reply({ ok: false, error: 'Server error' }, 500);
  }
}
