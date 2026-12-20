'use client';

import { useState } from 'react';
import { adminApi, UnauthorizedError, Btn } from './admin-ui';
import { useLabels } from './admin-lang';
import { useWallet } from './wallet-bar';
import { TTX, WLT } from '@/lib/admin-panels-i18n';
import { signEnvelope } from '@/lib/wallet-adapter';
import { walletApi } from '@/lib/wallet-store';

type Hold = { code: string; issuer: string; amount: string };
type Build = { built: boolean; reason?: string; xdr?: string; fee?: number; native?: number; enough?: boolean; balances?: Hold[] };
type Send = { sent: boolean; reason?: string; error?: string; hash?: string };
type Stat = { read: string; status: string; error: string };

const API = '/api/admin/ttl-extend';
const units = (n: number) => `${n.toFixed(4)}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Extends one contract's storage lifetime with the connected wallet: the request is prepared here, signed in the person's own wallet and sent after two confirmations.
// It holds no key. `onDone` runs when the network confirmed, so the screen above can read the new lifetime.
export default function TtlExtendButton({ contractId, onUnauthorized, onDone }: { contractId: string; onUnauthorized: () => void; onDone: () => void }) {
  const { t } = useLabels(TTX);
  const { t: tw } = useLabels(WLT);
  const wallet = useWallet();
  const [days, setDays] = useState('30');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [xdr, setXdr] = useState('');
  const [signed, setSigned] = useState('');
  const [cost, setCost] = useState('');
  const [holds, setHolds] = useState<Hold[]>([]);
  const [enough, setEnough] = useState(true);
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState(false);

  const reset = () => { setXdr(''); setSigned(''); setAsking(false); setDone(false); setMsg(''); setCost(''); setHolds([]); setEnough(true); };
  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg(t('r_error')); };
  const connected = wallet.status === 'connected';

  const prepare = async () => {
    if (!connected) { setMsg(tw('connectFirst')); return; }
    reset(); setBusy(true);
    try {
      const d = await adminApi<{ result: Build }>(API, { method: 'POST', body: JSON.stringify({ action: 'build', contractId, days: Number(days), payer: wallet.address }) });
      const r = d.result;
      if (r.built && r.xdr) { setXdr(r.xdr); setCost(t('cost', { fee: units(r.fee ?? 0), native: units(r.native ?? 0) })); setHolds(r.balances ?? []); setEnough(r.enough !== false); }
      else setMsg(t(`r_${r.reason ?? 'error'}` as never));
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const sign = async () => {
    const api = walletApi();
    if (!connected || !api) { setMsg(tw('connectFirst')); return; }
    setBusy(true);
    const r = await signEnvelope(api, xdr, wallet.address);
    setBusy(false);
    if (r.ok) { setSigned(r.xdr); setMsg(t('signedOk')); } else setMsg(tw(`e_${r.reason}` as never));
  };
  const follow = async (hash: string) => {
    for (let i = 0; i < 40; i++) {
      await wait(3000);
      try {
        const d = await adminApi<{ result: Stat }>(API, { method: 'POST', body: JSON.stringify({ action: 'status', hash }) });
        if (d.result.status === 'SUCCESS') { setDone(true); setMsg(t('confirmed')); onDone(); return; }
        if (d.result.status === 'FAILED' || d.result.status === 'ERROR') { setMsg(`${t('failedChain')} ${d.result.error}`); return; }
      } catch (e) { if (e instanceof UnauthorizedError) { onUnauthorized(); return; } }
    }
    setMsg(t('unseen'));
  };
  const send = async () => {
    setBusy(true); setAsking(false);
    try {
      const d = await adminApi<{ result: Send }>(API, { method: 'POST', body: JSON.stringify({ action: 'send', xdr: signed }) });
      if (d.result.sent && d.result.hash) { setSigned(''); setXdr(''); setMsg(t('waiting')); await follow(d.result.hash); }
      else if (d.result.reason === 'rejected') setMsg(`${t('x_rejected')} ${d.result.error ?? ''}`);
      else setMsg(t(`x_${d.result.reason ?? 'unreachable'}` as never));
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  return (
    <div className="mt-2 rounded-xl border border-border p-3 text-xs">
      <p className="mb-2 font-bold">{t('title')}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block font-semibold">{t('days')}
          <input className="mt-1 block w-24 rounded-lg border border-border bg-input px-2 py-1 font-mono" dir="ltr" inputMode="numeric" value={days} onChange={(e) => { setDays(e.target.value.replace(/[^0-9]/g, '').slice(0, 3)); reset(); }} />
        </label>
        <Btn small onClick={prepare} disabled={busy || !days}>{busy && !xdr ? t('preparing') : t('prepare')}</Btn>
        {xdr && !signed && <Btn small onClick={sign} disabled={busy || !enough}>{busy ? t('signing') : t('sign')}</Btn>}
      </div>
      {cost && <p className="mt-2">{cost}</p>}
      {holds.length > 0 && (
        <p className="mt-1 text-muted-foreground" dir="ltr">{t('holds')} {holds.map((h) => `${h.code === 'native' ? 'Pi' : h.code} ${h.amount}`).join(' · ')}</p>
      )}
      {!enough && xdr && <p className="mt-1 font-semibold text-red-500" role="alert">{t('notEnough')}</p>}
      {msg && <p className={'mt-2 ' + (done ? 'font-bold text-green-600' : '')} role="status">{msg}</p>}
      {signed && (
        <div className="mt-2 space-y-2">
          <p>{t('summary', { d: days })}</p>
          {asking ? (
            <div className="rounded-lg border border-red-500/40 p-2" role="alertdialog" aria-label={t('sendWarn')}>
              <p className="font-semibold text-red-500">{t('sendWarn')}</p>
              <div className="mt-2 flex gap-2"><Btn small kind="danger" onClick={send} disabled={busy}>{busy ? t('sending') : t('sendYes')}</Btn><Btn small kind="ghost" onClick={() => setAsking(false)} disabled={busy}>{t('sendNo')}</Btn></div>
            </div>
          ) : <Btn small onClick={() => setAsking(true)} disabled={busy}>{t('send')}</Btn>}
        </div>
      )}
    </div>
  );
}
