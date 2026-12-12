'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Field, inputCls, GOLD } from './admin-ui';
import { useLabels } from './admin-lang';
import { CONTENT } from '@/lib/admin-panels-i18n';
import { formatNumber } from '@/lib/format';

export default function PricingSettings({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(CONTENT);
  const [rate, setRate] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    adminApi<{ piUsdRate: number | null }>('/api/admin/pricing')
      .then((d) => { setRate(d.piUsdRate ? String(d.piUsdRate) : ''); setLoaded(true); })
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setMsg('❌ ' + e.message)));
  }, [onUnauthorized]);

  const n = Number(rate);
  const valid = Number.isFinite(n) && n >= 0.0001;

  const save = async () => {
    setBusy(true); setMsg('');
    try {
      await adminApi('/api/admin/pricing', { method: 'PUT', body: JSON.stringify({ piUsdRate: n }) });
      setMsg(t('pr_saved'));
    } catch (e: any) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t('pr_title')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('pr_intro')}</p>
      <Field label={t('pr_field')}>
        <input className={inputCls} type="number" step="any" min="0" dir="ltr" placeholder={t('pr_ph')} value={rate} onChange={(e) => setRate(e.target.value)} disabled={!loaded} />
      </Field>
      {valid && <p className="mt-2 text-xs" style={{ color: GOLD }}>{t('pr_meaning', { n: formatNumber(Math.ceil((1000 / n) * 100) / 100, lang) })}</p>}
      <p className="mt-2 text-[11px] text-red-300">{t('pr_warn')}</p>
      <div className="mt-3"><Btn onClick={save} disabled={busy || !valid || !loaded}>{busy ? '...' : t('save')}</Btn></div>
      {msg && <p className="mt-2 text-xs text-foreground">{msg}</p>}
    </Card>
  );
}
