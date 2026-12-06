import QRCode from 'qrcode';
import { headers } from 'next/headers';
import { isContractId } from '@/lib/escrow-config';
import { publicById } from '@/lib/onchain-public-server';
import { TEST_NOTICE, verifyChainPath } from '@/lib/onchain-link';

export const dynamic = 'force-dynamic';

// Public page, no login: what anyone may know about a smart contract the owner chose to show.
export default async function VerifyChainPage(props: { params: Promise<{ contractId: string }>; searchParams: Promise<{ deal?: string }> }) {
  const { contractId } = await props.params;
  const { deal } = await props.searchParams;
  const dealId = typeof deal === 'string' && /^[0-9]{1,20}$/.test(deal) ? deal : undefined;
  const info = isContractId(contractId) ? await publicById(contractId).catch(() => null) : null;
  if (!info) {
    return (
      <main className="min-h-screen bg-[#08080a] text-stone-300 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="text-lg text-stone-200">Smart contract not found</p>
          <p className="text-sm text-stone-500">This link may be invalid, or the contract is not shown publicly.</p>
        </div>
      </main>
    );
  }
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 're-global.app';
  const proto = h.get('x-forwarded-proto') ?? 'https';
  const qr = await QRCode.toDataURL(`${proto}://${host}${verifyChainPath(info.contractId, dealId)}`, { width: 180, margin: 1, color: { dark: '#0e0e11', light: '#f5f1e8' } });
  const rows: [string, string][] = [
    ['Network', info.network], ['Status', info.status], ['Type', info.kind],
    ['Signatures required', `${info.required} of ${info.total}`], ['Code hash (wasm)', info.wasmHash || '—'],
  ];
  if (dealId) rows.push(['Deal number', dealId]);
  return (
    <main className="min-h-screen bg-[#08080a] py-10 px-4" style={{ backgroundImage: 'radial-gradient(circle at 50% 0%, rgba(201,162,39,0.06), transparent 60%)' }}>
      <div className="w-full max-w-[560px] mx-auto rounded-[2px] border border-amber-500/15 bg-[#0e0e11] p-6 text-stone-200">
        <p className="text-[11px] tracking-[0.2em] uppercase text-amber-400/90 mb-1.5">On-chain guarantee · {info.network}</p>
        <h1 className="text-[20px] font-semibold text-stone-50">{info.label || 'Escrow smart contract'}</h1>
        <p className="mt-3 break-all font-mono text-[12px] text-stone-300">{info.contractId}</p>
        <dl className="mt-4 space-y-1.5 text-[12.5px]">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-b border-white/[0.06] py-1.5">
              <dt className="text-stone-500">{k}</dt><dd className="break-all text-right font-mono text-stone-200">{v}</dd>
            </div>
          ))}
        </dl>
        <img src={qr} alt="QR" width={180} height={180} className="mt-5 rounded-[3px]" />
        <p className="mt-4 text-[11px] text-amber-300/90">{TEST_NOTICE}</p>
      </div>
    </main>
  );
}
