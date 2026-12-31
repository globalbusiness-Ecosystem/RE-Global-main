'use client';
import { SECTIONS, type Section } from '@/lib/property-control';
import { formatMoney } from '@/lib/format';
import { PARTNERS } from '@/lib/admin-panels-i18n';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';

// One button per section. The dialog says what the price will mean there, since that changes with the section.
export function SectionSwitch({ current, price, currency, disabled, onMove }: { current: Section | null; price: number; currency: string; disabled?: boolean; onMove: (s: Section) => void }) {
  const { lang, t } = useLabels(PARTNERS);
  const fb = useFeedback();
  const move = async (s: Section) => {
    const label = t(`section_${s}`);
    if ((await fb.confirm({ title: t('moveAsk', { s: label }), body: t(`priceMeans_${s}`, { price: formatMoney(price, currency, lang) }), confirmLabel: label })).ok) onMove(s);
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1" role="group" aria-label={t('moveTo')}>
      <span className="text-xs text-muted-foreground">{t('moveTo')}</span>
      {SECTIONS.map((s) => (
        <button key={s} type="button" disabled={disabled || s === current} aria-pressed={s === current} onClick={() => void move(s)}
          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${s === current ? 'border-accent bg-accent text-black' : 'border-border text-foreground/80 disabled:opacity-50'}`}>
          {t(`section_${s}`)}
        </button>
      ))}
    </div>
  );
}
