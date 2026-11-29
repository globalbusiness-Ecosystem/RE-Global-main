'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Card, Empty } from './admin-ui';
import { useLabels } from './admin-lang';
import { ALERTS } from '@/lib/admin-panels-i18n';
import type { AttentionItem } from '@/lib/attention-rules';

type Key = keyof typeof ALERTS;
const isKey = (k: string): k is Key => k in ALERTS;

const TONE = {
  bad: { box: 'border-red-500/40 bg-red-500/10 hover:bg-red-500/15', icon: '⛔', text: 'text-red-100', chip: 'bg-red-500/20 text-red-200' },
  warn: { box: 'border-yellow-500/40 bg-yellow-500/10 hover:bg-yellow-500/15', icon: '⚠️', text: 'text-yellow-100', chip: 'bg-yellow-500/20 text-yellow-200' },
} as const;

// "Needs your attention": settings that stop payments or contracts, cases waiting for a review, and money owed.
// Urgent items (they stop money or contracts) come first, in one list on a phone and two columns on a laptop.
export default function AttentionPanel({ onUnauthorized, goto }: { onUnauthorized: () => void; goto: (tab: string) => void }) {
  const { t } = useLabels(ALERTS);
  const [items, setItems] = useState<AttentionItem[] | null>(null);

  useEffect(() => {
    adminApi<{ items: AttentionItem[] }>('/api/admin/attention')
      .then((d) => setItems(d.items))
      .catch((e) => { if (e instanceof UnauthorizedError) onUnauthorized(); });
  }, [onUnauthorized]);

  // The sentence of one item in the chosen language. An item the dictionary does not know keeps the server's own text.
  const sentence = (it: AttentionItem): string => {
    const key = it.id === 'chain-account' ? `a_chain-account_${String(it.vars?.kind ?? '')}` : `a_${it.id}`;
    if (!isKey(key)) return it.text;
    const v = { ...(it.vars ?? {}) };
    if (it.id === 'kyc-pending') {
      const h = Number(v.h ?? 0);
      v.age = h >= 48 ? t('kycAgeDays', { d: Math.floor(h / 24) }) : h >= 1 ? t('kycAgeHours', { h }) : '';
      v.late = v.late ? t('kycLate') : '';
    }
    return t(key, v);
  };

  if (!items) return <Empty>{t('loading')}</Empty>;
  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-green-500/30 bg-green-500/10 p-6 text-center">
        <p className="text-3xl" aria-hidden>✅</p>
        <p className="mt-1 font-bold text-green-300">{t('allGood')}</p>
        <p className="text-sm text-green-200/80">{t('allGoodSub')}</p>
      </div>
    );
  }
  const urgent = items.filter((i) => i.level === 'bad').length;
  const sorted = [...items.filter((i) => i.level === 'bad'), ...items.filter((i) => i.level !== 'bad')];
  return (
    <Card
      title={t('attTitle', { n: items.length })}
      right={urgent > 0 ? <span className="rounded-full bg-red-500/20 px-2.5 py-0.5 text-xs font-bold text-red-200">{t('urgent', { n: urgent })}</span> : undefined}
    >
      <ul className="grid gap-2 lg:grid-cols-2">
        {sorted.map((it) => {
          const tone = TONE[it.level === 'bad' ? 'bad' : 'warn'];
          return (
            <li key={it.id}>
              <button type="button" onClick={() => goto(it.tab)} className={`grid h-full w-full grid-cols-[1.5rem_1fr] items-start gap-2 rounded-xl border p-3 text-start text-sm transition ${tone.box}`}>
                <span aria-hidden>{tone.icon}</span>
                <span className="min-w-0">
                  <span className={`block leading-relaxed ${tone.text}`}>{sentence(it)}</span>
                  <span className={`mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${tone.chip}`}>
                    {t('open')} <span aria-hidden className="inline-block ltr:rotate-180">←</span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
