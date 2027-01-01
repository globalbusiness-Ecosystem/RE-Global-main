'use client';

import { useEffect, useState } from 'react';
import { formatDateTime } from '@/lib/format';
import { problemsOf, type Report, type TxRow } from '@/lib/reconciliation';
import { adminApi, UnauthorizedError, Btn, Card } from './admin-ui';
import { useLabels } from './admin-lang';
import { RECON } from '@/lib/admin-panels-i18n';

// The result of the daily comparison with the network, and a button to run it now.
export default function ReconciliationCard({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t, lang } = useLabels(RECON);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const call = (init?: RequestInit) => {
    setBusy(true); setMsg('');
    adminApi<{ report: Report | null }>('/api/admin/reconciliation', init)
      .then((d) => setReport(d.report))
      .catch((e) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); })
      .finally(() => setBusy(false));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { call(); }, []);

  const list = (title: string, rows: TxRow[]) => rows.length > 0 && (
    <div className="mt-3">
      <h3 className="mb-1 text-xs font-bold">{title}</h3>
      <ul className="space-y-1">
        {rows.map((x) => <li key={x.hash} className="break-all font-mono text-[11px]" dir="ltr">{x.fn} · {x.hash}{x.error ? ` · ${x.error}` : ''}</li>)}
      </ul>
    </div>
  );
  const p = report ? problemsOf(report, Date.now()) : null;
  return (
    <Card title={t('daily')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('dailyIntro')}</p>
      {msg && <p className="mb-3 text-xs text-foreground/80" role="status">{msg}</p>}
      <p className="text-xs text-foreground">{report ? t('lastRun', { at: formatDateTime(report.atMs, lang) }) : t('never')}</p>
      {report && p && <p className="mb-2 text-xs text-foreground">{t('runSummary', { deals: p.deals, stale: p.stale, failed: p.failed, unchecked: report.deals.filter((d) => d.checkedMs !== report.atMs).length })}</p>}
      <Btn small onClick={() => call({ method: 'POST' })} disabled={busy}>{busy ? t('checking') : t('runNow')}</Btn>
      {report && list(t('staleTx'), report.stale)}
      {report && list(t('failedTx'), report.failed)}
    </Card>
  );
}
