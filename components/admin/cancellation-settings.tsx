'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Field, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { POLICY } from '@/lib/admin-panels-i18n';
import { parsePolicy, policyText } from '@/lib/cancellation';

// Admin: the cancellation policy of hotel and rental bookings (how much the guest gets back, by how early they cancel).
export default function CancellationSettings({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(POLICY);
  const [free, setFree] = useState('');
  const [partDays, setPartDays] = useState('');
  const [partPct, setPartPct] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    adminApi<{ policy: { freeDays: number; partialDays: number; partialPct: number } }>('/api/admin/cancellation')
      .then((d) => { setFree(String(d.policy.freeDays)); setPartDays(String(d.policy.partialDays)); setPartPct(String(d.policy.partialPct)); setLoaded(true); })
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setMsg('❌ ' + e.message)));
  }, [onUnauthorized]);

  const p = parsePolicy({ freeDays: free, partialDays: partDays, partialPct: partPct });

  const save = async () => {
    if (!p) return;
    setBusy(true); setMsg('');
    try {
      await adminApi('/api/admin/cancellation', { method: 'PUT', body: JSON.stringify(p) });
      setMsg(t('saved'));
    } catch (e: any) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + e.message);
    } finally { setBusy(false); }
  };

  return (
    <Card title={t('title')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label={t('freeDays')}><input className={inputCls} type="number" min="1" max="90" dir="ltr" value={free} onChange={(e) => setFree(e.target.value)} disabled={!loaded} /></Field>
        <Field label={t('partDays')}><input className={inputCls} type="number" min="0" dir="ltr" value={partDays} onChange={(e) => setPartDays(e.target.value)} disabled={!loaded} /></Field>
        <Field label={t('partPct')}><input className={inputCls} type="number" min="0" max="99" dir="ltr" value={partPct} onChange={(e) => setPartPct(e.target.value)} disabled={!loaded} /></Field>
      </div>
      {p && <p className="mt-2 rounded-lg bg-card p-2 text-xs text-foreground/80">{t('guestSees', { text: policyText(lang, p) })}</p>}
      <div className="mt-3"><Btn onClick={save} disabled={busy || !p || !loaded}>{busy ? '...' : t('save')}</Btn></div>
      {msg && <p className="mt-2 text-xs text-foreground">{msg}</p>}
    </Card>
  );
}
