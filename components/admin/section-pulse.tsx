'use client';

import { useMemo } from 'react';
import type { AttentionItem } from '@/lib/attention-rules';
import { attentionSentence, pulseFor } from '@/lib/section-pulse';
import { fmtNum } from '@/lib/lab-overview';
import { useLabels } from './admin-lang';
import { ALERTS, SECP } from '@/lib/admin-panels-i18n';

// One slim line on top of a section: calm when nothing needs you there, amber or red with the first alerts when something does.
// It only shows what the Alerts tab already computed; the button opens that tab.
export default function SectionPulse({ items, tab, goto }: { items: AttentionItem[] | null; tab: string; goto: (tab: string) => void }) {
  const { lang, t } = useLabels(SECP);
  const { t: ta } = useLabels(ALERTS);
  const p = useMemo(() => (items ? pulseFor(items, tab) : null), [items, tab]);
  if (!p) return null; // not loaded yet: show nothing rather than a false "all good"
  if (p.total === 0) {
    return <p className="mb-3 flex items-center gap-2 rounded-xl border border-green-500/25 bg-green-500/10 px-3 py-1.5 text-xs text-green-200" role="status"><span aria-hidden>✅</span>{t('ok')}</p>;
  }
  const bad = p.urgent > 0;
  const has = (k: string) => k in ALERTS;
  return (
    <section aria-label={t('title')} className={`mb-3 rounded-xl border p-3 text-sm ${bad ? 'border-red-500/40 bg-red-500/10' : 'border-yellow-500/40 bg-yellow-500/10'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`font-bold ${bad ? 'text-red-100' : 'text-yellow-100'}`}><span aria-hidden>{bad ? '⛔' : '⚠️'}</span> {t('some', { n: fmtNum(p.total, lang) })}{bad && <span className="ms-2 text-xs font-semibold">{t('urgent', { n: fmtNum(p.urgent, lang) })}</span>}</p>
        <button type="button" onClick={() => goto('alerts')} className="rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-bold text-foreground transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]">{t('open')}</button>
      </div>
      <ul className="mt-2 space-y-1 text-xs leading-relaxed text-foreground/90">
        {p.top.map((it) => <li key={it.id}>• {attentionSentence(it, (k, v) => ta(k as keyof typeof ALERTS, v), has)}</li>)}
      </ul>
      {p.rest > 0 && <p className="mt-1 text-xs text-muted-foreground">{t('more', { n: fmtNum(p.rest, lang) })}</p>}
    </section>
  );
}
