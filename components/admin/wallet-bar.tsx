'use client';

import { useSyncExternalStore } from 'react';
import { Btn, Card } from './admin-ui';
import { useLabels } from './admin-lang';
import { WLT } from '@/lib/admin-panels-i18n';
import { connectBrowserWallet, disconnectBrowserWallet, getWallet, serverWallet, subscribeWallet } from '@/lib/wallet-store';

export const useWallet = () => useSyncExternalStore(subscribeWallet, getWallet, serverWallet);

// Connects the browser wallet (Freighter) so the cards below can ask it to sign. The site never sees a key: the wallet shows its own approval for every signature.
export default function WalletBar() {
  const { t } = useLabels(WLT);
  const w = useWallet();
  return (
    <Card title={t('title')}>
      <p className="mb-2 text-xs text-muted-foreground">{t('intro')}</p>
      {w.status === 'connected' ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-green-600">{t('connected')}</span>
          <span className="break-all font-mono" dir="ltr">{w.address}</span>
          <Btn small kind="ghost" onClick={disconnectBrowserWallet}>{t('disconnect')}</Btn>
        </div>
      ) : (
        <div className="space-y-2 text-xs">
          <Btn onClick={() => void connectBrowserWallet()} disabled={w.status === 'connecting'}>{w.status === 'connecting' ? t('connecting') : t('connect')}</Btn>
          {w.status === 'failed' && <p className="text-red-500" role="alert">{t(`r_${w.reason}` as never)}</p>}
        </div>
      )}
      <p className="mt-2 text-xs text-muted-foreground">{t('network')}</p>
    </Card>
  );
}
