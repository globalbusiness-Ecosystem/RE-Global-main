'use client';

import { useEffect, useState } from 'react';
import { drillAgeDays, lastDrill, FRESH_DAYS, MAX_MINUTES, MAX_NOTE, type DrillEntry } from '@/lib/drill';
import { adminApi, UnauthorizedError, Badge, Btn, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { DRL } from '@/lib/admin-panels-i18n';

const fmt = (iso: string) => iso.slice(0, 16).replace('T', ' ') + ' UTC';

// The drill log of one contract: when the arbiters last practised a pause and resume, and a button to write down a new one. It writes only to our own log.
export default function EmergencyDrill({ contractId, onUnauthorized }: { contractId: string; onUnauthorized: () => void }) {
  const { t } = useLabels(DRL);
  const [entries, setEntries] = useState<DrillEntry[] | null>(null);
  const [minutes, setMinutes] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); };
  useEffect(() => { adminApi<{ entries: DrillEntry[] }>('/api/admin/emergency-drill').then((d) => setEntries(d.entries)).catch(fail); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const record = async () => {
    setBusy(true); setMsg('');
    try {
      const d = await adminApi<{ entries: DrillEntry[] }>('/api/admin/emergency-drill', { method: 'POST', body: JSON.stringify({ contractId, minutes, note }) });
      setEntries(d.entries); setMinutes(''); setNote(''); setMsg(t('done'));
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const mine = (entries ?? []).filter((d) => d.contractId === contractId).slice(-5).reverse();
  const age = entries ? drillAgeDays(entries, contractId, Date.now()) : null;
  const last = entries ? lastDrill(entries, contractId) : null;
  return (
    <div className="mt-4 space-y-2 rounded-xl border border-border bg-input p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold">{t('title')}</span>
        {entries && <Badge tone={age === null ? 'red' : age <= FRESH_DAYS ? 'green' : 'gold'}>{age === null ? t('st_never') : age <= FRESH_DAYS ? t('st_fresh', { d: age }) : t('st_stale', { d: age })}</Badge>}
      </div>
      <p className="text-muted-foreground">{t('intro', { d: FRESH_DAYS })}</p>
      {last && <p>{t('last', { when: fmt(last.at), by: last.by })}</p>}
      <div className="grid gap-2 sm:grid-cols-3">
        <label>{t('minutes')}<input className={inputCls} dir="ltr" inputMode="numeric" maxLength={4} placeholder={`1–${MAX_MINUTES}`} value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
        <label className="sm:col-span-2">{t('note')}<input className={inputCls} maxLength={MAX_NOTE} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <p className="text-muted-foreground">{t('honest')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Btn small disabled={busy || !entries} onClick={() => void record()}>{t('record')}</Btn>
        {msg && <span role="status">{msg}</span>}
      </div>
      {mine.length > 0 && (
        <ul className="space-y-0.5 text-muted-foreground">
          <li className="font-semibold">{t('history')}</li>
          {mine.map((d) => <li key={d.at}>{fmt(d.at)} · {d.by}{d.minutes ? ` · ${d.minutes}m` : ''}{d.note ? ` · ${d.note}` : ''}</li>)}
        </ul>
      )}
      {entries && mine.length === 0 && <p className="text-muted-foreground">{t('none')}</p>}
    </div>
  );
}
