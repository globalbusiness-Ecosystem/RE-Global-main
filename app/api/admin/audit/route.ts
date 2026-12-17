import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { isAdminRequest } from '@/lib/admin-guard';

export const dynamic = 'force-dynamic';

// The admin actions of the last `days` days (1 to 90, default 7), newest first, up to `limit` rows (default 300, at most 1000).
// `truncated` tells the screen there is more in that period than was sent. Owner only, like the rest of the security pages.
export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const q = req.nextUrl.searchParams;
    const days = Math.min(90, Math.max(1, Math.floor(Number(q.get('days'))) || 7));
    const limit = Math.min(1000, Math.max(50, Math.floor(Number(q.get('limit'))) || 300));
    const since = Timestamp.fromMillis(Date.now() - days * 86_400_000);
    const snap = await adminDb.collection('admin_audit').where('at', '>=', since).orderBy('at', 'desc').limit(limit).get();
    const rows = snap.docs.map((d) => {
      const a = d.data();
      return { id: d.id, action: String(a.action ?? ''), detail: a.detail ?? {}, at: a.at?.toDate?.().toISOString() ?? null };
    });
    return NextResponse.json({ ok: true, rows, days, truncated: rows.length >= limit }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[admin/audit] error:', err);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}
