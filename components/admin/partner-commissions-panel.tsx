'use client';

import { useCallback, useEffect, useState } from 'react';
import { COMMISSION_STATUSES, type CommissionStatus, type PartnerRole } from '@/lib/partners';
import { adminApi, UnauthorizedError, Btn, Card, Badge, Empty, Stat, fmtDate } from './admin-ui';
import { useLabels } from './admin-lang';
import { PARTNERS } from '@/lib/admin-panels-i18n';
import { COMMISSION_STATUS_TONE } from './partner-labels';
import { useFeedback } from './admin-feedback';

type Row = { id: string; partner: string; role: PartnerRole; contractId: string; base: number; currency: string; rate: number; amount: number; status: CommissionStatus; createdAt: string | null; paidAt: string | null; note: string; payout?: { path: 'pi' | 'web'; method: string; details: string } | null };
type Total = { currency: string; accrued: number; paid: number };
type Key = keyof typeof PARTNERS;
const isKey = (k: string): k is Key => k in PARTNERS;
const money = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

// Every commission line of every partner. The platform does not move money: pay outside, then mark the line paid here.
export default function PartnerCommissionsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(PARTNERS);
  const fb = useFeedback();
  const [filter, setFilter] = useState<CommissionStatus>('accrued');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [totals, setTotals] = useState<Total[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');

  const fail = useCallback((e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message); }, [onUnauthorized]);
  const load = useCallback(() => {
    adminApi<{ rows: Row[]; totals: Total[] }>(`/api/admin/partner-commissions?status=${filter}`).then((d) => { setRows(d.rows); setTotals(d.totals); setError(''); }).catch(fail);
  }, [filter, fail]);
  useEffect(() => { setRows(null); load(); }, [load]);

  const act = async (r: Row, action: 'paid' | 'void') => {
    const vars = { amount: money(r.amount), cur: r.currency, partner: r.partner };
    const ask = await fb.confirm({
      title: t(action === 'paid' ? 'btnPaid' : 'btnVoid'), body: action === 'paid' ? t('confirmPaid', vars) : t('confirmVoid', vars),
      confirmLabel: t(action === 'paid' ? 'btnPaid' : 'btnVoid'), danger: action === 'void',
      reasonLabel: t(action === 'paid' ? 'promptPaid' : 'promptVoid'), requireReason: action === 'void',
    });
    if (!ask.ok) return;
    const note = ask.reason;
    setBusy(r.id);
    try {
      const res = await adminApi<{ mailed?: boolean }>('/api/admin/partner-commissions', { method: 'PUT', body: JSON.stringify({ id: r.id, action, note }) });
      setNotice(action === 'paid' ? (res?.mailed ? t('paidMailed') : t('paidNoMail')) : '');
      load();
    }
    catch (e) { fail(e); } finally { setBusy(''); }
  };

  return (
    <Card title={t('comTitle')}>
      {totals.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {totals.map((x) => (
            <div key={x.currency} className="contents">
              <Stat label={t('accruedIn', { cur: x.currency })} value={money(x.accrued)} />
              <Stat label={t('paidIn', { cur: x.currency })} value={money(x.paid)} />
            </div>
          ))}
        </div>
      )}
      <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label={t('filterAria')}>
        {COMMISSION_STATUSES.map((s) => (
          <button key={s} type="button" aria-pressed={filter === s} onClick={() => setFilter(s)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${filter === s ? 'border-accent bg-accent text-black' : 'border-border text-foreground/80'}`}>
            {t(`cstatus_${s}`)}
          </button>
        ))}
      </div>
      {notice ? <p className="mb-2 text-xs text-foreground/80" role="status">{notice}</p> : null}
      {error ? <Empty>❌ {error}</Empty> : !rows ? null : rows.length === 0 ? <Empty>{t('noCom')}</Empty> : (
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.id} className="rounded-xl border border-border bg-input p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-foreground" dir="ltr">@{r.partner}</span>
                <Badge tone="blue">{isKey(`role_${r.role}`) ? t(`role_${r.role}` as Key) : r.role}</Badge>
                <Badge tone={COMMISSION_STATUS_TONE[r.status]}>{t(`cstatus_${r.status}`)}</Badge>
                <span className="ms-auto font-bold text-accent">{money(r.amount)} {r.currency}</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground"><span dir="ltr">{r.contractId}</span> · {money(r.base)} {r.currency} × {r.rate}% · {fmtDate(r.createdAt, lang)}{r.paidAt ? t('paidOn', { d: fmtDate(r.paidAt, lang) }) : ''}</p>
              {r.status === 'accrued' && (
                <p className="mt-1 text-xs text-foreground/80">
                  💳 {r.payout ? <>{t(r.payout.path === 'pi' ? 'payPathPi' : 'payPathWeb')} · {r.payout.method && isKey(`pm_${r.payout.method}`) ? t(`pm_${r.payout.method}` as Key) : t('payNoMethod')}{r.payout.details ? <> · <span dir="ltr" className="font-mono">{r.payout.details}</span></> : null}</> : t('payNoMethod')}
                </p>
              )}
              {r.note && <p className="mt-1 text-xs text-foreground/80">📝 {r.note}</p>}
              {r.status === 'accrued' && (
                <div className="mt-2 flex gap-1.5">
                  <Btn small disabled={busy === r.id} onClick={() => act(r, 'paid')}>{t('btnPaid')}</Btn>
                  <Btn small kind="danger" disabled={busy === r.id} onClick={() => act(r, 'void')}>{t('btnVoid')}</Btn>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
