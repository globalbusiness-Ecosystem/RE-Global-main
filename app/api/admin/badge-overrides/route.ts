import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin-guard';
import { logAdmin } from '@/lib/admin-audit';
import { parseOverrideLevel, parseOverrideUser } from '@/lib/badge-override';
import { clearBadgeOverride, listBadgeOverrides, setBadgeOverride } from '@/lib/badge-override-server';

export const dynamic = 'force-dynamic';

// Owner only (this path is in no role group): the badge colour of a named member, set by hand. The member's points are not touched.
const H = { 'Cache-Control': 'no-store' };
const unauthorized = () => NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
const bad = (error: string) => NextResponse.json({ ok: false, error }, { status: 400, headers: H });

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  try {
    return NextResponse.json({ ok: true, overrides: await listBadgeOverrides() }, { headers: H });
  } catch (err) {
    console.error('[admin/badge-overrides] list error:', err);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500, headers: H });
  }
}

// { username, level 1..7 }
export async function PUT(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  const body = await req.json().catch(() => null);
  const username = parseOverrideUser(body?.username);
  const level = parseOverrideLevel(body?.level);
  if (!username) return bad('Invalid username');
  if (!level) return bad('Level must be a whole number from 1 to 7');
  try {
    const before = await setBadgeOverride(username, level);
    await logAdmin('badge.override', { username, from: before ?? 'auto', to: level });
    return NextResponse.json({ ok: true, username, level }, { headers: H });
  } catch (err) {
    console.error('[admin/badge-overrides] save error:', err);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500, headers: H });
  }
}

// { username }: back to the automatic level.
export async function DELETE(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  const body = await req.json().catch(() => null);
  const username = parseOverrideUser(body?.username);
  if (!username) return bad('Invalid username');
  try {
    await clearBadgeOverride(username);
    await logAdmin('badge.override.clear', { username });
    return NextResponse.json({ ok: true, username }, { headers: H });
  } catch (err) {
    console.error('[admin/badge-overrides] clear error:', err);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500, headers: H });
  }
}
