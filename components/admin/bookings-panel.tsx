'use client';

import { useCallback, useEffect, useState } from 'react';
import { downloadCsv } from '@/lib/csv-download';
import { adminApi, UnauthorizedError, Btn, Card, Stat, Badge, LoadState } from './admin-ui';
import { useLabels } from './admin-lang';
import { BOOKINGS } from '@/lib/admin-panels-i18n';

type Booking = { id: string; propertyTitle: string; propertyType: string; username: string; start: string; end: string; nights: number; amount: number; currency?: string; status: string; guests?: number; note?: string };
type Data = { totals: { confirmed: number; upcoming: number; nights: number; revenue: number; review: number }; bookings: Booking[] };

type Key = keyof typeof BOOKINGS;
const isKey = (k: string): k is Key => k in BOOKINGS;

// Admin view of dated bookings (rent / hotel): what is booked, what needs a look, and cancel + refund.
export default function BookingsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(BOOKINGS);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    adminApi<Data>('/api/admin/bookings')
      .then(setData)
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(() => { load(); }, [load]);

  const cancel = async (b: Booking) => {
    const card = b.currency && b.currency !== 'Pi';
    if (!window.confirm(card ? t('confirmCard', { name: b.username, amount: b.amount, currency: b.currency ?? '' }) : t('confirmPi', { name: b.username, amount: b.amount }))) return;
    setBusy(b.id); setError('');
    try {
      await adminApi('/api/admin/bookings', { method: 'PATCH', body: JSON.stringify({ id: b.id }) });
      load();
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message);
    } finally { setBusy(''); }
  };

  if (!data) return <LoadState error={error} retry={() => { setError(''); load(); }} />;
  if (!data.bookings.length) return null;
  const { totals } = data;
  return (
    <Card title={t('title')} right={<Btn small onClick={() => downloadCsv('bookings', ['id', 'property', 'guest', 'start', 'end', 'nights', 'amount', 'status', 'request'], data.bookings.map((x) => [x.id, x.propertyTitle, x.username, x.start, x.end, x.nights, x.amount, x.status, x.note ?? '']))}>⬇️ CSV</Btn>}>
      {error && <p className="mb-2 text-xs text-red-300">❌ {error}</p>}
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label={t('confirmed')} value={totals.confirmed} />
        <Stat label={t('upcoming')} value={totals.upcoming} />
        <Stat label={t('nights')} value={totals.nights} />
        <Stat label={t('revenue')} value={`${totals.revenue} π`} />
      </div>
      {totals.review > 0 && (
        <div className="mb-3 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
          {t('reviewWarn', { n: totals.review })}
        </div>
      )}
      <div className="space-y-2">
        {data.bookings.slice(0, 30).map((b) => (
          <div key={b.id} className="rounded-xl border border-border bg-card p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 truncate font-bold text-foreground">{b.propertyTitle}</p>
              <span className="shrink-0 text-xs text-foreground/80">{b.amount} {b.currency && b.currency !== 'Pi' ? b.currency : 'π'}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              <Badge tone={b.status === 'confirmed' ? 'green' : b.status === 'review' ? 'red' : 'gray'}>{isKey(`status_${b.status}`) ? t(`status_${b.status}` as Key) : b.status}</Badge>
              <span>@{b.username}</span>
              <span dir="ltr">{b.start} → {b.end}</span>
              <span>{t('nightsN', { n: b.nights })}</span>
              {b.guests ? <span>{t('guestsN', { n: b.guests })}</span> : null}
            </div>
            {b.note ? <p className="mt-2 whitespace-pre-line break-words rounded-lg bg-muted p-2 text-xs text-yellow-200">💬 {b.note}</p> : null}
            {(b.status === 'confirmed' || b.status === 'review') && (
              <div className="mt-2"><Btn small kind="danger" onClick={() => cancel(b)} disabled={busy === b.id}>{t('cancelBtn')}</Btn></div>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
