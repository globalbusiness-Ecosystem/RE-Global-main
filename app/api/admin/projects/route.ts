import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { createProject, editProject, listProjects, setProjectVisible, syncUnits } from '@/lib/projects-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 120; // publishing goes over every unit

const reply = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const unauthorized = () => reply({ ok: false, error: 'Unauthorized' }, 401);
const serverError = (err: unknown) => { console.error('[admin/projects] error:', err); return reply({ ok: false, error: 'Server error' }, 500); };

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  try { return reply({ ok: true, projects: await listProjects() }); } catch (err) { return serverError(err); }
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  try {
    const done = await createProject(await req.json().catch(() => null));
    if (!done.ok) return reply({ ok: false, error: done.error }, done.status);
    await logAdmin('project.create', { id: done.id });
    return reply({ ok: true, id: done.id });
  } catch (err) { return serverError(err); }
}

// ?id= with the project fields.
export async function PATCH(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  const id = req.nextUrl.searchParams.get('id') ?? '';
  try {
    const done = await editProject(id, await req.json().catch(() => null));
    if (!done.ok) return reply({ ok: false, error: done.error }, done.status);
    await logAdmin('project.edit', { id });
    return reply({ ok: true });
  } catch (err) { return serverError(err); }
}

// { id, action: publish | unpublish | sync }
export async function PUT(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  const b = await req.json().catch(() => null);
  if (typeof b?.id !== 'string' || !['publish', 'unpublish', 'sync'].includes(b.action)) return reply({ ok: false, error: 'Bad request' }, 400);
  try {
    if (b.action === 'sync') {
      const synced = await syncUnits(b.id);
      if (!synced.ok) return reply({ ok: false, error: synced.error }, synced.status);
      await logAdmin('project.sync', { id: b.id, changed: synced.changed, skipped: synced.skipped });
      return reply({ ok: true, changed: synced.changed, skipped: synced.skipped });
    }
    const done = await setProjectVisible(b.id, b.action === 'publish');
    if (!done.ok) return reply({ ok: false, error: done.error }, done.status);
    await logAdmin(`project.${b.action}`, { id: b.id, changed: done.changed, blocked: done.blocked.length });
    return reply({ ok: true, changed: done.changed, blocked: done.blocked });
  } catch (err) { return serverError(err); }
}
