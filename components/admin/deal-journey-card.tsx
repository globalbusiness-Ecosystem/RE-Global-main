'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Badge, inputCls, fmtDate } from './admin-ui';
import { useLabels } from './admin-lang';
import { JRN } from '@/lib/admin-panels-i18n';
import { journeyOf, type Role } from '@/lib/deal-journey';
import { PREFILL_EVENT } from '@/lib/tx-prefill';
import { useWallet } from './wallet-bar';
import DealRunButton from './deal-run-button';
import type { ContractRecord, DealRecord } from '@/lib/contract-record';
import { fmtNum } from '@/lib/lab-overview';

const short = (a: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');
const stateTone = (s: string) => (s === 'Completed' || s === 'Resolved' ? 'green' : s === 'Disputed' ? 'red' : s === 'Funded' || s === 'Created' ? 'gold' : 'gray');

// One deal at a glance: where it stands, each milestone, and what can happen next with who must do it. A step's button fills the "prepare a step" form below.
// It only reads the network. It holds no key and sends nothing.
export default function DealJourneyCard({ contractId, onUnauthorized }: { contractId: string; onUnauthorized: () => void }) {
  const { lang, t } = useLabels(JRN);
  const wallet = useWallet();
  const [rec, setRec] = useState<ContractRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    setBusy(true); setMsg('');
    try {
      const d = await adminApi<{ record: ContractRecord }>(`/api/admin/contract-record?contractId=${contractId}`);
      setRec(d.record);
      if (d.record.dealsRead === 'unreachable') setMsg(t('unreadable'));
      setPick((p) => (p && d.record.deals.some((x) => x.id === p) ? p : d.record.deals[d.record.deals.length - 1]?.id ?? ''));
    } catch (e) { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('err'))); } finally { setBusy(false); }
  }, [contractId, onUnauthorized, t]);
  useEffect(() => { void load(); }, [load]);

  const deal: DealRecord | undefined = rec?.deals.find((d) => d.id === pick);
  const now = Math.floor(Date.now() / 1000);
  const j = deal ? journeyOf(deal, now) : null;
  const prepare = (step: string, input: Record<string, string>, source: string) => {
    window.dispatchEvent(new CustomEvent(PREFILL_EVENT, { detail: { step, input, source } }));
    document.getElementById('tx-build-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const roleName = (r: Role) => t(`role_${r}` as never);

  return (
    <Card title={t('title')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-xs font-semibold">{t('pick')}
          <select className={inputCls + ' mt-1'} value={pick} onChange={(e) => setPick(e.target.value)} disabled={!rec || rec.deals.length === 0}>
            {(rec?.deals ?? []).map((d) => <option key={d.id} value={d.id}>{`#${d.id} · ${t(`st_${d.state}` as never)}`}</option>)}
          </select>
        </label>
        <Btn kind="ghost" onClick={() => void load()} disabled={busy}>{busy ? t('loading') : t('reload')}</Btn>
      </div>
      {msg && <p className="mt-2 text-xs" role="status">{msg}</p>}
      {rec && rec.deals.length === 0 && !busy && <p className="mt-3 text-xs text-muted-foreground">{t('none')}</p>}
      {deal && j && (
        <div className="mt-3 space-y-3 text-xs">
          <p className="flex flex-wrap items-center gap-2"><Badge tone={stateTone(deal.state)}>{t(`st_${deal.state}` as never)}</Badge>
            <span className="text-muted-foreground">{t('price', { n: fmtNum(Number(deal.price) / 1e7, lang) })} · {t('deadline', { d: fmtDate(new Date(deal.deadline * 1000).toISOString(), lang) })}{j.late && j.open ? ' · ' + t('lateNote') : ''}</span></p>
          <p className="text-muted-foreground">{t('parties', { b: short(deal.buyer), l: short(deal.payees[0]?.addr ?? ''), n: fmtNum(deal.payees.length, lang) })}</p>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {deal.milestones.map((m, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <span className="font-semibold">{t('milestone', { n: fmtNum(i, lang) })}</span>
                <span className="tabular-nums">{fmtNum(Number(m.amount) / 1e7, lang)}</span>
                <Badge tone={m.state === 'Released' ? 'green' : m.state === 'Open' ? 'gold' : 'gray'}>{t(`ms_${m.state}` as never)}</Badge>
                {m.state === 'Open' && <span className="text-muted-foreground">{m.buyerOk ? '✅' : '⬜'} {t('byBuyer')} · {m.leadOk ? '✅' : '⬜'} {t('byLead')}</span>}
              </li>
            ))}
          </ul>
          {!j.open ? <p className="font-semibold text-muted-foreground">{t('closed')}</p> : (
            <div>
              {j.waitingFor.length > 0 && <p className="mb-2 font-bold">{t('waiting', { r: j.waitingFor.map(roleName).join(', ') })}</p>}
              <ul className="space-y-2">
                {j.actions.map((a, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-border p-2">
                    <span className="min-w-0 flex-1"><b>{t(`act_${a.why}` as never, { n: fmtNum(a.milestone ?? 0, lang) })}</b>
                      <span className="block text-muted-foreground">{roleName(a.role)}{a.who ? ` · ${short(a.who)}` : ''}</span></span>
                    {wallet.status === 'connected' && (a.role === 'anyone' || (a.who !== '' && a.who === wallet.address)) && <DealRunButton contractId={contractId} step={a.step} input={a.input} onUnauthorized={onUnauthorized} />}
                    <Btn small kind="ghost" onClick={() => prepare(a.step, a.input, a.who)}>{t('prepare')}</Btn>
                  </li>
                ))}
                {j.later.map((l, i) => <li key={`l${i}`} className="rounded-xl border border-dashed border-border p-2 text-muted-foreground">{t('act_expire')} — {t('availableFrom', { d: fmtDate(new Date(l.atSec * 1000).toISOString(), lang) })}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
