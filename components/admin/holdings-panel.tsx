'use client';

import { useCallback, useEffect, useState } from 'react';
import { downloadCsv } from '@/lib/csv-download';
import { adminApi, UnauthorizedError, Btn, Card, Stat, Badge, fmtDate } from './admin-ui';
import { useLabels } from './admin-lang';
import { HOLDINGS } from '@/lib/admin-panels-i18n';

type Holding = { id: string; propertyTitle: string; username: string; shares: number; totalShares: number; amount: number; status: string; createdAt: string | null };
type Data = { totals: { confirmed: number; shares: number; volume: number; review: number }; holdings: Holding[] };

type Key = keyof typeof HOLDINGS;
const isKey = (k: string): k is Key => k in HOLDINGS;

// Admin view of shares bought from the platform: totals, cases needing a look, and cancel + refund.
export default function HoldingsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(HOLDINGS);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    adminApi<Data>('/api/admin/holdings')
      .then(setData)
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(() => { load(); }, [load]);

  const cancel = async (h: Holding) => {
    if (!window.confirm(t('confirm', { name: h.username, shares: h.shares, amount: h.amount }))) return;
    setBusy(h.id); setError('');
    try {
      await adminApi('/api/admin/holdings', { method: 'PATCH', body: JSON.stringify({ id: h.id }) });
      load();
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message);
    } finally { setBusy(''); }
  };

  if (!data) return error ? <p className="text-sm text-red-300">❌ {error}</p> : null;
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
      <div className="space-y-2">
        {data.holdings.slice(0, 30).map((h) => (
          <div key={h.id} className="rounded-xl border border-border bg-card p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 truncate font-bold text-foreground">{h.propertyTitle}</p>
              <span className="shrink-0 text-xs text-foreground/80">{h.amount} π</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              <Badge tone={h.status === 'confirmed' ? 'green' : h.status === 'review' ? 'red' : 'gray'}>{isKey(`status_${h.status}`) ? t(`status_${h.status}` as Key) : h.status}</Badge>
              <span>@{h.username}</span>
              <span>{t('sharesOf', { shares: h.shares, total: h.totalShares })}</span>
              <span>{fmtDate(h.createdAt, lang)}</span>
            </div>
            {(h.status === 'confirmed' || h.status === 'review') && (
              <div className="mt-2"><Btn small kind="danger" onClick={() => cancel(h)} disabled={busy === h.id}>{t('cancelBtn')}</Btn></div>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
