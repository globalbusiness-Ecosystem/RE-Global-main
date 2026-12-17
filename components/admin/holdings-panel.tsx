'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { downloadCsv } from '@/lib/csv-download';
import { adminApi, UnauthorizedError, Btn, Card, Stat, Badge, fmtDate, inputCls, LoadState } from './admin-ui';
import { useLabels } from './admin-lang';
import { HOLDINGS } from '@/lib/admin-panels-i18n';
import { canCancel, filterHoldings, PAGE, sharePercent, statusCounts } from '@/lib/holdings-view';
import { fmtNum } from '@/lib/lab-overview';
import { useFeedback } from './admin-feedback';

type Holding = { id: string; propertyTitle: string; username: string; shares: number; totalShares: number; amount: number; status: string; createdAt: string | null };
type Data = { totals: { confirmed: number; shares: number; volume: number; review: number }; holdings: Holding[] };

type Key = keyof typeof HOLDINGS;
const isKey = (k: string): k is Key => k in HOLDINGS;

// Admin view of shares bought from the platform: totals, cases needing a look, and cancel + refund.
export default function HoldingsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(HOLDINGS);
  const fb = useFeedback();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(PAGE);

  const load = useCallback(() => {
    adminApi<Data>('/api/admin/holdings')
      .then(setData)
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(() => { load(); }, [load]);

  const counts = useMemo(() => statusCounts(data?.holdings ?? []), [data]);
  const rows = useMemo(() => filterHoldings(data?.holdings ?? [], { status, q }), [data, status, q]);

  const cancel = async (h: Holding) => {
    const ask = await fb.confirm({ title: t('cancelBtn'), body: t('confirm', { name: h.username, shares: h.shares, amount: h.amount }), confirmLabel: t('cancelBtn'), danger: true });
    if (!ask.ok) return;
    setBusy(h.id); setError('');
    try {
      await adminApi('/api/admin/holdings', { method: 'PATCH', body: JSON.stringify({ id: h.id }) });
      load();
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message);
    } finally { setBusy(''); }
  };

  if (!data) return <LoadState error={error} retry={() => { setError(''); load(); }} />;
  if (!data.holdings.length) return null;
  const { totals } = data;
  return (
    <Card title={t('title')} right={<Btn small onClick={() => downloadCsv('share-purchases', ['id', 'property', 'buyer', 'shares', 'totalShares', 'amount', 'status', 'created'], data.holdings.map((x) => [x.id, x.propertyTitle, x.username, x.shares, x.totalShares, x.amount, x.status, x.createdAt ?? '']))}>⬇️ CSV</Btn>}>
      {error && <p className="mb-2 text-xs text-red-300">❌ {error}</p>}
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Stat label={t('confirmed')} value={totals.confirmed} />
        <Stat label={t('sold')} value={totals.shares} />
        <Stat label={t('volume')} value={`${totals.volume} π`} />
      </div>
      {totals.review > 0 && (
        <div className="mb-3 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
          {t('reviewWarn', { n: totals.review })}
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t('title')} className="flex flex-wrap gap-1.5">
          {(['all', 'review', 'confirmed', 'cancelled'] as const).map((k) => (
            <button key={k} type="button" aria-pressed={status === k} onClick={() => { setStatus(k); setShown(PAGE); }}
              className={`rounded-full border px-3 py-1 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${status === k ? 'border-accent bg-accent text-black' : 'border-border text-foreground hover:bg-muted'}`}>
              {k === 'all' ? t('filterAll') : t(`status_${k}` as Key)} <span className="tabular-nums opacity-80">{fmtNum(counts[k] ?? 0, lang)}</span>
            </button>
          ))}
        </div>
        <input value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} placeholder={t('search')} aria-label={t('search')} maxLength={80} className={`${inputCls} min-w-[12rem] flex-1 sm:max-w-xs`} />
      </div>
      {rows.length === 0 && <p className="rounded-xl border border-border bg-input p-3 text-center text-xs text-muted-foreground">{t('none')}</p>}
      <ul className="space-y-2">
        {rows.slice(0, shown).map((h) => (
          <li key={h.id} className={`grid items-center gap-x-4 gap-y-2 rounded-xl border bg-card p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto] ${h.status === 'review' ? 'border-red-500/50' : 'border-border'}`}>
            <div className="min-w-0">
              <p className="truncate font-bold text-foreground">{h.propertyTitle}</p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">@{h.username} · {fmtDate(h.createdAt, lang)}</p>
            </div>
            <div className="text-xs sm:text-end">
              <p className="font-bold tabular-nums text-foreground">{t('sharesOf', { shares: fmtNum(h.shares, lang), total: fmtNum(h.totalShares, lang) })}</p>
              <p className="text-muted-foreground">{t('share', { p: fmtNum(sharePercent(h.shares, h.totalShares), lang) })}</p>
            </div>
            <p className="text-base font-bold tabular-nums sm:text-end" style={{ color: 'var(--accent)' }}>{fmtNum(h.amount, lang)} π</p>
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <Badge tone={h.status === 'confirmed' ? 'green' : h.status === 'review' ? 'red' : 'gray'}>{isKey(`status_${h.status}`) ? t(`status_${h.status}` as Key) : h.status}</Badge>
              {canCancel(h.status) && <Btn small kind="ghost" onClick={() => cancel(h)} disabled={busy === h.id}>{t('cancelBtn')}</Btn>}
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{t('shownOf', { a: fmtNum(Math.min(shown, rows.length), lang), b: fmtNum(rows.length, lang) })}</span>
        {rows.length > shown && <Btn small kind="ghost" onClick={() => setShown(shown + PAGE)}>{t('more', { n: fmtNum(Math.min(PAGE, rows.length - shown), lang) })}</Btn>}
      </div>
    </Card>
  );
}
