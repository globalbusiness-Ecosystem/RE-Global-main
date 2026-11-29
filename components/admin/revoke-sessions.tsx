'use client';

import { useState } from 'react';
import { adminApi, Btn } from './admin-ui';
import { useLabels } from './admin-lang';
import { SEC } from '@/lib/admin-panels-i18n';

// "Log out everywhere": cuts every admin session (this one too). Ask first, then go back to the login screen.
export default function RevokeSessions({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(SEC);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async () => {
    if (!window.confirm(t('rvAsk'))) return;
    setBusy(true); setError('');
    try {
      await adminApi('/api/admin/revoke-sessions', { method: 'POST' });
      onUnauthorized();
    } catch (e: any) { setError(e.message || t('rvError')); setBusy(false); }
  };

  return (
    <div className="text-center">
      <Btn kind="ghost" onClick={run} disabled={busy}>{t('rvGo')}</Btn>
      {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
    </div>
  );
}
