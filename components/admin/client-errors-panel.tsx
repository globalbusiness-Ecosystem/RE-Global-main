'use client';

import { useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Empty, fmtDate } from './admin-ui';
import { useLabels } from './admin-lang';
import { SEC } from '@/lib/admin-panels-i18n';

type Row = { id: string; kind: string; message: string; stack: string; page: string; count: number; lastAt: string | null; firstAt: string | null };
type Key = keyof typeof SEC;
const isKey = (k: string): k is Key => k in SEC;

// Errors that visitors' browsers hit: one row per kind of error, with how often and where.
export default function ClientErrorsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(SEC);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  const show = () => {
    setOpen(true);
    if (rows) return;
    adminApi<{ rows: Row[] }>('/api/admin/client-errors')
      .then((d) => setRows(d.rows))
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  };

  if (!open) return <div className="text-center"><Btn kind="ghost" onClick={show}>{t('errOpen')}</Btn></div>;
  if (error) return <Empty>❌ {error}</Empty>;
  if (!rows) return <Empty>{t('loading')}</Empty>;
  return (
    <Card title={t('errOpen')}>
      <p className="mb-2 text-[11px] text-muted-foreground">{t('errIntro')}</p>
      {rows.length === 0 ? <Empty>{t('errNone')}</Empty> : rows.map((r) => (
        <div key={r.id} className="border-b border-border py-2 text-sm last:border-0">
          <span className="text-foreground" dir="ltr">{r.message}</span>
          <span className="mx-2 text-xs text-muted-foreground">{isKey(`kind_${r.kind}`) ? t(`kind_${r.kind}` as Key) : r.kind} · {r.count}×</span>
          <span className="block text-xs text-muted-foreground/70" dir="ltr">{r.page} · {fmtDate(r.lastAt, lang)}</span>
          {r.stack && <pre className="mt-1 whitespace-pre-wrap text-[10px] text-muted-foreground/70" dir="ltr">{r.stack}</pre>}
        </div>
      ))}
    </Card>
  );
}
