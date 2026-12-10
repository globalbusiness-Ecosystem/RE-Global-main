'use client';

import { useEffect, useMemo, useState } from 'react';
import { FEE_KINDS, type FeeKind, type MoneyPlan } from '@/lib/money-plan';
import { CONTRACT, formatUnits, parsePayees, planGaps, splitPayout, unitsOf } from '@/lib/payout-split';
import { adminApi, UnauthorizedError, Badge, Card, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { SPLIT } from '@/lib/admin-panels-i18n';

type Key = keyof typeof SPLIT & string;

// "What will each person receive?" The same arithmetic as the deal contract, on the amounts you type and the fee of the saved money plan.
// It only calculates: nothing is created, saved or sent, and it holds no key and no address.
export default function SplitPreviewPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(SPLIT);
  const [plan, setPlan] = useState<MoneyPlan | null>(null);
  const [err, setErr] = useState('');
  const [kind, setKind] = useState<FeeKind>('sale');
  const [amount, setAmount] = useState('1000');
  const [payeesText, setPayeesText] = useState('Seller, 9000\nAgent, 1000');
  const [remainder, setRemainder] = useState(0);
  useEffect(() => {
    adminApi<{ plan: MoneyPlan }>('/api/admin/money-plan').then((d) => setPlan(d.plan))
      .catch((e) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setErr(e instanceof Error ? e.message : t('error')); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rule = plan?.fees[kind];
  const parsed = useMemo(() => parsePayees(payeesText), [payeesText]);
  const units = unitsOf(amount);
  const result = useMemo(() => {
    if (!rule || units === null || !parsed.ok) return null;
    return splitPayout({ amount: units, feeBps: rule.bps, payees: parsed.payees, remainder });
  }, [rule, units, parsed, remainder]);
  const gaps = rule ? planGaps(rule) : [];

  if (!plan) return <Card title={t('title')}><p className="text-sm text-muted-foreground" role="status">{err ? '❌ ' + err : '…'}</p></Card>;
  return (
    <Card title={t('title')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs">{t('kind')}
          <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as FeeKind)}>
            {FEE_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
        <label className="text-xs">{t('amount')}
          <input className={inputCls} dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
      </div>
      <label className="mt-3 block text-xs">{t('payees')}
        <textarea className={inputCls + ' h-28 font-mono'} dir="ltr" value={payeesText} onChange={(e) => setPayeesText(e.target.value)} />
      </label>
      {parsed.ok && parsed.payees.length > 0 && (
        <label className="mt-3 block text-xs">{t('remainder')}
          <select className={inputCls} value={remainder} onChange={(e) => setRemainder(Number(e.target.value))}>
            {parsed.payees.map((p, i) => <option key={i} value={i}>{p.label}</option>)}
          </select>
        </label>
      )}
      {rule && <p className="mt-3 text-xs text-muted-foreground">{t('feeFromPlan', { bps: rule.bps })}</p>}
      {gaps.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {gaps.map((g) => <li key={g} className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-2 text-xs">⚠️ {t(`gap_${g}` as Key)}</li>)}
        </ul>
      )}
      <div className="mt-3" role="status">
        {!parsed.ok ? <p className="text-xs text-red-300">❌ {t('badLine', { n: parsed.line })}</p>
          : units === null ? <p className="text-xs text-red-300">❌ {t('badAmount', { d: CONTRACT.decimals })}</p>
          : !result ? null
          : !result.ok ? <p className="text-xs text-red-300">❌ {t(`e_${result.error}` as Key)}</p>
          : (
            <>
              <table className="w-full text-xs">
                <tbody>
                  {parsed.payees.map((p, i) => (
                    <tr key={i} className="border-t border-border">
                      <th scope="row" className="p-2 text-start font-semibold">{p.label}{i === remainder && <Badge tone="gray">{t('gets')}</Badge>}</th>
                      <td className="p-2 text-center" dir="ltr">{p.bps / 100}%</td>
                      <td className="p-2 text-end font-mono" dir="ltr">{formatUnits(result.pieces[i])}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-border">
                    <th scope="row" className="p-2 text-start font-semibold">{t('fee')}</th>
                    <td className="p-2 text-center" dir="ltr">{(rule?.bps ?? 0) / 100}%</td>
                    <td className="p-2 text-end font-mono" dir="ltr">{formatUnits(result.fee)}</td>
                  </tr>
                </tbody>
              </table>
              <p className="mt-2 text-xs">{result.total === units ? '✅ ' + t('exact', { total: formatUnits(result.total) }) : '❌ ' + t('notExact')}</p>
            </>
          )}
      </div>
    </Card>
  );
}
