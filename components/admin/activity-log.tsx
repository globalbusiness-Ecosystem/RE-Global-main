'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Empty, Stat, Badge, LoadState, inputCls, fmtDate } from './admin-ui';
import { auditLabel, auditSummary, rowTitle } from '@/lib/audit-labels';
import { actionKeyOf, actorOf, actorsOf, auditStats, filterAudit, groupByDay, PAGE, PERIODS, riskOfRow, RISKS, type AuditRow, type Risk } from '@/lib/audit-view';
import { fmtNum } from '@/lib/lab-overview';
import { useLabels } from './admin-lang';
import { AUDV, DASH } from '@/lib/admin-panels-i18n';
import { downloadCsv } from '@/lib/csv-download';

type Key = keyof typeof AUDV;
const TONE: Record<Risk, 'red' | 'gold' | 'gray'> = { critical: 'red', important: 'gold', info: 'gray' };

// The admin activity log as an audit trail: a period, how many sensitive actions, who did what, grouped by day, with filters and a CSV
// of exactly what is on screen. Opens on demand. It only reads.
export default function ActivityLog({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(DASH);
  const { t: a } = useLabels(AUDV);
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState<number>(7);
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState('');
  const [risk, setRisk] = useState('all');
  const [action, setAction] = useState('all');
  const [actor, setActor] = useState('all');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(PAGE);

  const load = useCallback(() => {
    setError(''); setRows(null);
    adminApi<{ rows: AuditRow[]; truncated: boolean }>(`/api/admin/audit?days=${days}&limit=1000`)
      .then((d) => { setRows(d.rows); setTruncated(d.truncated); })
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [days, onUnauthorized]);
  useEffect(() => { if (open) load(); }, [open, load]);

  const label = useCallback((x: string) => auditLabel(x, lang), [lang]);
  const stats = useMemo(() => auditStats(rows ?? []), [rows]);
  const actors = useMemo(() => actorsOf(rows ?? []), [rows]);
  const title = useCallback((r: AuditRow) => rowTitle(r, lang), [lang]);
  const used = useMemo(() => [...new Map((rows ?? []).map((r) => [actionKeyOf(r), title(r)] as const))].sort((x, y) => x[1].localeCompare(y[1])), [rows, title]);
  const filtered = useMemo(() => filterAudit(rows ?? [], { risk, action, actor, q }, label, title), [rows, risk, action, actor, q, label, title]);
  const offset = -new Date().getTimezoneOffset();
  const groups = useMemo(() => groupByDay(filtered.slice(0, shown), offset), [filtered, shown, offset]);

  const dayName = (day: string): string => {
    const today = new Date(Date.now() + offset * 60000).toISOString().slice(0, 10);
    const yest = new Date(Date.now() + offset * 60000 - 86400000).toISOString().slice(0, 10);
    return day === today ? a('today') : day === yest ? a('yesterday') : day;
  };
  const reset = () => setShown(PAGE);

  if (!open) return <div className="text-center"><Btn kind="ghost" onClick={() => setOpen(true)}>{t('logOpen')}</Btn></div>;
  if (!rows) return <LoadState error={error} retry={load} />;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label={a('statTotal')} value={fmtNum(stats.total, lang)} />
        <Stat label={a('statCritical')} value={fmtNum(stats.critical, lang)} />
        <Stat label={a('statActors')} value={fmtNum(stats.actors, lang)} />
        <Stat label={a('statSignIns')} value={fmtNum(stats.signIns, lang)} />
        <Stat label={a('statFailed')} value={fmtNum(stats.failedSignIns, lang)} />
      </div>
      <Card
        title={t('logTitle', { n: filtered.length })}
        right={<Btn small kind="ghost" disabled={!filtered.length} onClick={() => downloadCsv('admin-activity', [a('csvDate'), a('csvActor'), a('csvRisk'), a('csvAction'), a('csvDetails')], filtered.map((r) => [r.at ?? '', actorOf(r), a(`risk_${riskOfRow(r)}` as Key), title(r), auditSummary(r.action, r.detail, lang)]))}>⬇️ CSV</Btn>}
      >
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={a('periodAria')} className="flex flex-wrap gap-1.5">
            {PERIODS.map((d) => (
              <button key={d} type="button" aria-pressed={days === d} onClick={() => { setDays(d); reset(); }}
                className={`rounded-full border px-3 py-1 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${days === d ? 'border-accent bg-accent text-black' : 'border-border text-foreground hover:bg-muted'}`}>{a(`p${d}` as Key)}</button>
            ))}
          </div>
          <div role="group" aria-label={a('riskAria')} className="flex flex-wrap gap-1.5">
            {(['all', ...RISKS] as const).map((k) => (
              <button key={k} type="button" aria-pressed={risk === k} onClick={() => { setRisk(k); reset(); }}
                className={`rounded-full border px-3 py-1 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${risk === k ? 'border-accent bg-accent text-black' : 'border-border text-foreground hover:bg-muted'}`}>{a(`risk_${k}` as Key)}</button>
            ))}
          </div>
        </div>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <select aria-label={a('actorAria')} className={inputCls} value={actor} onChange={(e) => { setActor(e.target.value); reset(); }}>
            <option value="all">{a('actorAll')}</option>
            {actors.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
          <select aria-label={t('logAria')} className={inputCls} value={action} onChange={(e) => { setAction(e.target.value); reset(); }}>
            <option value="all">{t('logAll')}</option>
            {used.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
          </select>
          <input className={inputCls} placeholder={a('search')} aria-label={a('search')} maxLength={80} value={q} onChange={(e) => { setQ(e.target.value); reset(); }} />
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">{a('note')}</p>
        {truncated && <p className="mt-2 rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-2 text-xs text-yellow-100" role="status">{a('truncated')}</p>}
      </Card>
      {filtered.length === 0 ? <Empty>{t('logNone')}</Empty> : groups.map((g) => (
        <section key={g.day} aria-label={dayName(g.day)}>
          <h3 className="mb-1 px-1 text-xs font-bold text-muted-foreground">{dayName(g.day)}</h3>
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {g.rows.map((r) => {
              const rk = riskOfRow(r); const who = actorOf(r);
              return (
                <li key={r.id} className={`flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2.5 text-sm ${rk === 'critical' ? 'bg-red-500/5' : ''}`}>
                  <Badge tone={TONE[rk]}>{a(`risk_${rk}` as Key)}</Badge>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-foreground">{title(r)}</p>
                    <p className="break-words text-xs text-muted-foreground">{[auditSummary(r.action, r.detail, lang), who && r.action !== 'admin.write' ? a('by', { a: who }) : ''].filter(Boolean).join(' · ')}</p>
                  </div>
                  <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground/80">{fmtDate(r.at, lang)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{a('shownOf', { a: fmtNum(Math.min(shown, filtered.length), lang), b: fmtNum(filtered.length, lang) })}</span>
        {filtered.length > shown && <Btn small kind="ghost" onClick={() => setShown(shown + PAGE)}>{a('more', { n: fmtNum(Math.min(PAGE, filtered.length - shown), lang) })}</Btn>}
      </div>
    </div>
  );
}
