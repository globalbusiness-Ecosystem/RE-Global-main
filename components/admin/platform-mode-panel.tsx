'use client';

import { useEffect, useState } from 'react';
import { MODES, modeRank, type PlatformMode } from '@/lib/platform-mode';
import { adminApi, UnauthorizedError, Badge, Btn, Card, fmtDate, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { MODEP } from '@/lib/admin-panels-i18n';

type State = { ceiling: PlatformMode; chosen: PlatformMode; effective: PlatformMode; revision: number };
type Data = { state: State; blocking: string[]; confirmWord: string; history: { revision: number; from: string; to: string; at: string; by: string; note: string }[] };
type Key = keyof typeof MODEP & string;

// The owner's button between sandbox and real money. The Vercel ceiling always wins; going up needs a clean readiness list,
// the acknowledgement and the typed words; going down is one click.
export default function PlatformModePanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(MODEP);
  const [data, setData] = useState<Data | null>(null);
  const [target, setTarget] = useState<PlatformMode | null>(null);
  const [ack, setAck] = useState(false);
  const [word, setWord] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); };
  const load = () => adminApi<Data>('/api/admin/platform-mode').then(setData).catch(fail);
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const name = (m: string) => t(`mode_${m}` as Key);
  if (!data) return <Card title={t('title')}><p className="text-sm text-muted-foreground" role="status">{msg || '…'}</p></Card>;
  const { state, blocking } = data;
  const canUp = MODES.filter((m) => modeRank(m) > modeRank(state.chosen) && modeRank(m) <= modeRank(state.ceiling));
  const down = MODES.filter((m) => modeRank(m) < modeRank(state.chosen));

  const send = async (to: PlatformMode, extra: Record<string, unknown> = {}) => {
    setBusy(true); setMsg('');
    try {
      const res = await fetch('/api/admin/platform-mode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target: to, note, ...extra }) });
      const d = await res.json().catch(() => ({}));
      if (res.status === 401) { onUnauthorized(); return; }
      if (!res.ok || d?.ok === false) {
        const why = Array.isArray(d?.reasons) ? (d.reasons as string[]).map((r) => (`reason_${r}` in MODEP ? t(`reason_${r}` as Key) : r)).join(', ') : t('error');
        setMsg('❌ ' + t('refused', { why }));
        await load();
        return;
      }
      setMsg(t('done', { mode: name(d.state.effective) })); setTarget(null); setAck(false); setWord(''); setNote(''); await load();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const lower = (m: PlatformMode) => {
    const ask = m === 'SANDBOX' ? t('stopConfirm') : t('downConfirm', { mode: name(m) });
    if (window.confirm(ask)) send(m);
  };

  const ready = blocking.length === 0;
  const formOk = target !== null && ready && ack && word === data.confirmWord;
  return (
    <Card title={t('title')} right={<Badge tone={state.effective === 'SANDBOX' ? 'blue' : 'gold'}>{name(state.effective)}</Badge>}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      <dl className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-input p-3"><dt className="text-xs text-muted-foreground">{t('current')}</dt><dd className="text-sm font-bold text-foreground">{name(state.effective)}</dd></div>
        <div className="rounded-xl border border-border bg-input p-3"><dt className="text-xs text-muted-foreground">{t('ceiling')}</dt><dd className="text-sm font-bold text-foreground">{name(state.ceiling)}</dd></div>
        <div className="rounded-xl border border-border bg-input p-3"><dt className="text-xs text-muted-foreground">{t('chosen')}</dt><dd className="text-sm font-bold text-foreground">{name(state.chosen)}</dd></div>
      </dl>

      {state.ceiling === 'SANDBOX' ? (
        <p className="mb-3 rounded-xl border border-border bg-muted p-3 text-xs text-foreground/80" role="status">{t('lockedCeiling')}</p>
      ) : (
        <p className={`mb-3 rounded-xl border p-3 text-xs ${ready ? 'border-green-500/30 bg-green-500/10 text-green-300' : 'border-red-500/40 bg-red-500/10 text-red-200'}`} role="status">
          {ready ? t('readyYes') : t('readyNo', { n: blocking.length })}
        </p>
      )}

      <div className="mb-3 flex flex-wrap gap-2">
        {canUp.map((m) => <Btn key={m} kind={target === m ? 'gold' : 'ghost'} onClick={() => { setTarget(target === m ? null : m); setMsg(''); }} disabled={busy}>{t('goTo', { mode: name(m) })}</Btn>)}
        {down.map((m) => <Btn key={m} kind={m === 'SANDBOX' ? 'danger' : 'ghost'} onClick={() => lower(m)} disabled={busy}>{m === 'SANDBOX' ? t('stop') : t('goTo', { mode: name(m) })}</Btn>)}
      </div>

      {target && (
        <div className="mb-3 space-y-3 rounded-xl border border-border bg-input p-3">
          <p className="text-sm text-foreground">{name(target)}: {t(`desc_${target}` as Key)}</p>
          <label className="flex items-start gap-2 text-sm text-foreground">
            <input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} />{t('ack')}
          </label>
          <label className="block text-xs text-muted-foreground">{t('typeWord', { word: data.confirmWord })}
            <input className={inputCls + ' mt-1'} dir="ltr" autoComplete="off" value={word} onChange={(e) => setWord(e.target.value)} />
          </label>
          <input className={inputCls} maxLength={120} placeholder={t('note')} aria-label={t('note')} value={note} onChange={(e) => setNote(e.target.value)} />
          <Btn onClick={() => send(target, { ack, confirm: word })} disabled={busy || !formOk}>{busy ? t('switching') : t('goTo', { mode: name(target) })}</Btn>
        </div>
      )}
      {msg && <p className="mb-3 text-xs text-foreground/80" role="status">{msg}</p>}

      <h3 className="mb-2 text-xs font-bold text-muted-foreground">{t('historyTitle')}</h3>
      {data.history.length === 0 ? <p className="text-sm text-muted-foreground">{t('noHistory')}</p> : (
        <ul className="space-y-1.5">
          {data.history.map((h) => (
            <li key={h.revision} className="rounded-xl border border-border bg-input p-2.5 text-xs text-foreground">
              r{h.revision} · {fmtDate(h.at, lang)} · {h.by} · {h.from} → {h.to}{h.note ? ' · ' + h.note : ''}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
