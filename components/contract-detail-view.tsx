'use client';
import { formatMoney, formatNumber } from '@/lib/format';
import { useState } from 'react';
import { a11yLabels } from '@/lib/a11y-labels';
import { ShieldCheck, Key, FileText, Copy, Check, ChevronDown, ScanLine, X } from 'lucide-react';
import type { SmartContract } from '@/lib/firebase-database';
import { contractKind, KIND_ICON, KIND_LABELS, KIND_TITLE, KIND_PARTY } from '@/lib/contract-kind';
import { Download } from 'lucide-react';
import { useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import type { NavLanguage } from '@/lib/nav-i18n';
import { buyerDisplayFromText, buyerHandleFromText, isCardContractText } from '@/lib/contract-identity';
import { translateContract, contractDir, CONTRACT_LANGS } from '@/lib/contract-translations';
import { ContractPrivateCard } from '@/components/contract-private-card';
import { proofPath, verifyChainPath } from '@/lib/onchain-link';
import { useOnchainInfo } from '@/components/use-onchain-info';
import { cv, kindPartyLabel, kindTitleLabel, contractStatusLabel, type ContractViewLabelKey } from '@/lib/contract-view-labels';
import { floorLabel } from '@/lib/project-structure';

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-start justify-between gap-3 py-2.5 border-b border-white/[0.06] last:border-0">
      <span className="text-[10.5px] uppercase tracking-[0.14em] text-stone-500 pt-0.5 shrink-0 w-28">{label}</span>
      <button
        onClick={async () => { try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1200); } catch {} }}
        className="group flex items-center gap-2 text-right font-mono text-[11.5px] text-stone-300 hover:text-amber-300 transition-colors"
      >
        <span className="break-all">{value}</span>
        {copied ? <Check size={12} className="text-emerald-400 shrink-0" /> : <Copy size={12} className="shrink-0 opacity-0 group-hover:opacity-60" />}
      </button>
    </div>
  );
}

function Seal() {
  return (
    <div className="relative w-[76px] h-[76px] shrink-0">
      <svg viewBox="0 0 100 100" className="w-full h-full">
        <circle cx="50" cy="50" r="47" fill="none" stroke="#c9a227" strokeWidth="1.2" opacity="0.55" />
        <circle cx="50" cy="50" r="40" fill="none" stroke="#c9a227" strokeWidth="0.6" opacity="0.35" strokeDasharray="1.5 3" />
        <path id="sealArc" d="M 50 12 A 38 38 0 1 1 49.9 12" fill="none" />
        <text fontSize="6.2" fill="#d4af37" letterSpacing="2.3" fontFamily="ui-monospace, monospace">
          <textPath href="#sealArc" startOffset="1%">TITLE KEY · RE GLOBAL · VERIFIED ·</textPath>
        </text>
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <Key size={22} className="text-amber-400 -rotate-45" strokeWidth={1.5} />
      </div>
    </div>
  );
}

function VerifyQR({ contractId, size = 84 }: { contractId: string; size?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvasRef.current) return;
    const value = `${typeof window !== 'undefined' ? window.location.origin : 'https://re-global.app'}/verify/${contractId}`;
    QRCode.toCanvas(canvasRef.current, value, {
      width: size,
      margin: 1,
      color: { dark: '#0e0e11', light: '#f5f1e8' },
    }).catch((e) => console.error('[VerifyQR] generation error:', e));
  }, [contractId, size]);
  return <canvas ref={canvasRef} width={size} height={size} className="rounded-[2px]" />;
}

function ChainQR({ path, size = 70 }: { path: string; size?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvasRef.current) return;
    const value = `${typeof window !== 'undefined' ? window.location.origin : 'https://re-global.app'}${path}`;
    QRCode.toCanvas(canvasRef.current, value, { width: size, margin: 1, color: { dark: '#0e0e11', light: '#f5f1e8' } }).catch((e) => console.error('[ChainQR] generation error:', e));
  }, [path, size]);
  return <canvas ref={canvasRef} width={size} height={size} className="rounded-[2px]" />;
}

