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
import PropertyForm from './property-form';
import { SectionSwitch } from './section-switch';
import { osmLink } from '@/lib/geocode';
import type { StayInfo } from '@/lib/stay-info';
import { SECTIONS, isListingSection, needsPiAmount, type Section } from '@/lib/partner-listing';

type Row = {
  id: string; owner: string; company: string; role: PartnerRole; title: string; description: string; section: Section | null; totalShares: number | null; payAmountPi: number | null; kind: string; country: string; city: string;
  price: number; currency: string; images: string[]; contact: string; installments: InstallmentPlan[]; status: ProjectStatus; note: string;
  updatedAt: string | null; submittedAt: string | null;
  customUrl: string; address: string; area: number; bedrooms: number; bathrooms: number; condition: 'available' | 'under_construction'; amenities: Record<string, boolean>;
  shariah: boolean; tourUrl: string; brochureUrl: string; lat: number | null; lng: number | null; stay: StayInfo;
};
type Action = 'approve' | 'request_info' | 'reject' | 'hide' | 'restore';

type Key = keyof typeof PARTNERS;
const isKey = (k: string): k is Key => k in PARTNERS;
const TONE: Record<ProjectStatus, 'gold' | 'green' | 'red' | 'gray'> = { needs_info: 'gold', pending: 'gold', approved: 'green', rejected: 'red', hidden: 'gray', draft: 'gray' };
const STEPS: Record<ProjectStatus, { action: Action; label: Key; kind: 'gold' | 'ghost' | 'danger'; note: 'required' | 'optional' }[]> = {
  pending: [{ action: 'approve', label: 'btnPublish', kind: 'gold', note: 'optional' }, { action: 'request_info', label: 'btnRequestInfo', kind: 'ghost', note: 'required' }, { action: 'reject', label: 'btnReject', kind: 'danger', note: 'required' }],
  needs_info: [],
  approved: [{ action: 'hide', label: 'btnHide', kind: 'danger', note: 'optional' }],
  hidden: [{ action: 'restore', label: 'btnRepublish', kind: 'gold', note: 'optional' }],
  rejected: [],
  draft: [],
};
const ORDER: ProjectStatus[] = ['pending', 'needs_info', 'approved', 'hidden', 'rejected', 'draft'];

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
  const [editing, setEditing] = useState<{ id: string; property: Record<string, unknown> } | null>(null);
  const [piAmounts, setPiAmounts] = useState<Record<string, string>>({});

  const fail = useCallback((e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message); }, [onUnauthorized]);
  const load = useCallback(() => {
    adminApi<{ projects: Row[]; counts: Record<string, number> }>(`/api/admin/partner-projects?status=${filter}`).then((d) => { setRows(d.projects); setCounts(d.counts); setError(''); }).catch(fail);
  }, [filter, fail]);
  useEffect(() => { setRows(null); load(); }, [load]);

  const [sections, setSections] = useState<Record<string, Section>>({});
  const [shareCounts, setShareCounts] = useState<Record<string, string>>({});
  // The section can be confirmed or changed on the steps that publish (approve and republish).
  const canPublish = (p: Row) => p.status === 'pending' || p.status === 'hidden';
  const sectionOf = (p: Row): Section | null => sections[p.id] ?? p.section;
  const sharesValue = (p: Row) => shareCounts[p.id] ?? (p.totalShares ? String(p.totalShares) : '');
  const piNeeded = (p: Row) => canPublish(p) && isListingSection(sectionOf(p)) && needsPiAmount(p.currency);
  const piValue = (p: Row) => piAmounts[p.id] ?? (p.payAmountPi ? String(p.payAmountPi) : '');

  const send = (body: Record<string, unknown>) => adminApi('/api/admin/partner-projects', { method: 'PUT', body: JSON.stringify(body) });
  const explain = (e: unknown) => {
    const m = (e as Error).message;
    const key = m === 'has_sales' ? 'err_has_sales_move' : `err_${m}`;
    if (isKey(key)) fb.notify('error', t(key)); else fail(e);
  };
  const openEdit = async (p: Row) => {
    try {
      const d = await adminApi<{ property: Record<string, unknown> }>(`/api/admin/partner-projects?draft=${encodeURIComponent(p.id)}`);
      setEditing({ id: p.id, property: d.property });
    } catch (e) { explain(e); }
  };
  const move = async (p: Row, section: Section) => {
    setBusy(p.id);
    try { await send({ id: p.id, action: 'move', section }); setSections((m) => { const n = { ...m }; delete n[p.id]; return n; }); load(); }
    catch (e) { explain(e); } finally { setBusy(''); }
  };

  const act = async (p: Row, s: (typeof STEPS)[ProjectStatus][number]) => {
    const publishing = s.action === 'approve' || s.action === 'restore';
    const payAmountPi = publishing && piNeeded(p) ? Number(piValue(p)) : undefined;
    if (payAmountPi !== undefined && !(payAmountPi > 0)) { fb.notify('error', t('err_pay_pi_required')); return; }
    const section = publishing ? sectionOf(p) ?? undefined : undefined;
    if (section === 'installment' && p.installments.length === 0) { fb.notify('error', t('err_plan_required')); return; }
    const totalShares = section === 'tokenized' ? Number(sharesValue(p)) : undefined;
    if (totalShares !== undefined && !(Number.isInteger(totalShares) && totalShares >= 2)) { fb.notify('error', t('err_shares_required')); return; }
    const ask = await fb.confirm({
      title: t(s.label), body: section ? t('confirmSection', { s: t(`section_${section}`) }) : publishing ? t('noSection') : undefined, confirmLabel: t(s.label), danger: s.kind === 'danger',
      reasonLabel: t(s.action === 'request_info' ? 'promptMissing' : s.note === 'required' ? 'promptReason' : 'promptPartnerNote'), requireReason: s.note === 'required',
    });
    if (!ask.ok) return;
    const note = ask.reason;
    setBusy(p.id);
    try {
      const done = await adminApi<{ translated?: boolean }>('/api/admin/partner-projects', { method: 'PUT', body: JSON.stringify({ id: p.id, action: s.action, note, payAmountPi, section, totalShares }) });
      if (done.translated === false) fb.notify('error', t('notTranslated'));
      load();
    }
    catch (e) {
      const key = `err_${(e as Error).message}`;
      if (isKey(key)) fb.notify('error', t(key)); else fail(e);
    } finally { setBusy(''); }
  };

  if (editing) {
    return <PropertyForm initial={editing.property} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }}
      submit={(property) => send({ id: editing.id, action: 'edit', property })} />;
  }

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
                  <div className="space-y-1 text-xs text-foreground/80" dir="auto">
                    {p.address && <p>{t('addressLine', { a: p.address })}</p>}
                    <p>{t('specsLine', { area: p.area || '-', beds: p.bedrooms || '-', baths: p.bathrooms || '-' })}</p>
                    <p>{t(`conditionLine_${p.condition}`)}</p>
                    {(Object.values(p.amenities).some(Boolean) || p.shariah) && (
                      <p>{t('featuresLine', { list: [...(['pool', 'gym', 'parking', 'security'] as const).filter((k) => p.amenities[k]).map((k) => t(`feat_${k}`)), ...(p.shariah ? [t('feat_shariah')] : [])].join(' · ') })}</p>
                    )}
                    {Object.keys(p.stay).length > 0 && <p>{t('stayLine', { in: p.stay.checkInTime ?? '-', out: p.stay.checkOutTime ?? '-', guests: p.stay.maxGuests ?? '-', min: p.stay.minNights ?? '-', max: p.stay.maxNights ?? '-' })}</p>}
                    <p className="flex flex-wrap gap-3">
                      {p.tourUrl && <a href={p.tourUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline">{t('tourLink')}</a>}
                      {p.customUrl && <a href={p.customUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline">{t('customLink')}</a>}
                      {p.brochureUrl && <a href={p.brochureUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline">{t('brochureLink')}</a>}
                      {osmLink(p.lat, p.lng) && <a href={osmLink(p.lat, p.lng)!} target="_blank" rel="noopener noreferrer" className="text-accent underline">{t('mapLink')}</a>}
                    </p>
                  </div>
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
              {canPublish(p) && (
                <label className="mt-2 block text-xs text-muted-foreground">{t('sectionLabel')}
                  <select className={`${inputCls} mt-1`} value={sectionOf(p) ?? ''} onChange={(e) => setSections((m) => ({ ...m, [p.id]: e.target.value as Section }))}>
                    <option value="" disabled>{t('noSection')}</option>
                    {SECTIONS.map((k) => <option key={k} value={k}>{t(`section_${k}`)}</option>)}
                  </select>
                  {sectionOf(p) && <span className="mt-1 block">{t(`priceMeans_${sectionOf(p)!}`, { price: formatMoney(p.price, p.currency, lang) })}</span>}
                </label>
              )}
              {canPublish(p) && sectionOf(p) === 'tokenized' && (
                <label className="mt-2 block text-xs text-muted-foreground">{t('sharesLabel')}
                  <input dir="ltr" inputMode="numeric" className={`${inputCls} mt-1`} value={sharesValue(p)} onChange={(e) => setShareCounts((m) => ({ ...m, [p.id]: e.target.value.replace(/\D/g, '') }))} />
                </label>
              )}
              {!canPublish(p) && p.section === 'tokenized' && p.totalShares && <p className="mt-2 text-xs text-foreground/80">{t('sharesLine', { n: p.totalShares })}</p>}
              {piNeeded(p) && (
                <label className="mt-2 block text-xs text-muted-foreground">{t('payPiLabel')}
                  <input dir="ltr" inputMode="decimal" className={`${inputCls} mt-1`} value={piValue(p)} onChange={(e) => setPiAmounts((m) => ({ ...m, [p.id]: e.target.value.replace(/[^0-9.]/g, '') }))} />
                </label>
              )}
              {p.note && <p className="mt-2 rounded-md bg-muted p-2 text-xs text-foreground/80">📝 {p.note}</p>}
              <SectionSwitch current={p.section} price={p.price} currency={p.currency} disabled={busy === p.id} onMove={(s) => void move(p, s)} />
              <div className="mt-2"><Btn small onClick={() => void openEdit(p)}>{t('fullEdit')}</Btn></div>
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
