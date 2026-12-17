'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Badge, Field, inputCls, fmtDate, Failure, Loading } from './admin-ui';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';
import { COMPLIANCE } from '@/lib/admin-panels-i18n';
import { NOTIFY_HOURS, REQUEST_DAYS, INCIDENT_STATUS, REQUEST_STATUS, SEVERITIES, REQUEST_KINDS, type ClockState } from '@/lib/compliance';

type Note = { at: number; by: string; text: string };
type Clock = { state: ClockState; hoursLeft: number };
type Inc = { id: string; title: string; description: string; severity: string; personalData: boolean; status: string; discoveredAtMs: number; deadlineMs: number | null; clock: Clock; notes: Note[] };
type Rq = { id: string; kind: string; requester: string; note: string; status: string; receivedAtMs: number; deadlineMs: number; clock: Clock; notes: Note[] };

type Key = keyof typeof COMPLIANCE;
const isKey = (k: string): k is Key => k in COMPLIANCE;

function ClockBadge({ c }: { c: Clock }) {
  const { t } = useLabels(COMPLIANCE);
  if (c.state === 'none') return <Badge tone="gray">{t('clk_none')}</Badge>;
  if (c.state === 'stopped') return <Badge tone="green">{t('clk_stopped')}</Badge>;
  if (c.state === 'late') return <Badge tone="red">{t('clk_late')}</Badge>;
  const d = Math.floor(c.hoursLeft / 24);
  return <Badge tone={c.state === 'soon' ? 'gold' : 'blue'}>{c.hoursLeft >= 48 ? t('clk_days', { n: d }) : t('clk_hours', { n: Math.max(0, c.hoursLeft) })}</Badge>;
}

