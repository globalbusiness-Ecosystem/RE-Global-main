'use client';

import { useEffect, useState } from 'react';
import { PARTNER_ROLES, RATE_MAX, type PartnerRole } from '@/lib/partners';
import { adminApi, UnauthorizedError, Btn, Card } from './admin-ui';
import { useLabels } from './admin-lang';
import { PARTNERS } from '@/lib/admin-panels-i18n';

type Rules = { enabled: boolean; rates: Record<PartnerRole, number> };

// The commission percentage for each kind of partner, and a switch that pauses the whole program.
export default function PartnerProgramSettings({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(PARTNERS);
  const [saved, setSaved] = useState<Rules | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [rates, setRates] = useState<Record<PartnerRole, string>>({ broker: '0', developer: '0', investor: '0', sales: '0' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); };
  const apply = (r: Rules) => {
    setSaved(r); setEnabled(r.enabled);
    setRates(Object.fromEntries(PARTNER_ROLES.map((k) => [k, String(r.rates[k])])) as Record<PartnerRole, string>);
  };
  useEffect(() => { adminApi<{ rules: Rules }>('/api/admin/partner-program').then((d) => apply(d.rules)).catch(fail); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const bad = PARTNER_ROLES.some((k) => { const n = Number(rates[k]); return rates[k].trim() === '' || !Number.isFinite(n) || n < 0 || n > RATE_MAX; });
  const changed = !!saved && (saved.enabled !== enabled || PARTNER_ROLES.some((k) => Number(rates[k]) !== saved.rates[k]));

  const save = async () => {
    setBusy(true); setMsg('');
    try {
      const body = { enabled, rates: Object.fromEntries(PARTNER_ROLES.map((k) => [k, Number(rates[k])])) };
      const d = await adminApi<{ rules: Rules }>('/api/admin/partner-program', { method: 'PUT', body: JSON.stringify(body) });
      apply(d.rules);
      setMsg(t('rulesSaved'));
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const inp = 'w-24 rounded-lg border border-border bg-card px-2 py-1.5 text-sm text-foreground';
  return (
    <Card title={t('rulesTitle')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('rulesIntro', { max: RATE_MAX })}</p>
      <label className="mb-4 flex items-center gap-2 text-sm text-foreground">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} aria-label={t('enabledAria')} />
        {t('enabledLabel')}
      </label>
      <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {PARTNER_ROLES.map((k) => (
          <label key={k} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-input p-3 text-sm text-foreground">
            {t(`role_${k}`)}
            <span className="flex items-center gap-1"><input className={inp} dir="ltr" type="number" inputMode="decimal" min={0} max={RATE_MAX} step={0.25} aria-label={t('rateAria', { role: t(`role_${k}`) })} value={rates[k]} onChange={(e) => setRates({ ...rates, [k]: e.target.value })} />%</span>
          </label>
        ))}
      </div>
      {bad && <p className="mb-2 text-xs text-red-400">{t('badRate', { max: RATE_MAX })}</p>}
      <div className="flex items-center gap-3">
        <Btn onClick={save} disabled={busy || bad || !changed}>{busy ? t('saving') : t('save')}</Btn>
        {msg && <span className="text-xs text-foreground/80" role="status">{msg}</span>}
      </div>
    </Card>
  );
}
