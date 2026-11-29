'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Badge } from './admin-ui';
import { useLabels } from './admin-lang';
import { SETS } from '@/lib/admin-panels-i18n';

type Item = { id: string; title: string; location: string };

// The home "virtual tours" entry: switch it off for visitors, and see which listings are tours (the ones with a 360 link).
export default function ToursSettings({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(SETS);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [demo, setDemo] = useState(true);
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    adminApi<{ enabled: boolean; demo: boolean; items: Item[] }>('/api/admin/tours')
      .then((d) => { setEnabled(d.enabled); setDemo(d.demo); setItems(d.items); })
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setMsg('❌ ' + e.message)));
  }, [onUnauthorized]);

  const toggle = async () => {
    if (enabled === null) return;
    const next = !enabled;
    setBusy(true); setMsg('');
    try {
      await adminApi('/api/admin/tours', { method: 'PUT', body: JSON.stringify({ enabled: next }) });
      setEnabled(next);
      setMsg(t('saved'));
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <Card title={t('trTitle')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('trIntro')}</p>
      <p className="mb-3 text-sm text-foreground">{t('status', { s: enabled === null ? '...' : enabled ? t('trOn') : t('trOff') })}</p>
      <Btn onClick={toggle} disabled={busy || enabled === null}>{busy ? '...' : enabled ? t('trHide') : t('trShow')}</Btn>
      {msg && <p className="mt-2 text-xs text-foreground">{msg}</p>}
      <p className="mb-2 mt-4 text-sm font-semibold text-foreground">{t('trList', { n: items.length })}{demo ? t('trDemo') : ''}</p>
      {items.length === 0 ? <p className="text-xs text-muted-foreground">{t('trNone')}</p> : (
        <ul className="space-y-1">
          {items.map((i) => <li key={i.id} className="flex flex-wrap items-center gap-2 text-sm text-foreground"><Badge tone="blue">🥽 360</Badge><span dir="auto">{i.title}</span><span className="text-xs text-muted-foreground" dir="auto">{i.location}</span></li>)}
        </ul>
      )}
    </Card>
  );
}
