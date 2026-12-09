'use client';

import { useEffect, useState } from 'react';
import { CreditCard } from 'lucide-react';
import { PREVIEW_I18N } from '@/lib/money-preview-i18n';
import type { FeeKind, Payer, Rail } from '@/lib/money-plan';
import { PropertyGuard } from '@/components/guard-card';

type Preview = { rails: Rail[]; fee: { bps: number; payer: Payer } };

// Payment methods and the service fee for the listing's country. Shows nothing unless the platform is in a real-money mode
// and the owner has opened this country (the server answers { preview: false } otherwise).
export function PaymentPreview({ country, kind, language, propertyId }: { country?: string; kind: FeeKind; language: string; propertyId?: string }) {
  const [d, setD] = useState<Preview | null>(null);
  useEffect(() => {
    let alive = true;
    setD(null);
    fetch(`/api/money-preview?country=${encodeURIComponent(country || '')}&kind=${kind}`)
      .then((r) => r.json())
      .then((x) => { if (alive && x?.preview === true) setD(x as Preview); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [country, kind]);
  if (!d) return null;
  const S = (PREVIEW_I18N as Record<string, (typeof PREVIEW_I18N)['en']>)[language] ?? PREVIEW_I18N.en;
  const rtl = language in { ar: 1, ur: 1 };
  const methods = d.rails.map((r) => S[`rail_${r}` as const]).join(rtl ? '، ' : ', ');
  const pct = String(d.fee.bps / 100);
  const feeText = d.fee.bps === 0 ? S.noFee : S.fee.replace('{pct}', pct).replace('{payer}', S[`payer_${d.fee.payer}` as const]);
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-gray-300 flex gap-2" dir={rtl ? 'rtl' : 'ltr'}>
      <CreditCard className="w-4 h-4 shrink-0 text-accent mt-0.5" />
      <div className="space-y-1">
        <p className="font-semibold">{S.title}</p>
        <p>{S.methods.replace('{methods}', methods)}</p>
        <p>{feeText}</p>
        <p className="opacity-70">{S.note}</p>
        {propertyId && <PropertyGuard propertyId={propertyId} language={language} pay />}
      </div>
    </div>
  );
}
