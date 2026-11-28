'use client';

import { useCallback, useEffect, useState } from 'react';
import { downloadCsv } from '@/lib/csv-download';
import { ARRIVAL_WINDOWS, type ArrivalDay, type StayRow } from '@/lib/arrivals';
import { adminApi, UnauthorizedError, Btn, Card, Stat, Badge } from './admin-ui';
import { useLabels } from './admin-lang';
import { ARRIVALS } from '@/lib/admin-panels-i18n';

type Data = { from: string; days: number; groups: ArrivalDay[]; totals: { arrivals: number; departures: number; guests: number } };

function Row({ r, kind }: { r: StayRow; kind: 'in' | 'out' }) {
  const { t } = useLabels(ARRIVALS);
  return (
    <div className="rounded-lg bg-card p-2 text-xs text-foreground/80">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate font-semibold text-foreground">{r.propertyTitle}</span>
        <span className="shrink-0 text-muted-foreground">@{r.username}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 text-muted-foreground">
        <span>{t('nightsN', { n: r.nights })}</span>
        {r.guests ? <span>{t('guestsN', { n: r.guests })}</span> : null}
        <span dir="ltr">{kind === 'in' ? `→ ${r.end}` : `${r.start} →`}</span>
      </div>
      {r.note ? <p className="mt-1 whitespace-pre-line break-words text-yellow-200">💬 {r.note}</p> : null}
    </div>
  );
}

// Admin: who arrives and who leaves over the next few days, with the guests' special requests.
export default function ArrivalsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(ARRIVALS);
  const [days, setDays] = useState<number>(7);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');

  const load = useCallback((d: number) => {
    setError('');
    adminApi<Data>(`/api/admin/arrivals?days=${d}`)
      .then(setData)
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(() => { load(days); }, [days, load]);

  if (!data) return error ? <p className="text-sm text-red-300">❌ {error}</p> : null;
  const csv = data.groups.flatMap((g) => [
    ...g.arrivals.map((r) => [g.day, 'arrival', r.propertyTitle, r.username, r.nights, r.guests ?? '', r.note ?? '']),
    ...g.departures.map((r) => [g.day, 'departure', r.propertyTitle, r.username, r.nights, r.guests ?? '', '']),
  ]);
  return (
    <Card title={t('title')} right={csv.length ? <Btn small onClick={() => downloadCsv('arrivals', ['day', 'type', 'property', 'guest', 'nights', 'guests', 'request'], csv)}>⬇️ CSV</Btn> : null}>
      <div className="mb-3 flex gap-2">
        {ARRIVAL_WINDOWS.map((w) => (
          <Btn key={w} small kind={w === days ? 'gold' : 'ghost'} onClick={() => setDays(w)}>{t('windowDays', { n: w })}</Btn>
        ))}
      </div>
      <div className="mb-3 grid grid-cols-3 gap-2">
        <Stat label={t('arrivals')} value={data.totals.arrivals} />
        <Stat label={t('departures')} value={data.totals.departures} />
        <Stat label={t('guestsArriving')} value={data.totals.guests} />
      </div>
      {error && <p className="mb-2 text-xs text-red-300">❌ {error}</p>}
      {data.groups.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t('none')}</p>
      ) : (
        <div className="space-y-3">
          {data.groups.map((g) => (
            <div key={g.day} className="rounded-xl border border-border bg-card p-3">
              <p className="mb-2 flex items-center gap-2 text-sm font-bold text-foreground" dir="ltr">{g.day}{g.day === data.from ? <Badge tone="gold">{t('today')}</Badge> : null}</p>
              <div className="space-y-2">
                {g.arrivals.length > 0 && <p className="text-xs font-semibold text-green-300">{t('arrivalsHead', { n: g.arrivals.length })}</p>}
                {g.arrivals.map((r) => <Row key={`in-${r.id}`} r={r} kind="in" />)}
                {g.departures.length > 0 && <p className="text-xs font-semibold text-orange-300">{t('departuresHead', { n: g.departures.length })}</p>}
                {g.departures.map((r) => <Row key={`out-${r.id}`} r={r} kind="out" />)}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
