'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card } from './admin-ui';
import { useLabels } from './admin-lang';
import { SETS } from '@/lib/admin-panels-i18n';

export default function DisplaySettings({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(SETS);
  const [show, setShow] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    adminApi<{ showDemoListings: boolean }>('/api/admin/display-settings')
      .then((d) => setShow(d.showDemoListings))
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setMsg('❌ ' + e.message)));
  }, [onUnauthorized]);

  const toggle = async () => {
    if (show === null) return;
    const next = !show;
    if (!next && !confirm(t('dmAsk'))) return;
    setBusy(true); setMsg('');
    try {
      await adminApi('/api/admin/display-settings', { method: 'PUT', body: JSON.stringify({ showDemoListings: next }) });
      setShow(next);
      setMsg(t('saved'));
    } catch (e: any) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + e.message);
    } finally { setBusy(false); }
  };

  return (
    <Card title={t('dmTitle')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('dmIntro')}</p>
      <p className="mb-3 text-sm text-foreground">{t('status', { s: show === null ? '...' : show ? t('dmOn') : t('dmOff') })}</p>
      <Btn onClick={toggle} disabled={busy || show === null}>{busy ? '...' : show ? t('dmHide') : t('dmShow')}</Btn>
      {msg && <p className="mt-2 text-xs text-foreground">{msg}</p>}
    </Card>
  );
}
