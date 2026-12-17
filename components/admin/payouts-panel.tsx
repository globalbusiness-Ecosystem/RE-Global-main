'use client';

import { useCallback, useEffect, useState } from 'react';
import { pendingFirst } from '@/lib/market-rules';
import { toCsv } from '@/lib/csv';
import { adminApi, UnauthorizedError, Btn, Card, Badge, fmtDate, GOLD, Failure, Loading } from './admin-ui';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';
import { PAYOUTS } from '@/lib/admin-panels-i18n';

type Payout = { id: string; kind: string; uid: string; username: string; amount: number; fee?: number; gross?: number; status: string; currency?: string; createdAt: string | null; paidAt: string | null; paymentId?: string; note?: string };

const KIND = { refund: 'kindRefund', distribution: 'kindDistribution' } as const;
const KIND_TONE = { refund: 'red', distribution: 'gold' } as const;

// Money the platform owes after share resales: seller proceeds and refunds. The admin sends the Pi by hand, then marks it paid.
export default function PayoutsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t, lang } = useLabels(PAYOUTS);
  const fb = useFeedback();
  const [rows, setRows] = useState<Payout[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    adminApi<{ payouts: Payout[] }>('/api/admin/payouts')
      .then((d) => setRows(d.payouts))
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(() => { load(); }, [load]);

  const markPaid = async (id: string) => {
    const ask = await fb.confirm({ title: t('markPaid'), body: t('confirmPaid'), confirmLabel: t('markPaid'), reasonLabel: t('notePrompt') });
    if (!ask.ok) return;
    const note = ask.reason;
    setBusy(id);
    try {
      await adminApi('/api/admin/payouts', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, note }) });
      load();
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message);
    } finally { setBusy(''); }
  };

  const exportCsv = () => {
    if (!rows) return;
    const csv = toCsv(
      ['id', 'username', 'kind', 'amount', 'fee', 'status', 'created', 'paid', 'note'],
      pendingFirst(rows).map((r) => [r.id, r.username, r.kind, r.amount, r.fee ?? '', r.status, r.createdAt ?? '', r.paidAt ?? '', r.note ?? '']),
    );
    const url = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff) + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `payouts-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  if (error) return <Failure message={error} retry={() => { setError(''); load(); }} />;
  if (!rows) return <Loading />;
  if (rows.length === 0) return null;
  const pending = rows.filter((r) => r.status === 'pending');
  const owed = pending.filter((r) => !r.currency).reduce((n, r) => n + (Number(r.amount) || 0), 0);
  return (
    <Card title={t('title', { pending: pending.length, owed: Math.round(owed * 100) / 100 })} right={<Btn small onClick={exportCsv}>⬇️ CSV</Btn>}>
      <div className="space-y-2">
        {pendingFirst(rows).slice(0, 50).map((r) => (
          <div key={r.id} className="rounded-xl border border-border bg-card p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 truncate font-bold text-foreground">@{r.username}</p>
              <span className="shrink-0 font-bold" style={{ color: GOLD }}>{r.amount} {r.currency ?? 'π'}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              <Badge tone={KIND_TONE[r.kind as keyof typeof KIND_TONE] ?? 'blue'}>{t(KIND[r.kind as keyof typeof KIND] ?? 'kindSale')}</Badge>
              <Badge tone={r.status === 'paid' ? 'green' : 'gold'}>{t(r.status === 'paid' ? 'paid' : 'pending')}</Badge>
              {r.currency ? <Badge tone="blue">{t('card')}</Badge> : null}
              <span>{fmtDate(r.createdAt, lang)}</span>
              {r.fee ? <span>{t('fee', { fee: r.fee })}</span> : null}
              <span className="truncate" dir="ltr">uid: {r.uid}</span>
            </div>
            {r.status === 'paid' && r.note ? <p className="mt-1 text-xs text-muted-foreground" dir="auto">📝 {r.note}</p> : null}
            {r.status === 'pending' && (
              <div className="mt-2 flex flex-wrap gap-2">
                <Btn small onClick={() => navigator.clipboard?.writeText(`@${r.username} ${r.amount}`).catch(() => undefined)}>{t('copy')}</Btn>
                <Btn small onClick={() => markPaid(r.id)} disabled={busy === r.id}>{t('markPaid')}</Btn>
              </div>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
