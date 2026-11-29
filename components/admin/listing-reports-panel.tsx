'use client';

import { useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Empty, fmtDate } from './admin-ui';
import { useLabels } from './admin-lang';
import { DASH } from '@/lib/admin-panels-i18n';

type Row = { id: string; listingId: string; reason: string; details: string; email: string; createdAt: string | null };
type Key = keyof typeof DASH;
const isKey = (k: string): k is Key => k in DASH;

// Reports visitors sent about listings. Open the listing, decide, then close the report.
export default function ListingReportsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(DASH);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  const fail = (e: unknown) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e instanceof Error ? e.message : t('repError')));
  const show = () => {
    setOpen(true);
    if (rows) return;
    adminApi<{ rows: Row[] }>('/api/admin/listing-reports').then((d) => setRows(d.rows)).catch(fail);
  };
  const close = (id: string, status: 'resolved' | 'dismissed') => {
    adminApi('/api/admin/listing-reports', { method: 'PATCH', body: JSON.stringify({ id, status }) })
      .then(() => setRows((r) => (r ? r.filter((x) => x.id !== id) : r)))
      .catch(fail);
  };

  if (!open) return <div className="text-center"><Btn kind="ghost" onClick={show}>{t('repOpen')}</Btn></div>;
  if (error) return <Empty>❌ {error}</Empty>;
  if (!rows) return <Empty>{t('loading')}</Empty>;
  return (
    <Card title={t('repTitle')}>
      <p className="mb-2 text-[11px] text-muted-foreground">{t('repIntro')}</p>
      {rows.length === 0 ? <Empty>{t('repNone')}</Empty> : rows.map((r) => (
        <div key={r.id} className="border-b border-border py-2 text-sm last:border-0">
          <a href={`/p/${r.listingId}`} target="_blank" rel="noopener noreferrer" className="text-foreground underline" dir="ltr">{r.listingId}</a>
          <span className="mx-2 text-xs text-muted-foreground">{isKey(`reason_${r.reason}`) ? t(`reason_${r.reason}` as Key) : r.reason} · {fmtDate(r.createdAt, lang)}</span>
          {r.details && <p className="mt-1 text-xs text-muted-foreground">{r.details}</p>}
          {r.email && <p className="text-xs text-muted-foreground/70" dir="ltr">{r.email}</p>}
          <div className="mt-2 flex gap-2">
            <Btn small onClick={() => close(r.id, 'resolved')}>{t('repDone')}</Btn>
            <Btn small kind="ghost" onClick={() => close(r.id, 'dismissed')}>{t('repDismiss')}</Btn>
          </div>
        </div>
      ))}
    </Card>
  );
}
