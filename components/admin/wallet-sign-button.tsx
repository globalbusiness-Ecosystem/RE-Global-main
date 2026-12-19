'use client';

import { useState } from 'react';
import { Btn } from './admin-ui';
import { useLabels } from './admin-lang';
import { useWallet } from './wallet-bar';
import { WLT } from '@/lib/admin-panels-i18n';
import { signEnvelope } from '@/lib/wallet-adapter';
import { walletApi } from '@/lib/wallet-store';

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

// Asks the connected browser wallet to sign a whole transaction as `address` (the paying account). The wallet shows its own approval.
// The site only receives the signed transaction. It holds no key.
export default function WalletSignButton({ xdr, address, onSigned }: { xdr: string; address: string; onSigned: (signed: string) => void }) {
  const { t } = useLabels(WLT);
  const w = useWallet();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const click = async () => {
    setMsg('');
    const api = walletApi();
    if (w.status !== 'connected' || !api) { setMsg(t('connectFirst')); return; }
    if (address && w.address !== address) { setMsg(t('notThisWallet', { a: short(address) })); return; }
    setBusy(true);
    const r = await signEnvelope(api, xdr, w.address);
    setBusy(false);
    if (r.ok) { onSigned(r.xdr); setMsg(t('signedToSend')); } else setMsg(t(`e_${r.reason}` as never));
  };
  return (
    <div className="space-y-1">
      <Btn small onClick={click} disabled={busy}>{busy ? t('signing') : t('sign')}</Btn>
      {msg && <p className="text-xs" role="status">{msg}</p>}
    </div>
  );
}
