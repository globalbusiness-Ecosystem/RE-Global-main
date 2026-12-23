'use client';

import { useCallback, useEffect, useState } from 'react';
import { PROJECT_STATUSES, installmentSchedule, type ProjectStatus, type InstallmentPlan } from '@/lib/partner-projects';
import { COUNTRIES } from '@/lib/legal-profiles';
import { formatMoney } from '@/lib/format';
import { adminApi, UnauthorizedError, Btn, Card, Badge, Empty, fmtDate, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { PARTNERS } from '@/lib/admin-panels-i18n';
import type { PartnerRole } from '@/lib/partners';
import { useFeedback } from './admin-feedback';
import { isListingSection, needsPiAmount, type Section } from '@/lib/partner-listing';

type Row = {
  id: string; owner: string; company: string; role: PartnerRole; title: string; description: string; section: Section | null; totalShares: number | null; payAmountPi: number | null; kind: string; country: string; city: string;
  price: number; currency: string; images: string[]; contact: string; installments: InstallmentPlan[]; status: ProjectStatus; note: string;
  updatedAt: string | null; submittedAt: string | null;
};
type Action = 'approve' | 'reject' | 'hide' | 'restore';

type Key = keyof typeof PARTNERS;
const isKey = (k: string): k is Key => k in PARTNERS;
const TONE: Record<ProjectStatus, 'gold' | 'green' | 'red' | 'gray'> = { pending: 'gold', approved: 'green', rejected: 'red', hidden: 'gray', draft: 'gray' };
const STEPS: Record<ProjectStatus, { action: Action; label: Key; kind: 'gold' | 'ghost' | 'danger'; note: 'required' | 'optional' }[]> = {
  pending: [{ action: 'approve', label: 'btnPublish', kind: 'gold', note: 'optional' }, { action: 'reject', label: 'btnReject', kind: 'danger', note: 'required' }],
  approved: [{ action: 'hide', label: 'btnHide', kind: 'danger', note: 'required' }],
  hidden: [{ action: 'restore', label: 'btnRepublish', kind: 'gold', note: 'optional' }],
  rejected: [],
  draft: [],
};
const ORDER: ProjectStatus[] = ['pending', 'approved', 'hidden', 'rejected', 'draft'];

export default function PartnerProjectsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(PARTNERS);
  const fb = useFeedback();
  const role = (r: string) => (isKey(`role_${r}`) ? t(`role_${r}` as Key) : r);
  const [filter, setFilter] = useState<ProjectStatus>('pending');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState('');
  const [piAmounts, setPiAmounts] = useState<Record<string, string>>({});

  const fail = useCallback((e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message); }, [onUnauthorized]);
  const load = useCallback(() => {
    adminApi<{ projects: Row[]; counts: Record<string, number> }>(`/api/admin/partner-projects?status=${filter}`).then((d) => { setRows(d.projects); setCounts(d.counts); setError(''); }).catch(fail);
  }, [filter, fail]);
  useEffect(() => { setRows(null); load(); }, [load]);

  const piNeeded = (p: Row) => isListingSection(p.section) && needsPiAmount(p.currency) && (p.status === 'pending' || p.status === 'hidden');
  const piValue = (p: Row) => piAmounts[p.id] ?? (p.payAmountPi ? String(p.payAmountPi) : '');

  const act = async (p: Row, s: (typeof STEPS)[ProjectStatus][number]) => {
    const publishing = s.action === 'approve' || s.action === 'restore';
    const payAmountPi = publishing && piNeeded(p) ? Number(piValue(p)) : undefined;
    if (payAmountPi !== undefined && !(payAmountPi > 0)) { fb.notify('error', t('err_pay_pi_required')); return; }
    const ask = await fb.confirm({
      title: t(s.label), confirmLabel: t(s.label), danger: s.kind === 'danger',
      reasonLabel: t(s.note === 'required' ? 'promptReason' : 'promptPartnerNote'), requireReason: s.note === 'required',
    });
    if (!ask.ok) return;
    const note = ask.reason;
    setBusy(p.id);
    try { await adminApi('/api/admin/partner-projects', { method: 'PUT', body: JSON.stringify({ id: p.id, action: s.action, note, payAmountPi }) }); load(); }
    catch (e) {
      const key = `err_${(e as Error).message}`;
      if (isKey(key)) fb.notify('error', t(key)); else fail(e);
    } finally { setBusy(''); }
  };

  return (
    <Card title={t('pjTitle')}>
      <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label={t('filterAria')}>
        {ORDER.filter((s) => (PROJECT_STATUSES as readonly string[]).includes(s)).map((s) => (
          <button key={s} type="button" aria-pressed={filter === s} onClick={() => setFilter(s)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${filter === s ? 'border-accent bg-accent text-black' : 'border-border text-foreground/80'}`}>
            {t(`jstatus_${s}`)} ({counts[s] ?? 0})
          </button>
        ))}
      </div>
      {error ? <Empty>❌ {error}</Empty> : !rows ? null : rows.length === 0 ? <Empty>{t('noProjects')}</Empty> : (
        <div className="space-y-2">
          {rows.map((p) => (
            <div key={p.id} className="rounded-xl border border-border bg-input p-3">
              <div className="flex gap-3">
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-muted">
                  { }
                  {p.images[0] && <img src={p.images[0]} alt="" className="h-full w-full object-cover" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground" dir="auto">{p.title}</span>
                    <Badge tone={TONE[p.status]}>{t(`jstatus_${p.status}`)}</Badge>
                    <Badge tone={p.section ? 'gold' : 'gray'}>{p.section ? t(`section_${p.section}`) : t('noSection')}</Badge>
                    <Badge tone="blue">{isKey(`kind_${p.kind}`) ? t(`kind_${p.kind}` as Key) : p.kind}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground" dir="auto">{p.company} ({role(p.role)}) · @{p.owner} · {t('place', { city: p.city, country: COUNTRIES[p.country]?.[lang] ?? p.country })} · {formatMoney(p.price, p.currency, lang)} · {fmtDate(p.submittedAt ?? p.updatedAt ?? '', lang)}</p>
                </div>
              </div>
              <button type="button" onClick={() => setOpen(open === p.id ? '' : p.id)} className="mt-2 text-xs text-accent" aria-expanded={open === p.id}>{open === p.id ? t('hideDetails') : t('showDetails')}</button>
              {open === p.id && (
                <div className="mt-2 space-y-2">
                  <p className="whitespace-pre-line text-sm text-foreground" dir="auto">{p.description}</p>
                  {p.images.length > 0 && (
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {p.images.map((u) => (
                        <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="h-24 w-32 shrink-0 overflow-hidden rounded-lg bg-muted">
                          { }
                          <img src={u} alt="" className="h-full w-full object-cover" />
                        </a>
                      ))}
                    </div>
                  )}
                  {p.contact && <p className="text-xs text-foreground/80">☎️ <span dir="ltr">{p.contact}</span></p>}
                  {p.installments.length === 0 ? <p className="text-xs text-muted-foreground">{t('noPlans')}</p> : (
                    <ul className="space-y-1 text-xs text-foreground/80">
                      {p.installments.map((pl, i) => {
                        const s = installmentSchedule(p.price, pl);
                        return <li key={i} className="rounded-md bg-muted p-2" dir="auto">{t('planLine', { label: pl.label || t('planN', { n: i + 1 }), down: pl.downPct, downAmt: formatMoney(s.down, p.currency, lang), months: pl.months, extra: pl.extraPct, monthly: formatMoney(s.monthly, p.currency, lang), total: formatMoney(s.total, p.currency, lang) })}</li>;
                      })}
                    </ul>
                  )}
                </div>
              )}
              {p.section === 'tokenized' && p.totalShares && <p className="mt-2 text-xs text-foreground/80">{t('sharesLine', { n: p.totalShares })}</p>}
              {piNeeded(p) && (
                <label className="mt-2 block text-xs text-muted-foreground">{t('payPiLabel')}
                  <input dir="ltr" inputMode="decimal" className={`${inputCls} mt-1`} value={piValue(p)} onChange={(e) => setPiAmounts((m) => ({ ...m, [p.id]: e.target.value.replace(/[^0-9.]/g, '') }))} />
                </label>
              )}
              {p.note && <p className="mt-2 rounded-md bg-muted p-2 text-xs text-foreground/80">📝 {p.note}</p>}
              {STEPS[p.status].length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {STEPS[p.status].map((s) => <Btn key={s.action} small kind={s.kind} disabled={busy === p.id} onClick={() => act(p, s)}>{t(s.label)}</Btn>)}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