// Incidents (a leak, a lost device, an attack) and privacy requests (copy, erase, fix, object). Nothing here can be deleted: entries move forward and gather dated notes.
export default function CompliancePanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t, lang } = useLabels(COMPLIANCE);
  const fb = useFeedback();
  // A name such as "sev_high" or "inc_open"; an id that is not in the dictionary is shown as it is.
  const nm = (prefix: string, id: string): string => { const k = `${prefix}_${id}`; return isKey(k) ? t(k) : id; };
  const when = (ms: number): string => fmtDate(new Date(ms).toISOString(), lang);
  const [data, setData] = useState<{ incidents: Inc[]; requests: Rq[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [it, setIt] = useState({ title: '', description: '', severity: 'medium', personalData: true });
  const [rq, setRq] = useState({ kind: 'access', requester: '', note: '' });

  const load = useCallback(() => {
    adminApi<{ incidents: Inc[]; requests: Rq[] }>('/api/admin/compliance-register')
      .then(setData)
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(() => { load(); }, [load]);

  const send = async (method: 'POST' | 'PATCH', body: Record<string, unknown>) => {
    setBusy(true); setError('');
    try { await adminApi('/api/admin/compliance-register', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); load(); return true; }
    catch (e) { if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message); return false; }
    finally { setBusy(false); }
  };
  const addNote = async (type: 'incident' | 'request', id: string) => {
    const ask = await fb.confirm({ title: t('noteBtn'), reasonLabel: t('notePrompt'), requireReason: true, confirmLabel: t('noteBtn') });
    if (ask.ok) void send('PATCH', { type, id, note: ask.reason });
  };

  if (error && !data) return <Failure message={error} retry={() => { setError(''); load(); }} />;
  if (!data) return <Loading />;
  const noteList = (notes: Note[]) => notes.length ? (
    <ul className="mt-2 space-y-1 border-t border-border pt-2 text-xs text-muted-foreground">
      {notes.map((n, i) => <li key={i} dir="auto">{when(n.at)} · {n.by}: {n.text}</li>)}
    </ul>
  ) : null;

  return (
    <div className="space-y-4">
      {error ? <p className="text-xs text-red-400" role="alert">❌ {error}</p> : null}
      <p className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">{t('intro', { hours: NOTIFY_HOURS, days: REQUEST_DAYS })}</p>

      <Card title={t('incTitle', { n: data.incidents.filter((i) => i.status === 'open' || i.status === 'contained').length })}>
        {data.incidents.length === 0 ? <p className="text-sm text-muted-foreground">{t('noIncidents')}</p> : (
          <div className="space-y-2">
            {data.incidents.map((i) => (
              <div key={i.id} className="rounded-xl border border-border bg-card p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-foreground" dir="auto">{i.title}</span>
                  <Badge tone={i.severity === 'high' ? 'red' : i.severity === 'medium' ? 'gold' : 'gray'}>{nm('sev', i.severity)}</Badge>
                  <Badge tone="blue">{nm('inc', i.status)}</Badge>
                  {i.personalData ? <Badge tone="gold">{t('personalData')}</Badge> : null}
                  <ClockBadge c={i.clock} />
                </div>
                {i.description ? <p className="mt-1 text-xs text-foreground/80" dir="auto">{i.description}</p> : null}
                <p className="mt-1 text-xs text-muted-foreground">{t('discovered', { d: when(i.discoveredAtMs) })}{i.deadlineMs ? t('notifyBy', { d: when(i.deadlineMs) }) : ''}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <select value={i.status} disabled={busy} onChange={(e) => send('PATCH', { type: 'incident', id: i.id, status: e.target.value })} className={`${inputCls} !w-auto !py-1.5 text-xs`} aria-label={t('statusAria')}>
                    {INCIDENT_STATUS.map((s) => <option key={s} value={s}>{nm('inc', s)}</option>)}
                  </select>
                  <Btn small kind="ghost" onClick={() => addNote('incident', i.id)} disabled={busy}>{t('noteBtn')}</Btn>
                </div>
                {noteList(i.notes)}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title={t('addIncident')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('incTitleLabel')}><input className={inputCls} value={it.title} maxLength={120} onChange={(e) => setIt({ ...it, title: e.target.value })} /></Field>
          <Field label={t('severity')}><select className={inputCls} value={it.severity} onChange={(e) => setIt({ ...it, severity: e.target.value })}>{SEVERITIES.map((s) => <option key={s} value={s}>{nm('sev', s)}</option>)}</select></Field>
        </div>
        <Field label={t('whatHappened')}><textarea className={inputCls} rows={3} value={it.description} maxLength={2000} onChange={(e) => setIt({ ...it, description: e.target.value })} /></Field>
        <label className="mt-2 flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={it.personalData} onChange={(e) => setIt({ ...it, personalData: e.target.checked })} /> {t('personalCheck')}</label>
        <div className="mt-3"><Btn disabled={busy || !it.title.trim()} onClick={async () => { if (await send('POST', { type: 'incident', ...it })) setIt({ title: '', description: '', severity: 'medium', personalData: true }); }}>{t('recordInc')}</Btn></div>
      </Card>

      <Card title={t('rqTitle', { n: data.requests.filter((r) => r.status === 'open').length })}>
        {data.requests.length === 0 ? <p className="text-sm text-muted-foreground">{t('noRequests')}</p> : (
          <div className="space-y-2">
            {data.requests.map((r) => (
              <div key={r.id} className="rounded-xl border border-border bg-card p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-foreground">{nm('kind', r.kind)}</span>
                  <span className="text-xs text-foreground/80" dir="auto">{r.requester}</span>
                  <Badge tone="blue">{nm('rq', r.status)}</Badge>
                  <ClockBadge c={r.clock} />
                </div>
                {r.note ? <p className="mt-1 text-xs text-foreground/80" dir="auto">{r.note}</p> : null}
                <p className="mt-1 text-xs text-muted-foreground">{t('received', { a: when(r.receivedAtMs), b: when(r.deadlineMs) })}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <select value={r.status} disabled={busy} onChange={(e) => send('PATCH', { type: 'request', id: r.id, status: e.target.value })} className={`${inputCls} !w-auto !py-1.5 text-xs`} aria-label={t('statusAria')}>
                    {REQUEST_STATUS.map((s) => <option key={s} value={s}>{nm('rq', s)}</option>)}
                  </select>
                  <Btn small kind="ghost" onClick={() => addNote('request', r.id)} disabled={busy}>{t('noteBtn')}</Btn>
                </div>
                {noteList(r.notes)}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title={t('addRequest')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('reqKind')}><select className={inputCls} value={rq.kind} onChange={(e) => setRq({ ...rq, kind: e.target.value })}>{REQUEST_KINDS.map((k) => <option key={k} value={k}>{nm('kind', k)}</option>)}</select></Field>
          <Field label={t('requester')}><input className={inputCls} value={rq.requester} maxLength={120} onChange={(e) => setRq({ ...rq, requester: e.target.value })} /></Field>
        </div>
        <Field label={t('noteLabel')}><textarea className={inputCls} rows={2} value={rq.note} maxLength={2000} onChange={(e) => setRq({ ...rq, note: e.target.value })} /></Field>
        <div className="mt-3"><Btn disabled={busy || !rq.requester.trim()} onClick={async () => { if (await send('POST', { type: 'request', ...rq })) setRq({ kind: 'access', requester: '', note: '' }); }}>{t('recordReq', { days: REQUEST_DAYS })}</Btn></div>
      </Card>
    </div>
  );
}
