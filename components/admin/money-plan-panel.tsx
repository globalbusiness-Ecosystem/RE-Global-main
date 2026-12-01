'use client';

import { useEffect, useMemo, useState } from 'react';
import { FEE_KINDS, PAYERS, RAILS, validatePlan, type CountryRule, type FeeKind, type MoneyPlan, type PlanIssue, type Quote, type Rail } from '@/lib/money-plan';
import { MODES, type PlatformMode } from '@/lib/platform-mode';
import { adminApi, UnauthorizedError, Badge, Btn, Card, fmtDate, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { MONEY } from '@/lib/admin-panels-i18n';

type Country = { code: string; ar: string; en: string };
type Loaded = { plan: MoneyPlan; revision: number; history: { revision: number; savedAt: string; note: string; by: string }[]; mode: PlatformMode; countries: Country[]; currencies: string[] };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function Num({ value, onChange, label, step = 1 }: { value: number; onChange: (n: number) => void; label: string; step?: number }) {
  return (
    <label className="block text-xs text-muted-foreground">
      {label}
      <input className={inputCls + ' mt-1'} dir="ltr" type="number" inputMode="decimal" min={0} step={step} value={Number.isFinite(value) ? value : ''} onChange={(e) => onChange(e.target.value === '' ? NaN : Number(e.target.value))} />
    </label>
  );
}

// The owner's money plan: fees, payment methods, countries, limits, with a simulator and a revision history.
// Nothing in the payment paths reads the plan yet; real money stays behind the platform mode.
export default function MoneyPlanPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(MONEY);
  const [data, setData] = useState<Loaded | null>(null);
  const [plan, setPlan] = useState<MoneyPlan | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [sim, setSim] = useState({ kind: 'sale' as FeeKind, country: 'EG', rail: 'pi' as Rail, amount: 1000, spent: 0, kyc: false });
  const [quote, setQuote] = useState<Quote | null>(null);

  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); };
  const apply = (d: Loaded) => { setData(d); setPlan(d.plan); };
  const load = () => adminApi<Loaded>('/api/admin/money-plan').then(apply).catch(fail);
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const check = useMemo(() => (plan ? validatePlan(plan) : null), [plan]);
  const issues: PlanIssue[] = check && !check.ok ? check.issues : [];
  const changed = !!data && !!plan && !same(data.plan, plan);

  if (!data || !plan) return <Card title={t('title')}><p className="text-sm text-muted-foreground" role="status">{msg || '…'}</p></Card>;

  const set = (fn: (p: MoneyPlan) => void) => { const p = structuredClone(plan); fn(p); setPlan(p); setQuote(null); };

  const save = async () => {
    setBusy(true); setMsg('');
    try {
      const d = await adminApi<{ revision: number }>('/api/admin/money-plan', { method: 'POST', body: JSON.stringify({ action: 'save', plan, note }) });
      setNote(''); setMsg(t('saved', { n: d.revision })); await load();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const rollback = async (n: number) => {
    if (!window.confirm(t('rollbackConfirm', { n }))) return;
    setBusy(true); setMsg('');
    try {
      const d = await adminApi<{ revision: number }>('/api/admin/money-plan', { method: 'POST', body: JSON.stringify({ action: 'rollback', revision: n }) });
      setMsg(t('rolled', { n, m: d.revision })); await load();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const run = async () => {
    setBusy(true); setMsg('');
    try {
      const d = await adminApi<{ quote: Quote }>('/api/admin/money-plan', { method: 'POST', body: JSON.stringify({ action: 'simulate', plan, kind: sim.kind, country: sim.country, rail: sim.rail, amountUsd: sim.amount, spentTodayUsd: sim.spent, kycApproved: sim.kyc }) });
      setQuote(d.quote);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const country = (path: 'defaultCountry' | string, rule: CountryRule) => {
    const upd = (fn: (r: CountryRule) => void) => set((p) => fn(path === 'defaultCountry' ? p.defaultCountry : p.countries[path]));
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-sm text-foreground sm:col-span-2">
          <input type="checkbox" checked={rule.enabled} onChange={(e) => upd((r) => { r.enabled = e.target.checked; })} />{t('countryOn')}
        </label>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-xs text-muted-foreground">{t('countryRails')}</legend>
          <div className="flex flex-wrap gap-3">
            {RAILS.map((r) => (
              <label key={r} className="flex items-center gap-1.5 text-sm text-foreground">
                <input type="checkbox" checked={rule.rails.includes(r)} onChange={(e) => upd((x) => { x.rails = e.target.checked ? [...x.rails, r] : x.rails.filter((y) => y !== r); })} />{t(`rail_${r}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block text-xs text-muted-foreground">{t('currency')}
          <select className={inputCls + ' mt-1'} dir="ltr" value={rule.currency} onChange={(e) => upd((r) => { r.currency = e.target.value as CountryRule['currency']; })}>
            {data.currencies.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <Num label={t('perTx')} value={rule.perTxUsd} onChange={(n) => upd((r) => { r.perTxUsd = n; })} />
        <Num label={t('daily')} value={rule.dailyUsd} onChange={(n) => upd((r) => { r.dailyUsd = n; })} />
        <Num label={t('kycOver')} value={rule.kycOverUsd} onChange={(n) => upd((r) => { r.kycOverUsd = n; })} />
      </div>
    );
  };

  const reasonText = (r: string) => t(`reason_${r}` as keyof typeof MONEY & string);
  const usd = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="space-y-4">
      <Card title={t('title')} right={<Badge tone={data.mode === 'SANDBOX' ? 'blue' : 'gold'}>{t(`mode_${data.mode}` as keyof typeof MONEY & string)}</Badge>}>
        <p className="mb-2 text-xs text-muted-foreground">{t('intro')}</p>
        <p className="text-xs text-foreground/80">{data.mode === 'SANDBOX' ? t('modeSandboxNote') : t('modeRealNote')}</p>
        <p className="mt-2 text-xs text-muted-foreground">{data.revision > 0 ? t('revision', { n: data.revision }) : t('noRevision')}</p>
      </Card>

      <Card title={t('fxTitle')}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Num label={t('spread')} value={plan.fx.spreadBps} onChange={(n) => set((p) => { p.fx.spreadBps = n; })} />
          <Num label={t('maxAge')} value={plan.fx.maxAgeMinutes} onChange={(n) => set((p) => { p.fx.maxAgeMinutes = n; })} />
        </div>
      </Card>

      <Card title={t('railsTitle')}>
        <div className="space-y-3">
          {RAILS.map((r) => (
            <div key={r} className="grid grid-cols-1 items-end gap-3 rounded-xl border border-border bg-input p-3 sm:grid-cols-3">
              <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <input type="checkbox" checked={plan.rails[r].enabled} onChange={(e) => set((p) => { p.rails[r].enabled = e.target.checked; })} aria-label={t('enabled')} />{t(`rail_${r}`)}
              </label>
              <Num label={t('minUsd')} value={plan.rails[r].minUsd} onChange={(n) => set((p) => { p.rails[r].minUsd = n; })} />
              <Num label={t('maxUsd')} value={plan.rails[r].maxUsd} onChange={(n) => set((p) => { p.rails[r].maxUsd = n; })} />
            </div>
          ))}
        </div>
      </Card>

      <Card title={t('feesTitle')}>
        <p className="mb-3 text-xs text-muted-foreground">{t('feesHelp')}</p>
        <div className="space-y-3">
          {FEE_KINDS.map((k) => (
            <div key={k} className="grid grid-cols-2 items-end gap-3 rounded-xl border border-border bg-input p-3 sm:grid-cols-5">
              <span className="col-span-2 text-sm font-semibold text-foreground sm:col-span-1">{t(`fee_${k}`)}</span>
              <Num label={t('bps')} value={plan.fees[k].bps} onChange={(n) => set((p) => { p.fees[k].bps = n; })} />
              <Num label={t('minUsd')} value={plan.fees[k].minUsd} onChange={(n) => set((p) => { p.fees[k].minUsd = n; })} />
              <Num label={t('maxUsd')} value={plan.fees[k].maxUsd} onChange={(n) => set((p) => { p.fees[k].maxUsd = n; })} />
              <label className="block text-xs text-muted-foreground">{t('payer')}
                <select className={inputCls + ' mt-1'} value={plan.fees[k].payer} onChange={(e) => set((p) => { p.fees[k].payer = e.target.value as MoneyPlan['fees'][FeeKind]['payer']; })}>
                  {PAYERS.map((y) => <option key={y} value={y}>{t(`payer_${y}`)}</option>)}
                </select>
              </label>
            </div>
          ))}
        </div>
      </Card>

      <Card title={t('countriesTitle')}>
        <p className="mb-3 text-xs text-muted-foreground">{t('countriesHelp')}</p>
        <div className="space-y-2">
          {data.countries.map((c) => plan.countries[c.code] && (
            <details key={c.code} className="rounded-xl border border-border bg-input p-3">
              <summary className="cursor-pointer text-sm font-semibold text-foreground">
                {c[lang]} <span className="text-xs text-muted-foreground" dir="ltr">{c.code}</span> {plan.countries[c.code].enabled && <Badge tone="green">{t('enabled')}</Badge>}
              </summary>
              <div className="mt-3">{country(c.code, plan.countries[c.code])}</div>
            </details>
          ))}
          <details className="rounded-xl border border-border bg-input p-3">
            <summary className="cursor-pointer text-sm font-semibold text-foreground">{t('otherCountries')} {plan.defaultCountry.enabled && <Badge tone="green">{t('enabled')}</Badge>}</summary>
            <div className="mt-3">{country('defaultCountry', plan.defaultCountry)}</div>
          </details>
        </div>
      </Card>

      <Card title={t('payoutsTitle')}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Num label={t('payoutMin')} value={plan.payouts.minUsd} onChange={(n) => set((p) => { p.payouts.minUsd = n; })} />
          <Num label={t('holdDays')} value={plan.payouts.holdDays} onChange={(n) => set((p) => { p.payouts.holdDays = n; })} />
          <label className="flex items-center gap-2 self-end text-sm text-foreground">
            <input type="checkbox" checked={plan.payouts.requireKyc} onChange={(e) => set((p) => { p.payouts.requireKyc = e.target.checked; })} />{t('requireKyc')}
          </label>
        </div>
      </Card>

      <Card title={t('simTitle')}>
        <p className="mb-3 text-xs text-muted-foreground">{t('simHelp')}</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="block text-xs text-muted-foreground">{t('simKind')}
            <select className={inputCls + ' mt-1'} value={sim.kind} onChange={(e) => { setSim({ ...sim, kind: e.target.value as FeeKind }); setQuote(null); }}>
              {FEE_KINDS.map((k) => <option key={k} value={k}>{t(`fee_${k}`)}</option>)}
            </select>
          </label>
          <label className="block text-xs text-muted-foreground">{t('simCountry')}
            <select className={inputCls + ' mt-1'} value={sim.country} onChange={(e) => { setSim({ ...sim, country: e.target.value }); setQuote(null); }}>
              {data.countries.map((c) => <option key={c.code} value={c.code}>{c[lang]}</option>)}
              <option value="ZZ">{t('otherCountries')}</option>
            </select>
          </label>
          <label className="block text-xs text-muted-foreground">{t('simRail')}
            <select className={inputCls + ' mt-1'} value={sim.rail} onChange={(e) => { setSim({ ...sim, rail: e.target.value as Rail }); setQuote(null); }}>
              {RAILS.map((r) => <option key={r} value={r}>{t(`rail_${r}`)}</option>)}
            </select>
          </label>
          <Num label={t('simAmount')} value={sim.amount} step={0.01} onChange={(n) => { setSim({ ...sim, amount: n }); setQuote(null); }} />
          <Num label={t('simSpent')} value={sim.spent} step={0.01} onChange={(n) => { setSim({ ...sim, spent: Number.isFinite(n) ? n : 0 }); setQuote(null); }} />
          <label className="flex items-center gap-2 self-end text-sm text-foreground">
            <input type="checkbox" checked={sim.kyc} onChange={(e) => { setSim({ ...sim, kyc: e.target.checked }); setQuote(null); }} />{t('simKyc')}
          </label>
        </div>
        <div className="mt-3"><Btn onClick={run} disabled={busy || issues.length > 0}>{busy ? t('simRunning') : t('simRun')}</Btn></div>
        {quote && (
          <div className="mt-3 space-y-2 rounded-xl border border-border bg-input p-3 text-sm text-foreground" role="status">
            <div className="flex flex-wrap gap-2">
              <Badge tone={quote.ok ? 'green' : 'red'}>{quote.ok ? t('resOk') : t('resBlocked')}</Badge>
              <Badge tone={quote.liveAllowed ? 'gold' : 'blue'}>{quote.liveAllowed ? t('resLive') : t('resSandbox')}</Badge>
            </div>
            {quote.reasons.length > 0 && <ul className="list-disc ps-5 text-xs text-red-400">{quote.reasons.map((r) => <li key={r}>{reasonText(r)}</li>)}</ul>}
            <dl className="grid grid-cols-1 gap-1 sm:grid-cols-3" dir="ltr">
              <div><dt className="text-xs text-muted-foreground">{t('resFee')} ({quote.feeBps} bps)</dt><dd className="font-bold">{usd(quote.feeUsd)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">{t('resBuyer')}</dt><dd className="font-bold">{usd(quote.buyerPaysUsd)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">{t('resSeller')}</dt><dd className="font-bold">{usd(quote.sellerGetsUsd)}</dd></div>
            </dl>
          </div>
        )}
      </Card>

      <Card title={t('save')}>
        {issues.length > 0 && (
          <div className="mb-3 text-xs text-red-400" role="alert">
            <p className="font-bold">{t('issuesTitle')}</p>
            <ul className="list-disc ps-5" dir="ltr">{issues.slice(0, 12).map((i) => <li key={i.path + i.code}>{i.path}: {t(`issue_${i.code}` as keyof typeof MONEY & string)}</li>)}</ul>
          </div>
        )}
        <input className={inputCls + ' mb-3'} maxLength={120} placeholder={t('note')} aria-label={t('note')} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex flex-wrap items-center gap-3">
          <Btn onClick={save} disabled={busy || issues.length > 0 || !changed}>{busy ? t('saving') : t('save')}</Btn>
          {changed && <Btn kind="ghost" onClick={() => { setPlan(data.plan); setQuote(null); }}>{t('discard')}</Btn>}
          {changed && <span className="text-xs text-foreground/80">{t('unsaved')}</span>}
          {msg && <span className="text-xs text-foreground/80" role="status">{msg}</span>}
        </div>
      </Card>

      <Card title={t('historyTitle')}>
        {data.history.length === 0 ? <p className="text-sm text-muted-foreground">{t('noHistory')}</p> : (
          <ul className="space-y-2">
            {data.history.map((h) => (
              <li key={h.revision} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-input p-3 text-sm text-foreground">
                <span>r{h.revision} · {fmtDate(h.savedAt, lang)} · {h.by}{h.note ? ' · ' + h.note : ''}</span>
                {h.revision !== data.revision && <Btn small kind="ghost" onClick={() => rollback(h.revision)} disabled={busy}>{t('rollback')}</Btn>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
