'use client';

import { useMemo } from 'react';
import { bannerStats, firstConcern, QUICK } from '@/lib/escrow-header';
import { fmtNum } from '@/lib/lab-overview';
import { NAV_EVENT } from '@/lib/admin-nav';
import { Badge } from './admin-ui';
import { useLabels } from './admin-lang';
import { ESCH } from '@/lib/admin-panels-i18n';

type Key = keyof typeof ESCH & string;
type Rows = Parameters<typeof bannerStats>[0];

// The banner on top of the Escrow section: which network the money is on, how many contracts are live, the one thing to look at first,
// and one-tap jumps to the screens the owner uses most. It only reads the list the section already loaded and switches tabs.
export default function EscrowHeader({ rows }: { rows: Rows }) {
  const { lang, t } = useLabels(ESCH);
  const b = useMemo(() => bannerStats(rows), [rows]);
  const concern = firstConcern(b);
  const go = (id: string) => window.dispatchEvent(new CustomEvent(NAV_EVENT, { detail: { storeKey: 'escrow', id } }));
  return (
    <section aria-label={t('title')} className="mb-3 overflow-hidden rounded-2xl border border-border bg-gradient-to-l from-card via-card to-input p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-bold text-foreground">{t('title')}</h2>
          {b.testnetOnly
            ? <Badge tone="gold">{t('testnet')}</Badge>
            : <Badge tone="red">{t('realNetwork')}</Badge>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <Badge tone="blue">{t('live', { n: fmtNum(b.live, lang) })}</Badge>
          <Badge tone="green">{t('visible', { n: fmtNum(b.visible, lang) })}</Badge>
          <Badge>{t('hidden', { n: fmtNum(b.hidden, lang) })}</Badge>
          {b.retired > 0 && <Badge>{t('retired', { n: fmtNum(b.retired, lang) })}</Badge>}
        </div>
      </div>
      {b.testnetOnly && <p className="mt-2 text-xs text-muted-foreground">{t('testnetNote')}</p>}
      {concern && <p className="mt-2 rounded-xl border border-yellow-500/40 bg-yellow-500/10 p-2.5 text-xs text-yellow-200" role="status">{t(`concern_${concern}` as Key)}</p>}
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={t('quick')}>
        {QUICK.map((q) => (
          <button key={q.id} type="button" onClick={() => go(q.id)} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]">
            <span aria-hidden>{q.icon}</span>{t(`go_${q.id}` as Key)}
          </button>
        ))}
      </div>
    </section>
  );
}
