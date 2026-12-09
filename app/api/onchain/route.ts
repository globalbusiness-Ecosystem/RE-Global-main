import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { ipLimited } from '@/lib/rate-guard';
import { isContractId } from '@/lib/escrow-config';
import { featuredPublic, publicById } from '@/lib/onchain-public-server';
import { guardForProperty } from '@/lib/onchain-property-server';
import { PROPERTY_ID_RE } from '@/lib/property-guard';

export const dynamic = 'force-dynamic';
const H = { 'Cache-Control': 'no-store' };

// Public, no login. The smart contract the owner chose to show (?id=C... for one, ?property=ID for the one that guards a property, none for the featured one).
// Only the public view: type, network, status, how many signatures, the code hash. Never an arbiter address, a key or a person.
export async function GET(req: NextRequest) {
  const limited = await ipLimited('onchain', req, 60, 60_000);
  if (limited) return limited;
  try {
    const property = req.nextUrl.searchParams.get('property');
    if (property !== null) {
      if (!PROPERTY_ID_RE.test(property)) return NextResponse.json({ contract: null }, { status: 400, headers: H });
      return NextResponse.json({ contract: await guardForProperty(property) }, { headers: H });
    }
    const id = req.nextUrl.searchParams.get('id');
    if (id !== null && !isContractId(id)) return NextResponse.json({ contract: null }, { status: 400, headers: H });
    return NextResponse.json({ contract: id ? await publicById(id) : await featuredPublic() }, { headers: H });
  } catch (err) {
    console.error('[onchain] error:', err);
    return NextResponse.json({ contract: null }, { status: 503, headers: H });
  }
}
