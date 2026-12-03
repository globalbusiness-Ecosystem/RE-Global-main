import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { ipLimited } from '@/lib/rate-guard';
import { logAdmin } from '@/lib/admin-audit';
import { parseReport } from '@/lib/security-lab';
import { MAX_BODY_BYTES, verify } from '@/lib/security-lab-sign';
import { saveReport } from '@/lib/security-lab-server';

export const dynamic = 'force-dynamic';

// Where the CI sends the result of the security lab. No user signs in here: the request must carry an HMAC of the exact body and a
// fresh timestamp (see lib/security-lab-sign.ts). Without LAB_REPORT_SECRET (32+ characters) the route does not exist.

const HEADERS = { 'Cache-Control': 'no-store' };
const no = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status, headers: HEADERS });

export async function POST(req: NextRequest) {
  const secret = process.env.LAB_REPORT_SECRET?.trim() ?? '';
  if (secret.length < 32) return no(404, 'Not found');
  const limited = await ipLimited('lab-report', req, 20, 10 * 60 * 1000);
  if (limited) return limited;
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > MAX_BODY_BYTES) return no(413, 'Too large');
  const body = await req.text();
  if (body.length > MAX_BODY_BYTES) return no(413, 'Too large');
  if (!verify(secret, req.headers.get('x-lab-timestamp'), req.headers.get('x-lab-signature'), body)) return no(401, 'Unauthorized');
  let json: unknown;
  try { json = JSON.parse(body); } catch { return no(400, 'Invalid report'); }
  const report = parseReport(json);
  if (!report) return no(400, 'Invalid report');
  try {
    await saveReport(report);
    await logAdmin('securitylab.report', { passed: report.passed, failed: report.failed, commit: report.commit });
    return NextResponse.json({ ok: true, passed: report.passed, failed: report.failed }, { headers: HEADERS });
  } catch (err) {
    console.error('[security-lab/report] error:', err);
    return no(500, 'Server error');
  }
}
