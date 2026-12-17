'use client';

import { useCallback, useEffect, useState } from 'react';
import { downloadCsv } from '@/lib/csv-download';
import { adminApi, UnauthorizedError, Btn, Card, Badge, Field, inputCls, fmtDate } from './admin-ui';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';
import { DISTRIBUTIONS } from '@/lib/admin-panels-i18n';

type Row = { uid: string; username: string; shareDays: number; sharesAtEnd: number; amount: number };
type Run = { gross: number; feePct: number; fee: number; net: number; allocated: number; unallocated: number; days: number; totalShares: number; rows: Row[] };
type Saved = { id: string; propertyTitle: string; start: string; end: string; net: number; allocated: number; unallocated: number; status: string; note: string; holders: number; paidRows: number | null; heldRows: number | null; createdAt: string | null };
type Prop = { id: string; title: string; totalShares?: number };

type Key = keyof typeof DISTRIBUTIONS;
const isKey = (k: string): k is Key => k in DISTRIBUTIONS;

// Works out how a property's income is shared between its Share holders, day by day, saves a draft, and (only when the owner has
// switched DISTRIBUTIONS_ENABLED on) approves it: one pending payout per verified holder, paid by hand like the other payouts.
export default function DistributionsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t, lang } = useLabels(DISTRIBUTIONS);
  const fb = useFeedback();
  const [props, setProps] = useState<Prop[]>([]);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [unlocked, setUnlocked] = useState(false);
  const [propertyId, setPropertyId] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [gross, setGross] = useState('');
  const [feePct, setFeePct] = useState('0');
  const [note, setNote] = useState('');
  const [view, setView] = useState<{ title: string; start: string; end: string; run: Run } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const fail = useCallback((e: any) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + e.message); }, [onUnauthorized]);
  const load = useCallback(() => {
    adminApi<{ runs: Saved[]; unlocked: boolean }>('/api/admin/distributions').then((d) => { setSaved(d.runs); setUnlocked(d.unlocked === true); }).catch(fail);
  }, [fail]);
  useEffect(() => {
    adminApi<{ properties: Prop[] }>('/api/admin/properties').then((d) => setProps(d.properties.filter((p) => Number(p.totalShares) > 0))).catch(fail);
    load();
  }, [fail, load]);

  const body = (action: string) => JSON.stringify({ action, propertyId, start, end, gross, feePct, note });
  const post = async (action: string, ok: (r: any) => void) => {
    setBusy(true); setMsg('');
    try { ok(await adminApi('/api/admin/distributions', { method: 'POST', body: body(action) })); } catch (e: any) { fail(e); }
    setBusy(false);
  };
  const exportCsv = (title: string, s: string, e: string, run: Run) => downloadCsv(`distribution-${s}_${e}.csv`,
    ['property', 'period', 'username', 'uid', 'shares_at_end', 'share_days', 'amount_pi'],
    run.rows.map((r) => [title, `${s} to ${e}`, r.username, r.uid, r.sharesAtEnd, r.shareDays, r.amount]));
  const openSaved = (id: string) => adminApi<{ run: any }>('/api/admin/distributions?id=' + id).then((d) => setView({ title: d.run.propertyTitle, start: d.run.start, end: d.run.end, run: d.run })).catch(fail);
  const cancel = async (id: string) => {
    const ask = await fb.confirm({ title: t('confirmCancel'), confirmLabel: t('cancel'), danger: true });
    if (!ask.ok) return;
    setBusy(true);
    try { await adminApi('/api/admin/distributions', { method: 'POST', body: JSON.stringify({ action: 'cancel', id }) }); load(); } catch (e: any) { fail(e); }
    setBusy(false);
  };

  const approve = async (s: Saved) => {
    const ask = await fb.confirm({ title: t('approveBtn'), body: t('approveBody'), confirmLabel: t('approveBtn'), danger: true, typeToConfirm: String(s.net) });
    if (!ask.ok) return;
    const typed = String(s.net);
    setBusy(true); setMsg('');
    try {
      const r = await adminApi<{ paid: number; paidAmount: number; held: number; heldAmount: number }>('/api/admin/distributions', { method: 'POST', body: JSON.stringify({ action: 'approve', id: s.id, confirm: typed }) });
      setMsg(t('approved', { paid: r.paid, amount: r.paidAmount, held: r.held, heldAmount: r.heldAmount }));
      load();
    } catch (e: any) { fail(e); }
    setBusy(false);
  };

  return (
    <Card title={t('title')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro', { state: t(unlocked ? 'stateOn' : 'stateOff') })}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('property')}>
          <select aria-label={t('property')} className={inputCls} value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
            <option value="">{t('pickProperty')}</option>
            {props.map((p) => <option key={p.id} value={p.id}>{t('propertyOption', { title: p.title, n: p.totalShares ?? 0 })}</option>)}
          </select>
        </Field>
        <Field label={t('gross')}><input aria-label={t('grossAria')} dir="ltr" inputMode="decimal" className={inputCls} value={gross} onChange={(e) => setGross(e.target.value)} /></Field>
        <Field label={t('from')}><input aria-label={t('from')} type="date" dir="ltr" className={inputCls} value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label={t('to')}><input aria-label={t('toAria')} type="date" dir="ltr" className={inputCls} value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
        <Field label={t('feePct')}><input aria-label={t('feeAria')} dir="ltr" inputMode="decimal" className={inputCls} value={feePct} onChange={(e) => setFeePct(e.target.value)} /></Field>
        <Field label={t('note')}><input aria-label={t('noteAria')} maxLength={200} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Btn kind="ghost" disabled={busy || !propertyId || !start || !end || !gross} onClick={() => post('preview', (r) => setView({ title: r.propertyTitle, start: r.start, end: r.end, run: r.run }))}>{t('preview')}</Btn>
        <Btn disabled={busy || !propertyId || !start || !end || !gross} onClick={() => post('save', () => { setMsg(t('saved')); load(); })}>{t('saveDraft')}</Btn>
      </div>
      {msg && <p className="mt-2 text-sm">{msg}</p>}

      {view && (
        <div className="mt-4 rounded-xl border border-border p-3 text-sm">
          <div className="mb-2 font-bold">{t('viewHead', { title: view.title, start: view.start, end: view.end, days: view.run.days, shares: view.run.totalShares })}</div>
          <div className="mb-2 grid grid-cols-2 gap-1 text-xs sm:grid-cols-5">
            <span>{t('tGross', { v: view.run.gross })}</span><span>{t('tFee', { v: view.run.fee })}</span><span>{t('tNet', { v: view.run.net })}</span>
            <span>{t('tAlloc', { v: view.run.allocated })}</span><span>{t('tUnalloc', { v: view.run.unallocated })}</span>
          </div>
          {view.run.rows.length === 0 ? <p className="text-xs text-muted-foreground">{t('noHolders')}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs" dir="ltr">
                <thead><tr className="text-left text-muted-foreground"><th className="p-1">user</th><th className="p-1">shares (end)</th><th className="p-1">share-days</th><th className="p-1">amount (Pi)</th></tr></thead>
                <tbody>{view.run.rows.map((r) => <tr key={r.uid} className="border-t border-border"><td className="p-1">{r.username || r.uid}</td><td className="p-1">{r.sharesAtEnd}</td><td className="p-1">{r.shareDays}</td><td className="p-1">{r.amount}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          <div className="mt-2 flex gap-2"><Btn small kind="ghost" onClick={() => exportCsv(view.title, view.start, view.end, view.run)}>{t('exportCsv')}</Btn><Btn small kind="ghost" onClick={() => setView(null)}>{t('close')}</Btn></div>
        </div>
      )}

      {saved.length > 0 && (
        <div className="mt-4">
          <div className="mb-1 text-sm font-bold">{t('savedTitle')}</div>
          {saved.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-1.5 text-xs">
              <span>{t('savedLine', { title: s.propertyTitle, start: s.start, end: s.end, net: s.net, holders: s.holders, extra: s.paidRows !== null ? t('savedExtra', { paid: s.paidRows, held: s.heldRows ?? 0 }) : '', date: fmtDate(s.createdAt, lang), note: s.note ? ` · ${s.note}` : '' })}</span>
              <span className="flex items-center gap-1">
                <Badge tone={s.status === 'draft' || s.status === 'approved' ? 'gold' : 'gray'}>{isKey(`status_${s.status}`) ? t(`status_${s.status}` as Key) : s.status}</Badge>
                <Btn small kind="ghost" onClick={() => openSaved(s.id)}>{t('open')}</Btn>
                {s.status === 'draft' && <Btn small kind="danger" disabled={busy} onClick={() => cancel(s.id)}>{t('cancel')}</Btn>}
                {(s.status === 'draft' || s.status === 'approving') && <Btn small disabled={busy || !unlocked} onClick={() => approve(s)}>{t(unlocked ? 'approveBtn' : 'locked')}</Btn>}
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
