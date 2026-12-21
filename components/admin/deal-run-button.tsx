'use client';

import { useState } from 'react';
import { adminApi, UnauthorizedError, Btn } from './admin-ui';
import { useLabels } from './admin-lang';
import { useWallet } from './wallet-bar';
import { JRN, WLT } from '@/lib/admin-panels-i18n';
import { SIGNED_TX_EVENT } from '@/lib/tx-prefill';
import { signEnvelope } from '@/lib/wallet-adapter';
import { walletApi } from '@/lib/wallet-store';

// Prepares one deal step for the connected wallet (it is the signer and the fee payer), has the wallet sign it, and hands the result to the send card.
// Nothing is sent to the chain here: the send card checks it and sends only after two confirmations. The site holds no key.
export default function DealRunButton({ contractId, step, input, onUnauthorized }: { contractId: string; step: string; input: Record<string, string>; onUnauthorized: () => void }) {
  const { t } = useLabels(JRN);
  const { t: tw } = useLabels(WLT);
  const wallet = useWallet();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const run = async () => {
    setMsg('');
    const api = walletApi();
    if (wallet.status !== 'connected' || !api) { setMsg(tw('connectFirst')); return; }
    setBusy(true);
    try {
      const d = await adminApi<{ result: { ok: boolean; error?: string; simulation?: string; xdr?: string; needsAuth?: string[]; contractError?: string | null; message?: string } }>('/api/admin/tx-build', { method: 'POST', body: JSON.stringify({ contractId, step, source: wallet.address, input }) });
      const r = d.result;
      if (!r.ok) { setMsg(r.error === 'recipient_no_trustline' ? t('runNoTrustline') : t('runFailed')); return; }
      if (r.simulation !== 'ok') { setMsg(r.contractError ? `${t('runRefused')} (${r.contractError})` : t('runRefused')); return; }
      if (!r.xdr) { setMsg(t('runFailed')); return; }
      if ((r.needsAuth ?? []).length > 0) { setMsg(t('runNeedsAuth')); return; }
      const s = await signEnvelope(api, r.xdr, wallet.address);
      if (!s.ok) { setMsg(tw(`e_${s.reason}` as never)); return; }
      window.dispatchEvent(new CustomEvent(SIGNED_TX_EVENT, { detail: { xdr: s.xdr } }));
      setMsg(t('runSigned'));
    } catch (e) { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg(t('runFailed')); } finally { setBusy(false); }
  };
  return (
    <>
      <Btn small onClick={() => void run()} disabled={busy}>{busy ? t('running') : t('run')}</Btn>
      {msg && <p className="w-full text-muted-foreground" role="status">{msg}</p>}
    </>
  );
}
