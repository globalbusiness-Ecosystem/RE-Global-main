'use client';

import { useEffect, useMemo, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { ASG } from '@/lib/admin-panels-i18n';
import { arbiterCommands, parseJsonValues } from '@/lib/arbiter-input';
import { ARBITER_REQUEST_EVENT, SIGNED_TX_EVENT } from '@/lib/tx-prefill';
import { readRequestLite, signRequestWithWallet } from '@/lib/wallet-adapter';
import { walletApi } from '@/lib/wallet-store';
import WalletSignButton from './wallet-sign-button';
import { useWallet } from './wallet-bar';
import { WLT } from '@/lib/admin-panels-i18n';
import { downloadFile } from '@/lib/file-download';
import { fmtNum } from '@/lib/lab-overview';

type Result =
  | { ok: false; error: string; message?: string }
  | { ok: true; status: 'waiting'; signed: string[]; missing: string[] }
  | { ok: true; status: 'refused'; signed: string[]; message: string; contractError: string | null }
  | { ok: true; status: 'ready'; signed: string[]; xdr: string; fee: string; expiresAt: string };

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

// Collects the signatures the arbiters made on their own computers and prepares the transaction for the fee-paying wallet to sign. It holds no key and sends nothing.
export default function ArbiterSignCard({ contractId, onUnauthorized }: { contractId: string; onUnauthorized: () => void }) {
  const { lang, t } = useLabels(ASG);
  const { t: tw } = useLabels(WLT);
  const wallet = useWallet();
  const [walletMsg, setWalletMsg] = useState('');
  const [reqText, setReqText] = useState('');
  const [sigText, setSigText] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail as { request?: unknown } | undefined;
      if (!d?.request) return;
      setReqText(JSON.stringify(d.request, null, 2)); setSigText(''); setRes(null); setMsg('');
      document.getElementById('arbiter-sign-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    window.addEventListener(ARBITER_REQUEST_EVENT, on);
    return () => window.removeEventListener(ARBITER_REQUEST_EVENT, on);
  }, []);

  const needed = useMemo(() => {
    const v = parseJsonValues(reqText);
    const o = v && v.length === 1 && v[0] && typeof v[0] === 'object' ? (v[0] as { needed?: unknown }) : null;
    return o && Array.isArray(o.needed) ? (o.needed as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 9) : [];
  }, [reqText]);

  // The connected wallet signs ITS OWN authorisation entries of this request and the signature file is added to the box (the arbiter still approves in the wallet).
  const signMine = async () => {
    setWalletMsg('');
    const api = walletApi();
    const parsed = parseJsonValues(reqText);
    if (wallet.status !== 'connected' || !api) { setWalletMsg(tw('connectFirst')); return; }
    if (!parsed || parsed.length !== 1) { setWalletMsg(t('badJson')); return; }
    let req;
    try { req = readRequestLite(parsed[0]); } catch { setWalletMsg(t('badJson')); return; }
    const r = await signRequestWithWallet(api, req, wallet.address);
    if (!r.ok) { setWalletMsg(tw(`e_${r.reason}` as never)); return; }
    setSigText((s) => (s.trim() ? s.trim() + '\n' : '') + JSON.stringify(r.file, null, 2) + '\n'); setRes(null); setWalletMsg(tw('signedAdded'));
  };
  const copy = async (key: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(key); } catch { setCopied(''); } };
  const merge = async () => {
    setMsg(''); setRes(null);
    const r = parseJsonValues(reqText); const s = parseJsonValues(sigText);
    if (!r || r.length !== 1 || !s) { setMsg(t('badJson')); return; }
    setBusy(true);
    try {
      const d = await adminApi<{ result: Result }>('/api/admin/arbiter-request', { method: 'POST', body: JSON.stringify({ action: 'assemble', contractId, request: r[0], signatures: s }) });
      setRes(d.result);
    } catch (e) { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('err'))); } finally { setBusy(false); }
  };

  return (
    <div id="arbiter-sign-card">
      <Card title={t('title')}>
        <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
        <label className="block text-xs font-semibold">{t('req')}
          <textarea className={inputCls + ' mt-1 font-mono'} dir="ltr" rows={4} value={reqText} onChange={(e) => { setReqText(e.target.value); setRes(null); }} />
          <span className="mt-1 block font-normal text-muted-foreground">{t('reqHint')}</span>
        </label>
        {needed.length > 0 && (
          <div className="mt-2 space-y-2 text-xs">
            <div className="flex flex-wrap gap-2">
              <Btn small kind="ghost" onClick={() => downloadFile('request.json', reqText, 'application/json')}>{t('download')}</Btn>
              <Btn small kind="ghost" onClick={() => copy('req', reqText)}>{copied === 'req' ? t('copied') : t('copy')}</Btn>
            </div>
            {needed.includes(wallet.address) && <div><Btn small onClick={signMine}>{tw('sign')}</Btn></div>}
            {walletMsg && <p role="status">{walletMsg}</p>}
            <p className="font-bold">{t('signers')} ({fmtNum(needed.length, lang)})</p>
            <p className="text-muted-foreground">{t('signersHint')}</p>
            <ul className="space-y-2">
              {needed.map((a, i) => {
                const c = arbiterCommands(a, i + 1);
                return (
                  <li key={a} className="rounded-xl border border-border p-2">
                    <p className="font-mono" dir="ltr">{short(a)}</p>
                    <pre className="mt-1 overflow-auto rounded-lg bg-black/20 p-2" dir="ltr">{c.show + '\n' + c.sign}</pre>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <label className="mt-3 block text-xs font-semibold">{t('sigs')}
          <textarea className={inputCls + ' mt-1 font-mono'} dir="ltr" rows={4} value={sigText} onChange={(e) => { setSigText(e.target.value); setRes(null); }} />
          <span className="mt-1 block font-normal text-muted-foreground">{t('sigsHint')}</span>
        </label>
        <div className="mt-2"><Btn onClick={merge} disabled={busy || !reqText.trim() || !sigText.trim()}>{busy ? t('merging') : t('merge')}</Btn></div>
        {msg && <p className="mt-2 text-xs" role="status">{msg}</p>}
        {res && !res.ok && (
          <div className="mt-3 text-xs text-red-500" role="alert"><p className="font-bold">{t(`err_${res.error}` as never)}</p>{res.message && res.error !== 'expired' && res.error !== 'unreachable' && <p className="mt-1 break-words" dir="ltr">{res.message}</p>}</div>
        )}
        {res && res.ok && (
          <div className="mt-3 space-y-2 rounded-xl border border-border p-3 text-xs" role="status">
            {res.signed.length > 0 && <div><p className="font-semibold">{t('signedList')}</p><ul className="font-mono" dir="ltr">{res.signed.map((a) => <li key={a}>✓ {short(a)}</li>)}</ul></div>}
            {res.status === 'waiting' && <div><p className="font-semibold text-yellow-500">{t('waiting')}</p><p className="mt-1">{t('missingList')}</p><ul className="font-mono" dir="ltr">{res.missing.map((a) => <li key={a}>{short(a)}</li>)}</ul></div>}
            {res.status === 'refused' && <div className="text-red-500" role="alert"><p className="font-bold">{t('refused')}</p>{res.contractError && <p dir="ltr">{res.contractError}</p>}<pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all" dir="ltr">{res.message}</pre></div>}
            {res.status === 'ready' && (
              <div className="space-y-2">
                <p className="font-bold text-green-600">{t('ready')}</p>
                <p className="text-muted-foreground">{t('fee', { n: fmtNum(Number(res.fee), lang) })}</p>
                <p className="font-semibold">{t('xdr')}</p>
                <textarea readOnly aria-label={t('xdr')} className={inputCls + ' font-mono'} dir="ltr" rows={4} value={res.xdr} onFocus={(e) => e.currentTarget.select()} />
                <div className="flex flex-wrap gap-2">
                  <Btn small kind="ghost" onClick={() => copy('xdr', res.xdr)}>{copied === 'xdr' ? t('copied') : t('copy')}</Btn>
                  <Btn small kind="ghost" onClick={() => downloadFile(`tx-${contractId.slice(0, 4)}-arbiters.xdr`, res.xdr, 'text/plain')}>{t('downloadTx')}</Btn>
                </div>
                <WalletSignButton xdr={res.xdr} address={String(((parseJsonValues(reqText) ?? [])[0] as { source?: unknown } | undefined)?.source ?? '')} onSigned={(x) => window.dispatchEvent(new CustomEvent(SIGNED_TX_EVENT, { detail: { xdr: x } }))} />
                <p className="text-muted-foreground">{t('signHint')}</p>
                <pre className="overflow-auto rounded-lg bg-black/20 p-2" dir="ltr">{`stellar tx sign --sign-with-key <FEE_PAYER_IDENTITY> --network-passphrase "Pi Testnet" < tx-${contractId.slice(0, 4)}-arbiters.xdr`}</pre>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
