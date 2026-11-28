'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Card, Btn, Badge } from './admin-ui';
import { useLabels } from './admin-lang';
import { NOTIFY } from '@/lib/admin-panels-i18n';
import type { ReadinessItem } from '@/lib/notify-readiness';

type Key = keyof typeof NOTIFY;
const isKey = (k: string): k is Key => k in NOTIFY;
// Admin: are guest e-mail reminders ready, and a button that sends a test mail to the admin address.
export default function NotifyPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(NOTIFY);
  const [data, setData] = useState<{ items: ReadinessItem[]; ready: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    adminApi<{ items: ReadinessItem[]; ready: boolean }>('/api/admin/notify-test')
      .then(setData)
      .catch((e) => { if (e instanceof UnauthorizedError) onUnauthorized(); });
  }, [onUnauthorized]);

  const test = async () => {
    setBusy(true); setMsg('');
    try {
      await adminApi('/api/admin/notify-test', { method: 'POST' });
      setMsg(t('sent'));
    } catch (e) {
      if (e instanceof UnauthorizedError) return onUnauthorized();
      const code = e instanceof Error ? e.message : '';
      const key = `err_${code.replace(/-/g, '_')}`;
      setMsg('❌ ' + (isKey(key) ? t(key) : t('err_other')));
    } finally { setBusy(false); }
  };

  if (!data) return null;
  return (
    <Card title={t('title')}>
      <p className="mb-3 text-xs text-muted-foreground">
        {data.ready ? t('ready') : t('notReady')}
      </p>
      <div className="space-y-2">
        {data.items.map((i) => (
          <div key={i.id} className="rounded-lg bg-card px-3 py-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-foreground">{isKey(`item_${i.id}`) ? t(`item_${i.id}` as Key) : i.label}</span>
              <Badge tone={i.ok ? 'green' : 'gold'}>{i.ok ? t('okBadge') : t('missingBadge')}</Badge>
            </div>
            {!i.ok && <p className="mt-1 text-muted-foreground">{isKey(`fix_${i.id}`) ? t(`fix_${i.id}` as Key) : i.fix}</p>}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Btn onClick={test} disabled={busy}>{busy ? '...' : t('testBtn')}</Btn>
        {msg && <span role="status" className="text-xs text-foreground/80">{msg}</span>}
      </div>
    </Card>
  );
}
