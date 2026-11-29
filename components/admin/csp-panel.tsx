'use client';

import { useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Empty, fmtDate } from './admin-ui';
import { useLabels } from './admin-lang';
import { SEC } from '@/lib/admin-panels-i18n';

type Row = { id: string; directive: string; blocked: string; page: string; count: number; lastAt: string | null };

// Report-only content security policy: shows which outside sources the site really loads. Nothing is blocked.
export default function CspPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(SEC);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  const show = () => {
    setOpen(true);
    if (rows) return;
    adminApi<{ rows: Row[] }>('/api/admin/csp-reports')
      .then((d) => setRows(d.rows))
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  };

  if (!open) return <div className="text-center"><Btn kind="ghost" onClick={show}>{t('cspOpen')}</Btn></div>;
  if (error) return <Empty>❌ {error}</Empty>;
  if (!rows) return <Empty>{t('loading')}</Empty>;
  return (
    <Card title={t('cspOpen')}>
      <p className="mb-2 text-[11px] text-muted-foreground">{t('cspIntro')}</p>
      {rows.length === 0 ? <Empty>{t('cspNone')}</Empty> : rows.map((r) => (
        <div key={r.id} className="border-b border-border py-2 text-sm last:border-0">
          <span className="text-foreground" dir="ltr">{r.blocked}</span>
          <span className="mx-2 text-xs text-muted-foreground" dir="ltr">{r.directive} · {r.count}×</span>
          <span className="block text-xs text-muted-foreground/70" dir="ltr">{r.page} · {fmtDate(r.lastAt, lang)}</span>
        </div>
      ))}
    </Card>
  );
}