export function ContractDetailView({ contract, onClose, language = 'en' }: { contract: SmartContract; onClose?: () => void; language?: NavLanguage }) {
  const [showFullText, setShowFullText] = useState(false);
  const [textLang, setTextLang] = useState<NavLanguage>(language);
  const isSigned = Boolean(contract.contractHash && contract.platformSignature);
  const buyer = buyerDisplayFromText(contract.contractText);
  const buyerHandle = buyerHandleFromText(contract.contractText) ?? contract.buyerUsername;
  const [, setIsGeneratingPdf] = useState(false);
  const chain = useOnchainInfo(contract.onchain?.contractId);
  const chainDeal = chain && contract.onchain?.contractId === chain.contractId ? contract.onchain?.dealId : undefined;

  const downloadPdf = async () => {
    setIsGeneratingPdf(true);
    try {
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const margin = 48;
    let y = margin;
    const lineHeight = 16;
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const maxWidth = pageWidth - margin * 2;
    const fingerprint = `${contract.id}-${(contract.contractHash || '').slice(0, 12)}`;

    const drawWatermark = () => {
      doc.saveGraphicsState();
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore - GState exists on jsPDF instance at runtime
      doc.setGState(new (doc as any).GState({ opacity: 0.07 }));
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(120, 90, 20);
      const stampText = `RE GLOBAL · VERIFIED · ${fingerprint}`;
      for (let row = 0; row < 10; row++) {
        for (let col = 0; col < 3; col++) {
          doc.text(stampText, col * 260 - 40, row * 100 + 60, { angle: 35 });
        }
      }
      doc.restoreGraphicsState();
    };

    const drawFooter = () => {
      const pageNum = doc.getNumberOfPages();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(140, 140, 140);
      const footerY = pageHeight - 24;
      doc.text(`Document hash: ${contract.contractHash || 'N/A'}`, margin, footerY);
      doc.text(`Platform key: ${contract.platformPublicKey || 'N/A'}`, margin, footerY + 9);
      doc.text(`Page ${pageNum}`, pageWidth - margin - 40, footerY);
    };

    drawWatermark();

    // jsPDF's built-in fonts have no Arabic glyphs (the name came out as symbols). A line that contains Arabic is drawn by the browser
    // (which shapes and orders Arabic correctly) and placed in the PDF as an image; every other line stays real text.
    const ARABIC = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
    const writeShaped = (text: string, size: number, bold: boolean): boolean => {
      const scale = 3;
      const maxPx = Math.floor(maxWidth * scale);
      const lhPx = lineHeight * scale;
      const font = `${bold ? 'bold ' : ''}${size * scale}px "Noto Naskh Arabic","Noto Sans Arabic",Tahoma,Arial,sans-serif`;
      const measure = document.createElement('canvas').getContext('2d');
      if (!measure) return false;
      measure.font = font;
      const rows: string[] = [];
      for (const para of text.split('\n')) {
        let cur = '';
        for (const w of para.split(' ')) {
          const t = cur ? `${cur} ${w}` : w;
          if (cur && measure.measureText(t).width > maxPx) { rows.push(cur); cur = w; } else cur = t;
        }
        rows.push(cur);
      }
      for (const row of rows) {
        if (y > pageHeight - margin - 20) { drawFooter(); doc.addPage(); y = margin; drawWatermark(); }
        if (row) {
          const c = document.createElement('canvas');
          c.width = maxPx; c.height = lhPx;
          const ctx = c.getContext('2d');
          if (!ctx) return false;
          ctx.font = font; ctx.fillStyle = '#141414'; ctx.textBaseline = 'alphabetic'; ctx.direction = 'ltr';
          ctx.fillText(row, 0, lhPx * 0.75);
          doc.addImage(c.toDataURL('image/png'), 'PNG', margin, y - lineHeight * 0.75, maxWidth, lineHeight);
        }
        y += lineHeight;
      }
      return true;
    };

    const writeLine = (text: string, size = 11, bold = false) => {
      if (ARABIC.test(text) && writeShaped(text, size, bold)) return;
      doc.setFontSize(size);
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setTextColor(20, 20, 20);
      const lines = doc.splitTextToSize(text, maxWidth);
      lines.forEach((line: string) => {
        if (y > pageHeight - margin - 20) {
          drawFooter();
          doc.addPage();
          y = margin;
          drawWatermark();
        }
        doc.text(line, margin, y);
        y += lineHeight;
      });
    };

    writeLine(KIND_TITLE[contractKind(contract)].toUpperCase(), 14, true);
    writeLine('Status: PILOT / TESTNET — Pending UAE Legal Review', 9);
    y += 6;
    writeLine(contract.propertyTitle, 13, true);
    writeLine(`Contract No: ${contract.id}`);
    if (contract.unit) writeLine(`Unit: ${contract.unit.code} · No. ${contract.unit.number} · Floor ${contract.unit.floorCode}${contract.unit.building ? ` · Building ${contract.unit.building}` : ''}`);
    writeLine(`Type: ${KIND_LABELS.en[contractKind(contract)]}   Amount: ${contract.amount} ${contract.currency}   Status: ${contract.status}`);
    y += 10;
    writeLine('SIGNATURES', 11, true);
    writeLine(`${KIND_PARTY[contractKind(contract)]}: @${buyerHandleFromText(contract.contractText) ?? contract.buyerUsername}`);
    const who = buyerDisplayFromText(contract.contractText);
    if (who) writeLine(`${who.kind === 'name' ? 'Name on record' : 'Personal invite code'}: ${who.value}`);
    if (contract.paymentId) writeLine(`Payment ID: ${contract.paymentId}`);
    if (contract.txid) writeLine(`Transaction ID: ${contract.txid}`);
    if (contract.chainRecord) writeLine(`Purchase recorded on Pi Testnet: ${contract.chainRecord.hash} (contract ${contract.chainRecord.contractId})`);
    if (contract.chainRecord?.voidHash) writeLine(`Record voided: ${contract.chainRecord.voidHash}`);
    if (chain) {
      y += 6;
      writeLine('ON-CHAIN GUARANTEE (TEST NETWORK)', 11, true);
      writeLine(`Smart contract: ${chain.contractId}`);
      writeLine(`Network: ${chain.network}   Signatures needed: ${chain.required} of ${chain.total}`);
      if (chainDeal) writeLine(`Deal number: ${chainDeal}`);
      writeLine(`Verify: ${typeof window !== 'undefined' ? window.location.origin : 'https://re-global.app'}${verifyChainPath(chain.contractId, chainDeal)}`);
    }
    y += 6;
    writeLine(`Platform: ${contract.sellerUsername}`);
    if (contract.platformPublicKey) writeLine(`Public key: ${contract.platformPublicKey}`);
    if (contract.contractHash) writeLine(`Document hash: ${contract.contractHash}`);

    try {
      const verifyUrl = `${typeof window !== 'undefined' ? window.location.origin : 'https://re-global.app'}/verify/${contract.id}`;
      const qrDataUrl = await QRCode.toDataURL(verifyUrl, { width: 200, margin: 1, color: { dark: '#0e0e11', light: '#ffffff' } });
      const qrSize = 90;
      if (y > pageHeight - margin - qrSize - 30) { drawFooter(); doc.addPage(); y = margin; drawWatermark(); }
      y += 12;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(20, 20, 20);
      doc.text('LINKED VERIFICATION', margin, y);
      y += 14;
      doc.addImage(qrDataUrl, 'PNG', margin, y, qrSize, qrSize);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      const captionX = margin + qrSize + 14;
      const captionWidth = maxWidth - qrSize - 14;
      const captionLines = doc.splitTextToSize(
        `Scan to open the public, no-login record for ${contract.propertyTitle} — this contract and its property.`,
        captionWidth
      );
      let capY = y + 12;
      captionLines.forEach((line: string) => { doc.text(line, captionX, capY); capY += 12; });
      doc.setTextColor(120, 120, 120);
      doc.setFontSize(7.5);
      doc.text(verifyUrl, captionX, capY + 4);
      y += qrSize + 16;
    } catch (e) {
      console.error('[downloadPdf] QR generation failed:', e);
    }

    if (contract.contractText) {
      y += 10;
      writeLine('FULL CONTRACT TEXT', 11, true);
      writeLine(contract.contractText, 9.5);
    }

    drawFooter();

    const filename = `RE-Global-Contract-${contract.id}.pdf`;
    try {
      // Primary path: works in normal desktop/mobile browsers
      doc.save(filename);
    } catch (saveErr) {
      console.error('[downloadPdf] doc.save failed, falling back to blob URL:', saveErr);
      try {
        // Fallback for restricted in-app webviews (e.g. Pi Browser) that block
        // the anchor-click download trick used internally by doc.save()
        const blob = doc.output('blob');
        const blobUrl = URL.createObjectURL(blob);
        const opened = window.open(blobUrl, '_blank');
        if (!opened) {
          window.location.href = blobUrl;
        }
      } catch (blobErr) {
        console.error('[downloadPdf] blob fallback failed, falling back to data URI:', blobErr);
        try {
          const dataUri = doc.output('datauristring');
          window.open(dataUri, '_blank');
        } catch (dataErr) {
          console.error('[downloadPdf] all fallbacks failed:', dataErr);
          alert('تعذر تنزيل الملف داخل هذا المتصفح. جرّب فتح الصفحة في متصفح خارجي (Safari أو Chrome) بدل متصفح Pi الداخلي.');
        }
      }
    }
    } catch (err) {
      console.error('[downloadPdf] generation failed:', err);
      alert('حدث خطأ أثناء إنشاء ملف PDF. حاول مرة أخرى.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <div className="w-full max-w-[560px] mx-auto">
      <div className="flex items-center justify-between mb-4 px-1">
        <span className="inline-flex items-center gap-1.5 text-[10.5px] uppercase tracking-[0.14em] text-amber-500/80">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" /> Pilot · Testnet
        </span>
        {onClose && (
          <button onClick={onClose} aria-label={a11yLabels(language).close} className="p-1.5 rounded-md hover:bg-white/10 text-stone-400">
            <X size={16} />
          </button>
        )}
      </div>

      <div className="relative rounded-[2px] border border-amber-500/15 bg-[#0e0e11] shadow-[0_0_0_1px_rgba(255,255,255,0.02),0_30px_60px_-25px_rgba(0,0,0,0.8)]">
        <div className="absolute -top-px -left-px w-5 h-5 border-t border-l border-amber-400/40" />
        <div className="absolute -top-px -right-px w-5 h-5 border-t border-r border-amber-400/40" />

        <div className="px-6 pt-6 pb-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[11px] tracking-[0.2em] uppercase text-amber-400/90 mb-1.5">{kindTitleLabel(contractKind(contract), language)}</p>
              <h1 className="text-[22px] leading-tight text-stone-50 font-semibold">{contract.propertyTitle}</h1>
              <p className="mt-1 text-[12.5px] text-stone-500">{cv('contractNo', language)} <span className="font-mono text-stone-400">{contract.id}</span></p>
            </div>
            <Seal />
          </div>

          <button
            onClick={downloadPdf}
            className="mt-4 w-full inline-flex items-center justify-center gap-2 text-[12.5px] text-stone-950 bg-amber-400 hover:bg-amber-300 transition-colors rounded-[3px] py-2.5 font-medium"
          >
            <Download size={14} /> {cv('downloadPdf', language)}
          </button>

          <div className="mt-5 grid grid-cols-3 gap-2.5">
            <div className="rounded-[3px] bg-white/[0.03] border border-white/[0.06] px-2.5 py-2">
              <p className="text-[9.5px] uppercase tracking-wider text-stone-500 mb-0.5">{cv('type', language)}</p>
              <p className="text-[13px] text-stone-200">{KIND_ICON[contractKind(contract)]} {(KIND_LABELS[language] ?? KIND_LABELS.en)[contractKind(contract)]}</p>
            </div>
            <div className="rounded-[3px] bg-white/[0.03] border border-white/[0.06] px-2.5 py-2">
              <p className="text-[9.5px] uppercase tracking-wider text-stone-500 mb-0.5">{cv('amount', language)}</p>
              <p className="text-[13px] text-amber-300 font-medium">{formatMoney(contract.amount, contract.currency, language)}</p>
            </div>
            <div className="rounded-[3px] bg-white/[0.03] border border-white/[0.06] px-2.5 py-2">
              <p className="text-[9.5px] uppercase tracking-wider text-stone-500 mb-0.5">{cv('status', language)}</p>
              <p className="text-[13px] text-emerald-400 capitalize">{contractStatusLabel(contract.status, language)}</p>
            </div>
          </div>
        </div>

        {contract.unit && (
          <dl className="mx-6 mb-1 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {([
              ['unitCode', contract.unit.code],
              ['unitNumber', formatNumber(contract.unit.number, language)],
              ['unitFloor', floorLabel(contract.unit.floorCode, language)],
              ...(contract.unit.building ? [['unitBuilding', contract.unit.building]] : []),
            ] as [ContractViewLabelKey, string][]).map(([k, v]) => (
              <div key={k} className="rounded-[3px] bg-white/[0.03] border border-white/[0.06] px-2.5 py-2">
                <dt className="text-[9.5px] uppercase tracking-wider text-stone-500 mb-0.5">{cv(k, language)}</dt>
                <dd className="text-[12px] text-stone-200 break-all" dir="auto">{v}</dd>
              </div>
            ))}
          </dl>
        )}

        <div className="px-6 py-5 space-y-4">
          <p className="text-[10.5px] uppercase tracking-[0.14em] text-stone-500">{cv('signatures', language)}</p>

          <div className="rounded-[4px] border border-white/[0.06] bg-white/[0.02] p-3.5">
            <div className="flex items-center justify-between mb-2.5">
              <div>
                <p className="text-[10.5px] text-stone-500">{cv('partyA', language, { role: kindPartyLabel(contractKind(contract), language) })}</p>
                <p className="text-[14px] text-stone-100 font-medium">@{buyerHandle}</p>
                {buyer && (
                  <p className="mt-0.5 text-[11.5px] text-stone-400">
                    {cv(buyer.kind === 'name' ? 'nameOnRecord' : 'inviteCode', language)}: <span dir="ltr" className="text-stone-200">{buyer.value}</span>
                  </p>
                )}
              </div>
              {contract.paymentId && (
                <span className="inline-flex items-center gap-1 text-[10.5px] text-emerald-400 bg-emerald-400/10 rounded-full px-2 py-0.5">
                  <Check size={10} /> {cv(isCardContractText(contract.contractText) ? 'verifiedCard' : 'verifiedPi', language)}
                </span>
              )}
            </div>
            {contract.paymentId && <CopyField label={cv('paymentId', language)} value={contract.paymentId} />}
            {contract.txid && <CopyField label={cv('transactionId', language)} value={contract.txid} />}
            {contract.chainRecord && <CopyField label={cv('saleOnChain', language)} value={contract.chainRecord.hash} />}
            {contract.chainRecord?.voidHash && <CopyField label={cv('saleVoided', language)} value={contract.chainRecord.voidHash} />}
          </div>

          <div className="rounded-[4px] border border-amber-500/15 bg-amber-500/[0.03] p-3.5">
            <div className="flex items-center justify-between mb-2.5">
              <div>
                <p className="text-[10.5px] text-stone-500">{cv('partyB', language)}</p>
                <p className="text-[14px] text-stone-100 font-medium">{contract.sellerUsername}</p>
              </div>
              {isSigned ? (
                <span className="inline-flex items-center gap-1 text-[10.5px] text-amber-300 bg-amber-400/10 rounded-full px-2 py-0.5">
                  <ShieldCheck size={10} /> {cv('edSigned', language)}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[10.5px] text-stone-500 bg-white/5 rounded-full px-2 py-0.5">
                  {cv('notSigned', language)}
                </span>
              )}
            </div>
            {contract.platformPublicKey && <CopyField label={cv('publicKey', language)} value={contract.platformPublicKey} />}
            {contract.contractHash && <CopyField label={cv('documentHash', language)} value={contract.contractHash} />}
          </div>
        </div>

        <div className="mx-6 mb-5 rounded-[4px] border border-amber-500/15 bg-amber-500/[0.03] p-3.5 flex items-center gap-3.5">
          <div className="p-1.5 bg-[#f5f1e8] rounded-[3px] shrink-0">
            <VerifyQR contractId={contract.id} size={70} />
          </div>
          <div className="min-w-0">
            <p className="text-[10.5px] uppercase tracking-[0.12em] text-amber-300 mb-1">{cv('linkedVerification', language)}</p>
            <p className="text-[11.5px] text-stone-300 leading-snug">
              {cv('scanBefore', language)}<span className="text-stone-100">{contract.propertyTitle}</span>{cv('scanAfter', language)}
            </p>
            {contract.inspectionCertHash && (
              <p className="mt-1 text-[10.5px] text-emerald-400">{cv('certOnRecord', language)}</p>
            )}
          </div>
        </div>

        {chain && (
          <div className="mx-6 mb-5 rounded-[4px] border border-amber-500/15 bg-white/[0.02] p-3.5">
            <div className="flex items-center gap-3.5">
              <div className="p-1.5 bg-[#f5f1e8] rounded-[3px] shrink-0"><ChainQR path={verifyChainPath(chain.contractId, chainDeal)} size={70} /></div>
              <div className="min-w-0">
                <p className="text-[10.5px] uppercase tracking-[0.12em] text-amber-300 mb-1">{cv('chainTitle', language)}</p>
                <p className="text-[11.5px] text-stone-300 leading-snug">{cv('chainSigners', language, { k: chain.required, n: chain.total })}</p>
                <p className="mt-1 text-[10.5px] text-amber-400/90">{cv('chainTest', language)}</p>
              </div>
            </div>
            <div className="mt-2.5">
              <CopyField label={cv('chainContract', language)} value={chain.contractId} />
              {chainDeal && <CopyField label={cv('chainDeal', language)} value={chainDeal} />}
            </div>
            <p className="mt-1 text-[10.5px] text-stone-500">{cv('chainScan', language)}</p>
            <a href={proofPath(contract.id)} download className="mt-2.5 w-full inline-flex items-center justify-center gap-2 text-[12px] text-stone-200 border border-white/10 hover:bg-white/[0.04] transition-colors rounded-[3px] py-2">
              <Download size={13} /> {cv('chainDownload', language)}
            </a>
          </div>
        )}

        {isSigned && contract.id && <ContractPrivateCard contractId={contract.id} language={language} />}

        {contract.contractText && (
          <div className="px-6 pb-5">
            <button
              onClick={() => setShowFullText(v => !v)}
              className="w-full flex items-center justify-between text-left rounded-[4px] border border-white/[0.06] px-3.5 py-2.5 hover:bg-white/[0.02] transition-colors"
            >
              <span className="inline-flex items-center gap-2 text-[12.5px] text-stone-300">
                <FileText size={13} className="text-amber-400/80" /> {cv('fullText', language)}
              </span>
              <ChevronDown size={14} className={`text-stone-500 transition-transform ${showFullText ? 'rotate-180' : ''}`} />
            </button>
            {showFullText && (
              <div className="mt-2.5">
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {CONTRACT_LANGS.map(l => (
                    <button
                      key={l.code}
                      onClick={() => setTextLang(l.code)}
                      className={`px-2.5 py-1 rounded-[3px] text-[11px] border transition-colors ${textLang === l.code ? 'border-amber-400/60 text-amber-300 bg-amber-500/10' : 'border-white/[0.08] text-stone-400 hover:text-stone-200'}`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
                <pre dir={contractDir(textLang)} className="rounded-[4px] bg-black/40 border border-white/[0.05] p-3.5 text-[11.5px] leading-relaxed text-stone-400 whitespace-pre-wrap max-h-64 overflow-y-auto">
                  {translateContract(textLang, contract)}
                </pre>
              </div>
            )}
          </div>
        )}

        <div className="px-6 py-4 border-t border-white/[0.06] text-[10.5px] text-stone-600 flex items-center gap-1.5">
          <ScanLine size={11} /> Pending review under UAE Federal Decree-Law No. 46/2021.
        </div>
      </div>
    </div>
  );
}
