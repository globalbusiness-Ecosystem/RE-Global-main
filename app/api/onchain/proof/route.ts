import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { ipLimited } from '@/lib/rate-guard';
import { buildProof, isPlatformId, parseRef, proofFileName } from '@/lib/onchain-link';
import { featuredPublic, publicById } from '@/lib/onchain-public-server';

export const dynamic = 'force-dynamic';
const H = { 'Cache-Control': 'no-store' };

// Public, no login (a contract's verification page is public too). The proof file of one platform contract: only the public
// fingerprints and title (nothing about the people or the price), joined with the public view of its smart contract.
export async function GET(req: NextRequest) {
  const limited = await ipLimited('onchain-proof', req, 20, 60_000);
  if (limited) return limited;
  const id = req.nextUrl.searchParams.get('contract');
  if (!isPlatformId(id)) return NextResponse.json({ error: 'Invalid contract' }, { status: 400, headers: H });
  try {
    const snap = await adminDb.collection('contracts').doc(id).get();
    if (!snap.exists) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: H });
    const d = snap.data() ?? {};
    const ref = parseRef(d.onchain);
    const info = (ref ? await publicById(ref.contractId) : null) ?? (await featuredPublic());
    if (!info) return NextResponse.json({ error: 'No public smart contract yet' }, { status: 404, headers: H });
    const proof = buildProof({
      platform: { id, propertyTitle: String(d.propertyTitle ?? ''), type: String(d.type ?? ''), contractHash: String(d.contractHash ?? ''), txid: String(d.txid ?? ''), signedAt: typeof d.signedAt === 'string' ? d.signedAt : null },
      info, ref, origin: req.nextUrl.origin, generatedAt: new Date().toISOString(),
    });
    return new NextResponse(JSON.stringify(proof, null, 2) + '\n', {
      headers: { ...H, 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="${proofFileName(id)}"` },
    });
  } catch (err) {
    console.error('[onchain/proof] error:', err);
    return NextResponse.json({ error: 'Try again' }, { status: 503, headers: H });
  }
}
