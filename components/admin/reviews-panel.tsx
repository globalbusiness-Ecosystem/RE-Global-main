'use client';

import { useCallback, useEffect, useState } from 'react';
import { REPLY_MAX } from '@/lib/review-reply';
import { REVIEW_FILTERS, countReviews, filterReviews, type ReviewFilter } from '@/lib/review-filters';
import { adminApi, UnauthorizedError, Btn, Card, Badge, LoadState } from './admin-ui';
import { useLabels } from './admin-lang';
import { REVIEWS } from '@/lib/admin-panels-i18n';

type Review = { id: string; propertyTitle: string; name: string; rating: number; comment: string; hidden: boolean; reply: string; reports: number; date: string };

const FILTER_KEY = { all: 'filter_all', reported: 'filter_reported', unanswered: 'filter_unanswered', hidden: 'filter_hidden' } as const satisfies Record<ReviewFilter, keyof typeof REVIEWS>;

// Admin: guest reviews of stays. A review can be hidden from the public page (and shown again); nothing is deleted.
export default function ReviewsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(REVIEWS);
  const [rows, setRows] = useState<Review[] | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [open, setOpen] = useState('');
  const [draft, setDraft] = useState('');

  const load = useCallback(() => {
    adminApi<{ reviews: Review[] }>('/api/admin/reviews')
      .then((d) => setRows(d.reviews || []))
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(() => { load(); }, [load]);

  const toggle = async (r: Review) => {
    setBusy(r.id); setError('');
    try {
      await adminApi('/api/admin/reviews', { method: 'PATCH', body: JSON.stringify({ id: r.id, hidden: !r.hidden }) });
      load();
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message);
    } finally { setBusy(''); }
  };

  const saveReply = async (r: Review, text: string) => {
    setBusy(r.id); setError('');
    try {
      await adminApi('/api/admin/reviews', { method: 'PATCH', body: JSON.stringify({ id: r.id, reply: text }) });
      setOpen('');
      load();
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message);
    } finally { setBusy(''); }
  };

  if (!rows) return <LoadState error={error} retry={() => { setError(''); load(); }} />;
  if (rows.length === 0) return null;
  const shown = filterReviews(rows, filter);
  return (
    <Card title={t('title', { n: rows.length })}>
      {error && <p className="mb-2 text-xs text-red-300">❌ {error}</p>}
      <div className="mb-3 flex flex-wrap gap-2" role="tablist" aria-label={t('filterAria')}>
        {REVIEW_FILTERS.map((f) => (
          <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1 text-xs ${filter === f ? 'border-yellow-500/60 bg-yellow-500/10 text-yellow-300' : 'border-border text-muted-foreground'}`}>
            {t(FILTER_KEY[f])} ({countReviews(rows, f)})
          </button>
        ))}
      </div>
      {shown.length === 0 && <p className="py-4 text-center text-xs text-muted-foreground">{t('emptyFilter')}</p>}
      <div className="space-y-2">
        {shown.map((r) => (
          <div key={r.id} className={`rounded-xl border border-border bg-card p-3 text-xs text-foreground/80 ${r.hidden ? 'opacity-60' : ''}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate font-semibold text-foreground">{r.propertyTitle}</span>
              <span className="shrink-0 text-yellow-400">{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</span>
            </div>
            {r.comment && <p className="mt-1 whitespace-pre-line break-words">{r.comment}</p>}
            {r.reply && open !== r.id && (
              <p className="mt-2 whitespace-pre-line break-words rounded-md border-s-2 border-yellow-500/60 bg-black/20 ps-2 py-1 text-foreground">↩ {r.reply}</p>
            )}
            {open === r.id && (
              <div className="mt-2 space-y-2">
                <textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={REPLY_MAX} rows={3} placeholder={t('replyPlaceholder')} aria-label={t('replyPlaceholder')}
                  className="w-full rounded-lg border border-border bg-sidebar p-2 text-xs text-foreground outline-none focus:border-yellow-500/60" />
                <div className="flex flex-wrap items-center gap-2">
                  <Btn small onClick={() => saveReply(r, draft)} disabled={busy === r.id}>{draft.trim() ? t('publish') : t('deleteReply')}</Btn>
                  <Btn small kind="ghost" onClick={() => setOpen('')}>{t('cancel')}</Btn>
                  <span className="text-[10px] text-muted-foreground">{draft.length}/{REPLY_MAX}</span>
                </div>
              </div>
            )}
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{r.name} · {r.date}</span>
              <span className="flex items-center gap-2">
                {r.reports > 0 && <Badge>🚩 {r.reports}</Badge>}
                {r.hidden && <Badge>{t('hiddenBadge')}</Badge>}
                <Btn small kind="ghost" onClick={() => { setOpen(r.id); setDraft(r.reply); }} disabled={busy === r.id}>{r.reply ? t('editReply') : t('reply')}</Btn>
                <Btn small kind="ghost" onClick={() => toggle(r)} disabled={busy === r.id}>{r.hidden ? t('show') : t('hide')}</Btn>
              </span>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
