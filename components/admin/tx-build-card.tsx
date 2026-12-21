'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, inputCls, fmtDate } from './admin-ui';
import { useLabels } from './admin-lang';
import { TXB } from '@/lib/admin-panels-i18n';
import { STEPS, STEP_IDS, isStepId, type FieldKind, type StepId } from '@/lib/tx-steps';
import { ARBITER_REQUEST_EVENT, PREFILL_EVENT, SIGNED_TX_EVENT } from '@/lib/tx-prefill';
import WalletSignButton from './wallet-sign-button';
import { downloadFile } from '@/lib/file-download';
import { fmtNum } from '@/lib/lab-overview';

type Result =
  | { ok: false; error: string; errors?: { key: string; code: string }[]; missing?: { role: string; address: string }[] }
  | { ok: true; fn: string; simulation: 'ok'; xdr: string; fee: string; needsAuth: string[]; sourceSigns: boolean; expiresAt: string }
  | { ok: true; fn: string; simulation: 'failed'; message: string; contractError: string | null };

const MULTI: FieldKind[] = ['payees', 'amounts', 'accounts'];

// Builds and simulates one deal step and shows the UNSIGNED transaction to be signed in the person's own wallet. It holds no key and sends nothing to the chain.
export default function TxBuildCard({ contractId, onUnauthorized }: { contractId: string; onUnauthorized: () => void }) {
  const { lang, t } = useLabels(TXB);
  const [step, setStep] = useState<StepId>('create');
  const [source, setSource] = useState('');
  const [input, setInput] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState('');

  // The deal screen fills the form with the step, its values and the signing wallet (only text fields; nothing is built or sent until the button is pressed).
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail as { step?: unknown; input?: Record<string, unknown>; source?: unknown } | undefined;
      if (!d || !isStepId(d.step)) return;
      const next: Record<string, string> = {};
      for (const f of STEPS[d.step].fields) { const v = d.input?.[f.key]; if (typeof v === 'string') next[f.key] = v; }
      setStep(d.step); setInput(next); setRes(null); setMsg('');
      if (typeof d.source === 'string') setSource(d.source);
    };
    window.addEventListener(PREFILL_EVENT, on);
    return () => window.removeEventListener(PREFILL_EVENT, on);
  }, []);

  const def = STEPS[step];
  const errOf = (k: string) => (res && !res.ok ? res.errors?.find((e) => e.key === k)?.code : undefined);
  const build = async () => {
    setBusy(true); setRes(null); setMsg(''); setCopied(false);
    try {
      const d = await adminApi<{ result: Result }>('/api/admin/tx-build', { method: 'POST', body: JSON.stringify({ contractId, step, source, input }) });
      setRes(d.result);
    } catch (e) { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : '')); } finally { setBusy(false); }
  };
  const [arbBusy, setArbBusy] = useState(false);
  const [arbMsg, setArbMsg] = useState('');
  // Builds the request file the arbiters sign (it holds nothing private) and hands it to the signing card below.
  const prepareArbiters = async () => {
    setArbBusy(true); setArbMsg('');
    try {
      const d = await adminApi<{ result: { ok: boolean; error?: string; request?: unknown } }>('/api/admin/arbiter-request', { method: 'POST', body: JSON.stringify({ action: 'prepare', contractId, step, source, input }) });
      if (d.result.ok && d.result.request) { window.dispatchEvent(new CustomEvent(ARBITER_REQUEST_EVENT, { detail: { request: d.result.request } })); setArbMsg(t('arbDone')); }
      else setArbMsg(d.result.error === 'no_auth_needed' ? t('arbNone') : t('arbFail'));
    } catch (e) { if (e instanceof UnauthorizedError) onUnauthorized(); else setArbMsg(t('arbFail')); } finally { setArbBusy(false); }
  };
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); } };

  const sourceErr = errOf('source');
  return (
    <div id="tx-build-card">
    <Card title={t('title')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      <label className="mb-3 block text-xs font-semibold">{t('step')}
        <select className={inputCls + ' mt-1'} value={step} onChange={(e) => { setStep(e.target.value as StepId); setInput({}); setRes(null); setMsg(''); }}>
          {STEP_IDS.map((s) => <option key={s} value={s}>{t(`s_${s}` as never)}</option>)}
        </select>
      </label>
      <p className="mb-3 text-xs text-muted-foreground">{t(`h_${step}` as never)}</p>
      <div className="space-y-3">
        {def.fields.map((f) => (
          <label key={f.key} className="block text-xs font-semibold">{t(`f_${f.key}` as never)}
            {f.kind === 'bool' ? (
              <select className={inputCls + ' mt-1'} value={input[f.key] ?? ''} onChange={(e) => setInput({ ...input, [f.key]: e.target.value })}>
                <option value="">—</option><option value="true">{t('v_true')}</option><option value="false">{t('v_false')}</option>
              </select>
            ) : MULTI.includes(f.kind) ? (
              <textarea className={inputCls + ' mt-1 font-mono'} dir="ltr" rows={3} value={input[f.key] ?? ''} onChange={(e) => setInput({ ...input, [f.key]: e.target.value })} />
            ) : (
              <input className={inputCls + ' mt-1 font-mono'} dir="ltr" value={input[f.key] ?? ''} onChange={(e) => setInput({ ...input, [f.key]: e.target.value })} />
            )}
            {errOf(f.key) && <span className="mt-1 block text-xs font-normal text-red-500" role="alert">{t(`e_${errOf(f.key)}` as never)}</span>}
          </label>
        ))}
        <label className="block text-xs font-semibold">{t('source')}
          <input className={inputCls + ' mt-1 font-mono'} dir="ltr" value={source} onChange={(e) => setSource(e.target.value)} />
          {sourceErr && <span className="mt-1 block text-xs font-normal text-red-500" role="alert">{t(`e_${sourceErr}` as never)}</span>}
        </label>
      </div>
      <div className="mt-3"><Btn onClick={build} disabled={busy}>{busy ? t('building') : t('build')}</Btn></div>
      {msg && <p className="mt-2 text-xs" role="status">{msg}</p>}
      {res && !res.ok && <p className="mt-3 text-xs text-red-500" role="alert">{t(`err_${res.error}` as never)}</p>}
      {res && !res.ok && res.missing?.map((m) => <p key={m.address} className="text-xs text-red-500" dir="ltr">{m.role}: {m.address}</p>)}
      {res && res.ok && res.simulation === 'failed' && (
        <div className="mt-3 rounded-xl border border-red-500/40 p-3 text-xs" role="alert">
          <p className="font-bold text-red-500">{t('failTitle')}</p>
          {res.contractError && <p className="mt-1">{`c_${res.contractError}` in TXB ? t(`c_${res.contractError}` as never) : res.contractError}</p>}
          <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-all text-muted-foreground" dir="ltr">{res.message}</pre>
        </div>
      )}
      {res && res.ok && res.simulation === 'ok' && (
        <div className="mt-3 space-y-2 rounded-xl border border-green-500/40 p-3 text-xs" role="status">
          <p className="font-bold text-green-600">{t('okTitle')}</p>
          <p className="text-muted-foreground">{t('fee', { n: fmtNum(Number(res.fee), lang) })} · {t('valid', { t: fmtDate(res.expiresAt, lang) })}</p>
          {res.needsAuth.length > 0 && <div><p className="font-semibold">{t('needsAuth', { a: res.needsAuth.join(', ') })}</p><p className="text-muted-foreground">{t('authNote')}</p><div className="mt-2"><Btn small onClick={prepareArbiters} disabled={arbBusy}>{arbBusy ? t('arbBusy') : t('arbBtn')}</Btn></div>{arbMsg && <p className="mt-1" role="status">{arbMsg}</p>}</div>}
          <p className="font-semibold">{t('xdr')}</p>
          <textarea readOnly aria-label={t('xdr')} className={inputCls + ' font-mono'} dir="ltr" rows={4} value={res.xdr} onFocus={(e) => e.currentTarget.select()} />
          <div className="flex flex-wrap gap-2">
            <Btn small kind="ghost" onClick={() => copy(res.xdr)}>{copied ? t('copied') : t('copy')}</Btn>
            <Btn small kind="ghost" onClick={() => downloadFile(`tx-${contractId.slice(0, 4)}-${res.fn}.xdr`, res.xdr, 'text/plain')}>{t('download')}</Btn>
          </div>
          {res.needsAuth.length === 0 && <WalletSignButton xdr={res.xdr} address={source.trim()} onSigned={(x) => window.dispatchEvent(new CustomEvent(SIGNED_TX_EVENT, { detail: { xdr: x } }))} />}
          {res.needsAuth.length === 0 && (
            <div><p className="text-muted-foreground">{t('signHint')}</p>
              <pre className="overflow-auto rounded-lg bg-black/20 p-2" dir="ltr">{`stellar tx sign --sign-with-key <IDENTITY> --network-passphrase "Pi Testnet" < tx-${contractId.slice(0, 4)}-${res.fn}.xdr \\\n  | stellar tx send --network-passphrase "Pi Testnet" --rpc-url https://rpc.testnet.minepi.com`}</pre></div>
          )}
        </div>
      )}
    </Card>
    </div>
  );
}
