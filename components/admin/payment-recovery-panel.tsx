'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Badge, fmtDate, Failure } from './admin-ui';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';
import { RECOVERY } from '@/lib/admin-panels-i18n';

type Row = { paymentId: string; username: string; state: 'open' | 'attention'; reason: string; createdMs: number; amount: number | null; what: string };

// Payments that went through Pi but are not on record. Nothing shows when there are none.
export default function PaymentRecoveryPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t, lang } = useLabels(RECOVERY);
  const fb = useFeedback();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    adminApi<{ rows: Row[] }>('/api/admin/payment-recovery')
      .then((d) => setRows(d.rows))
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(() => { load(); }, [load]);

  const check = async (paymentId: string) => {
    setBusy(paymentId);
    try {
      const d = await adminApi<{ result: 'recorded' | 'waiting' | 'closed' | 'attention' | 'unreachable'; rows: Row[] }>('/api/admin/payment-recovery', { method: 'POST', body: JSON.stringify({ paymentId }) });
      setRows(d.rows);
      fb.notify(d.result === 'recorded' || d.result === 'closed' ? 'ok' : 'error', t(`r_${d.result}`));
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message);
    } finally { setBusy(''); }
  };

  if (error) return <Failure message={error} retry={() => { setError(''); load(); }} />;
  if (!rows || rows.length === 0) return null;
  return (
    <Card title={t('title', { n: rows.length })}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.paymentId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-xs">
            <div className="min-w-0">
              <p className="font-semibold"><Badge tone={r.state === 'attention' ? 'red' : 'gray'}>{t(`st_${r.state}`)}</Badge> <bdi dir="ltr">@{r.username}{r.amount ? ` · π${r.amount}` : ''}</bdi></p>
              <p className="truncate text-muted-foreground" dir="ltr">{r.paymentId} · {r.what}{r.reason ? ` · ${r.reason}` : ''}</p>
              <p className="text-muted-foreground">{fmtDate(new Date(r.createdMs).toISOString(), lang)}</p>
            </div>
            <Btn small disabled={busy === r.paymentId} onClick={() => check(r.paymentId)}>{t('check')}</Btn>
          </li>
        ))}
      </ul>
    </Card>
  );
}
