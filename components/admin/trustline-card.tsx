'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { useWallet } from './wallet-bar';
import { TRL, WLT } from '@/lib/admin-panels-i18n';
import { signEnvelope } from '@/lib/wallet-adapter';
import { walletApi } from '@/lib/wallet-store';

type Build = { built: boolean; reason?: string; xdr?: string };
type Send = { sent: boolean; reason?: string; error?: string };

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

// Lets a wallet hold a token: the request is prepared here, signed in the person's own wallet and sent after two confirmations. It holds no key.
export default function TrustlineCard({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(TRL);
  const { t: tw } = useLabels(WLT);
  const wallet = useWallet();
  const [account, setAccount] = useState('');
  const [code, setCode] = useState('TREH');
  const [issuer, setIssuer] = useState('GA5XD4MINYVVLGCNASLDIP2C23BD6UD4J5AOYX2C6JDAMTKYDYICOOQJ');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [xdr, setXdr] = useState('');
  const [signed, setSigned] = useState('');
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => { if (wallet.status === 'connected') setAccount((a) => a || wallet.address); }, [wallet.status, wallet.address]);

  const reset = () => { setXdr(''); setSigned(''); setAsking(false); setDone(false); setMsg(''); };
  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg(t('r_error')); };

  const prepare = async () => {
    reset(); setBusy(true);
    try {
      const d = await adminApi<{ result: Build }>('/api/admin/trustline', { method: 'POST', body: JSON.stringify({ action: 'build', account: account.trim(), code: code.trim(), issuer: issuer.trim() }) });
      if (d.result.built && d.result.xdr) { setXdr(d.result.xdr); setMsg(t('ready')); } else setMsg(t(`r_${d.result.reason ?? 'error'}` as never));
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const sign = async () => {
    const api = walletApi();
    if (wallet.status !== 'connected' || !api) { setMsg(tw('connectFirst')); return; }
    if (wallet.address !== account.trim()) { setMsg(t('notThisWallet')); return; }
    setBusy(true);
    const r = await signEnvelope(api, xdr, wallet.address);
    setBusy(false);
    if (r.ok) { setSigned(r.xdr); setMsg(t('signedOk')); } else setMsg(tw(`e_${r.reason}` as never));
  };
  const send = async () => {
    setBusy(true); setAsking(false);
    try {
      const d = await adminApi<{ result: Send }>('/api/admin/trustline', { method: 'POST', body: JSON.stringify({ action: 'send', xdr: signed }) });
      if (d.result.sent) { setDone(true); setSigned(''); setXdr(''); setMsg(t('sent')); }
      else if (d.result.reason === 'rejected') setMsg(`${t('x_rejected')} ${d.result.error ?? ''}`);
      else setMsg(t(`x_${d.result.reason ?? 'unreachable'}` as never));
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  return (
    <Card title={t('title')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      <div className="grid gap-2 text-xs sm:grid-cols-2">
        <label className="block font-semibold sm:col-span-2">{t('account')}
          <input className={inputCls + ' mt-1 font-mono'} dir="ltr" value={account} onChange={(e) => { setAccount(e.target.value); reset(); }} />
        </label>
        <label className="block font-semibold">{t('code')}
          <input className={inputCls + ' mt-1 font-mono'} dir="ltr" value={code} onChange={(e) => { setCode(e.target.value); reset(); }} />
        </label>
        <label className="block font-semibold">{t('issuer')}
          <input className={inputCls + ' mt-1 font-mono'} dir="ltr" value={issuer} onChange={(e) => { setIssuer(e.target.value); reset(); }} />
        </label>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <Btn onClick={prepare} disabled={busy || !account.trim() || !code.trim() || !issuer.trim()}>{busy && !xdr ? t('preparing') : t('prepare')}</Btn>
        {xdr && !signed && <Btn onClick={sign} disabled={busy}>{busy ? t('signing') : t('sign')}</Btn>}
      </div>
      {msg && <p className={'mt-2 text-xs ' + (done ? 'font-bold text-green-600' : '')} role="status">{msg}</p>}
      {signed && (
        <div className="mt-2 space-y-2 rounded-xl border border-border p-3 text-xs">
          <p>{t('summary', { a: short(account.trim()), c: code.trim() })}</p>
          {asking ? (
            <div className="rounded-lg border border-red-500/40 p-2" role="alertdialog" aria-label={t('sendWarn')}>
              <p className="font-semibold text-red-500">{t('sendWarn')}</p>
              <div className="mt-2 flex gap-2"><Btn small kind="danger" onClick={send} disabled={busy}>{busy ? t('sending') : t('sendYes')}</Btn><Btn small kind="ghost" onClick={() => setAsking(false)} disabled={busy}>{t('sendNo')}</Btn></div>
            </div>
          ) : <Btn onClick={() => setAsking(true)} disabled={busy}>{t('send')}</Btn>}
        </div>
      )}
    </Card>
  );
}
