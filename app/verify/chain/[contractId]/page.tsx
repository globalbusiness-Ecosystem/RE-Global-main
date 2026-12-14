import QRCode from 'qrcode';
import { headers } from 'next/headers';
import { isContractId } from '@/lib/escrow-config';
import { publicById } from '@/lib/onchain-public-server';
import { verifyChainPath } from '@/lib/onchain-link';
import { cv } from '@/lib/contract-view-labels';
import { ProtectionList } from '@/components/protection-list';
import { dirOf, languageLinks, pageRows, pickPageLanguage } from '@/lib/onchain-page';
import { readDeal } from '@/lib/chain-deal-server';
import { dealRows } from '@/lib/chain-deal-view';
import { dl } from '@/lib/chain-deal-labels';

export const dynamic = 'force-dynamic';

// Public page, no login: what anyone may know about a smart contract the owner chose to show. Seven languages, right-to-left where needed.
export default async function VerifyChainPage(props: { params: Promise<{ contractId: string }>; searchParams: Promise<{ deal?: string; lang?: string }> }) {
  const { contractId } = await props.params;
  const { deal, lang: langParam } = await props.searchParams;
  const h = await headers();
  const lang = pickPageLanguage(langParam, h.get('accept-language'));
  const dir = dirOf(lang);
  const dealId = typeof deal === 'string' && /^[0-9]{1,20}$/.test(deal) ? deal : undefined;
  const info = isContractId(contractId) ? await publicById(contractId).catch(() => null) : null;
  if (!info) {
    return (
      <main dir={dir} lang={lang} className="min-h-screen bg-[#08080a] text-stone-300 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="text-lg text-stone-200">{cv('chainNotFound', lang)}</p>
          <p className="text-sm text-stone-500">{cv('chainNotFoundHelp', lang)}</p>
        </div>
      </main>
    );
  }
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 're-global.app';
  const proto = h.get('x-forwarded-proto') ?? 'https';
  const qr = await QRCode.toDataURL(`${proto}://${host}${verifyChainPath(info.contractId, dealId)}`, { width: 180, margin: 1, color: { dark: '#0e0e11', light: '#f5f1e8' } });
  const rows = pageRows(info, lang, dealId);
  const detail = dealId ? await readDeal(info.contractId, dealId) : null;
  return (
    <main dir={dir} lang={lang} className="min-h-screen bg-[#08080a] py-10 px-4" style={{ backgroundImage: 'radial-gradient(circle at 50% 0%, rgba(201,162,39,0.06), transparent 60%)' }}>
      <div className="w-full max-w-[560px] mx-auto">
        <nav aria-label="Language" className="mb-3 flex flex-wrap justify-center gap-x-3 gap-y-1 text-[11px]">
          {languageLinks(lang, dealId).map((l) => (
            <a key={l.code} href={l.href} hrefLang={l.code} aria-current={l.current ? 'true' : undefined} className={l.current ? 'text-amber-300 underline' : 'text-stone-500 hover:text-stone-300'}>{l.native}</a>
          ))}
        </nav>
        <div className="rounded-[2px] border border-amber-500/15 bg-[#0e0e11] p-6 text-stone-200">
          <p className="text-[11px] tracking-[0.12em] uppercase text-amber-400/90 mb-1.5">{cv('chainTitle', lang)} · <bdi dir="ltr">{info.network}</bdi></p>
          <h1 className="text-[20px] font-semibold text-stone-50">{info.label || cv('chainDefaultName', lang)}</h1>
          <p className="mt-3 break-all font-mono text-[12px] text-stone-300 text-start" dir="ltr">{info.contractId}</p>
          <dl className="mt-4 space-y-1.5 text-[12.5px]">
            {rows.map((r) => (
              <div key={r.label} className="flex items-start justify-between gap-4 border-b border-white/[0.06] py-1.5">
                <dt className="shrink-0 text-stone-500">{r.label}</dt>
                <dd className={`min-w-0 break-all text-end text-stone-200 ${r.ltr ? 'font-mono' : ''}`}>{r.ltr ? <bdi dir="ltr">{r.value}</bdi> : r.value}</dd>
              </div>
            ))}
          </dl>
          {detail && (
            <section className="mt-4" aria-label={dl('dealSection', lang)}>
              <h2 className="text-[13px] font-semibold text-amber-300/90">{dl('dealSection', lang)}</h2>
              {detail.read === 'found' ? (
                <dl className="mt-2 space-y-1.5 text-[12.5px]">
                  {dealRows(detail.deal, lang).map((r, i) => (
                    <div key={i} className="flex items-start justify-between gap-4 border-b border-white/[0.06] py-1.5">
                      <dt className="shrink-0 text-stone-500">{r.label}</dt>
                      <dd className={`min-w-0 break-all text-end text-stone-200 ${r.ltr ? 'font-mono' : ''}`}>{r.ltr ? <bdi dir="ltr">{r.value}</bdi> : r.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="mt-2 text-[12px] text-stone-400">{detail.read === 'not_found' ? dl('dealMissing', lang) : dl('dealUnreadable', lang)}</p>
              )}
            </section>
          )}
          <p className="mt-3 text-[12px] text-stone-300">{cv('chainSigners', lang, { k: info.required, n: info.total })}</p>
          <div className="mt-3 text-[12px] text-stone-300"><ProtectionList info={info} language={lang} /></div>
          <div className="mt-5 flex items-center gap-3">
            <img src={qr} alt="QR" width={120} height={120} className="rounded-[3px]" />
            <p className="text-[11px] text-stone-500">{cv('chainScan', lang)}</p>
          </div>
          <p className="mt-4 text-[11px] text-amber-300/90">{cv('chainNotice', lang)}</p>
        </div>
      </div>
    </main>
  );
}
