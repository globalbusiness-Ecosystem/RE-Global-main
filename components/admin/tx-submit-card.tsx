'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Badge, inputCls, fmtDate } from './admin-ui';
import { useLabels } from './admin-lang';
import { TXS } from '@/lib/admin-panels-i18n';
import { isFinalStatus, type Inspected } from '@/lib/tx-inspect';
import { SIGNED_TX_EVENT } from '@/lib/tx-prefill';
import { fmtNum } from '@/lib/lab-overview';

type Rec = { hash: string; fn: string; source: string; by: string; at: string; status: string; ledger: number | null; error: string };
type Out = { checked: boolean; reason?: string; info?: Inspected; sent?: boolean; record?: Rec };

const tone = (s: string) => (s === 'SUCCESS' ? 'green' : s === 'FAILED' || s === 'ERROR' ? 'red' : 'gold');

// Pastes a transaction that was signed in the person's own wallet, shows what is inside it, relays it after a second confirmation and follows its status.
// It holds no key and signs nothing.
export default function TxSubmitCard({ contractId, onUnauthorized }: { contractId: string; onUnauthorized: () => void }) {
  const { lang, t } = useLabels(TXS);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<Out | null>(null);
  const [asking, setAsking] = useState(false);
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [msg, setMsg] = useState('');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const fail = useCallback((e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('err'))); }, [onUnauthorized, t]);
  const load = useCallback(() => {
    adminApi<{ rows: Rec[] }>(`/api/admin/tx-submit?contractId=${contractId}`).then((d) => setRows(d.rows)).catch((e) => { fail(e); setRows([]); });
  }, [contractId, fail]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  const refresh = useCallback(async (hash: string) => {
    try {
      const d = await adminApi<{ record: Rec }>(`/api/admin/tx-submit?hash=${hash}`);
      setOut((o) => (o ? { ...o, record: d.record } : o));
      if (isFinalStatus(d.record.status)) { if (timer.current) clearInterval(timer.current); timer.current = null; load(); }
    } catch (e) { fail(e); }
  }, [fail, load]);

  const run = async (action: 'inspect' | 'send', override?: string) => {
    setBusy(true); setMsg(''); setAsking(false);
    if (action === 'inspect') setOut(null);
    try {
      const d = await adminApi<{ result: Out }>('/api/admin/tx-submit', { method: 'POST', body: JSON.stringify({ action, contractId, xdr: override ?? text }) });
      setOut(d.result);
      if (action === 'send' && d.result.sent && d.result.record) {
        const h = d.result.record.hash;
        if (timer.current) clearInterval(timer.current);
        let n = 0;
        timer.current = setInterval(() => { n += 1; if (n > 20) { if (timer.current) clearInterval(timer.current); timer.current = null; return; } void refresh(h); }, 4000);
        load();
      }
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  // A signature made in the browser wallet lands here: the box fills and the transaction is checked at once (it is sent only after the two confirmations below).
  useEffect(() => {
    const on = (e: Event) => {
      const x = ((e as CustomEvent).detail as { xdr?: unknown } | undefined)?.xdr;
      if (typeof x !== 'string' || !x) return;
      setText(x); setAsking(false); void run('inspect', x);
      document.getElementById('tx-submit-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    window.addEventListener(SIGNED_TX_EVENT, on);
    return () => window.removeEventListener(SIGNED_TX_EVENT, on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const info = out?.info;
  const rec = out?.record;
  const outcome = out && out.checked && out.reason && !out.sent ? out.reason : '';
  return (
    <div id="tx-submit-card">
    <Card title={t('title')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      <label className="block text-xs font-semibold">{t('paste')}
        <textarea className={inputCls + ' mt-1 font-mono'} dir="ltr" rows={4} value={text} onChange={(e) => { setText(e.target.value); setOut(null); setAsking(false); }} />
      </label>
      <div className="mt-2"><Btn onClick={() => run('inspect')} disabled={busy || !text.trim()}>{busy && !asking ? t('checking') : t('check')}</Btn></div>
      {msg && <p className="mt-2 text-xs" role="status">{msg}</p>}
      {out && !out.checked && <p className="mt-3 text-xs text-red-500" role="alert">{t(`r_${out.reason}` as never)}</p>}
      {info && (
        <div className="mt-3 space-y-1 rounded-xl border border-border p-3 text-xs">
          <p className="font-bold text-green-600">{t('checkedOk')}</p>
          <p><span className="text-muted-foreground">{t('sum_fn')}: </span><b dir="ltr">{info.fn}</b></p>
          <p><span className="text-muted-foreground">{t('sum_args')}: </span></p>
          <ul className="break-all font-mono" dir="ltr">{info.args.map((a, i) => <li key={i}>{a}</li>)}</ul>
          <p><span className="text-muted-foreground">{t('sum_source')}: </span><span className="break-all font-mono" dir="ltr">{info.source}</span></p>
          <p className="text-muted-foreground">{t('sum_fee')}: {fmtNum(Number(info.fee), lang)} · {t('sum_expires')}: {fmtDate(info.expiresAt, lang)}</p>
          {info.unsignedAuth.length > 0 && <p className="text-red-500" role="alert">{t('x_auth_unsigned', { a: info.unsignedAuth.join(', ') })}</p>}
          {!rec && info.unsignedAuth.length === 0 && (asking ? (
            <div className="mt-2 rounded-lg border border-red-500/40 p-2" role="alertdialog" aria-label={t('sendWarn')}>
              <p className="font-semibold text-red-500">{t('sendWarn')}</p>
              <div className="mt-2 flex gap-2"><Btn small kind="danger" onClick={() => run('send')} disabled={busy}>{busy ? t('sending') : t('sendYes')}</Btn><Btn small kind="ghost" onClick={() => setAsking(false)} disabled={busy}>{t('sendNo')}</Btn></div>
            </div>
          ) : <div className="mt-2"><Btn onClick={() => setAsking(true)}>{t('send')}</Btn></div>)}
        </div>
      )}
      {outcome === 'already_sent' || outcome === 'unreachable' || outcome === 'ERROR' || outcome === 'TRY_AGAIN_LATER' ? <p className="mt-3 text-xs text-red-500" role="alert">{t(`x_${outcome}` as never)}</p> : null}
      {rec && (
        <div className="mt-3 space-y-1 rounded-xl border border-border p-3 text-xs" role="status">
          {out?.sent && <p className="font-bold">{t('sent')}</p>}
          <p><Badge tone={tone(rec.status)}>{t(`st_${rec.status}` as never)}</Badge> {rec.ledger ? <span className="text-muted-foreground">{t('ledger', { n: fmtNum(rec.ledger, lang) })}</span> : null}</p>
          <p className="break-all font-mono" dir="ltr">{t('hash')}: {rec.hash}</p>
          {!isFinalStatus(rec.status) && <Btn small kind="ghost" onClick={() => refresh(rec.hash)}>{t('refresh')}</Btn>}
        </div>
      )}
      <h3 className="mb-1 mt-4 text-xs font-bold text-muted-foreground">{t('history')}</h3>
      {!rows ? <p className="text-xs text-muted-foreground" role="status">…</p> : rows.length === 0 ? <p className="text-xs text-muted-foreground">{t('none')}</p> : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
          {rows.map((r) => (
            <li key={r.hash} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-xs">
              <span className="font-semibold tabular-nums">{fmtDate(r.at, lang)}</span>
              <b dir="ltr">{r.fn}</b>
              <Badge tone={tone(r.status)}>{t(`st_${r.status}` as never)}</Badge>
              {r.by && <span className="text-muted-foreground">{t('by', { a: r.by })}</span>}
              <span className="ms-auto font-mono text-muted-foreground" dir="ltr">{r.hash.slice(0, 8)}…</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
    </div>
  );
}
