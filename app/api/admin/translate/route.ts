import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin-guard';
import { translateListing } from '@/lib/listing-translate-server';

export const dynamic = 'force-dynamic';

const TARGETS = ['ar', 'fr', 'es', 'pt', 'ur', 'zh'] as const;

function clean(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max) : '';
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  let b: any;
  try { b = await req.json(); } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }); }

  const src = {
    title: clean(b?.title, 200),
    location: clean(b?.location, 200),
    description: clean(b?.description, 5000),
  };
  if (!src.title) return NextResponse.json({ error: 'Title is required' }, { status: 400 });
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: 'Translation is not configured' }, { status: 500 });

  try {
    // `all` adds English, for text that may have been typed in another language.
    return NextResponse.json({ translations: await translateListing(src, b?.all === true ? ['en', ...TARGETS] : TARGETS) });
  } catch (err) {
    console.error('[admin/translate] error:', err);
    return NextResponse.json({ error: 'Translation failed' }, { status: 502 });
  }
}
