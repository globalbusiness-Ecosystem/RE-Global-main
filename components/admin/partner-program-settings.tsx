'use client';

import { useEffect, useState } from 'react';
import { PARTNER_ROLES, RATE_MAX, type PartnerRole } from '@/lib/partners';
import { DEFAULT_TIERS, parseTierRules, TIER_AT_MAX, type TierRules } from '@/lib/partner-tiers';
import { adminApi, UnauthorizedError, Btn, Card } from './admin-ui';
import { useLabels } from './admin-lang';
import { PARTNERS } from '@/lib/admin-panels-i18n';

type Rules = { enabled: boolean; rates: Record<PartnerRole, number> };
type Loaded = { rules: Rules; tiers: TierRules };
const TIER_KEYS = ['silverAt', 'goldAt', 'silverBonus', 'goldBonus'] as const;

// The commission percentage for each kind of partner, the performance levels that add a bonus, and a switch that pauses the program.
export default function PartnerProgramSettings({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(PARTNERS);
  const [saved, setSaved] = useState<Loaded | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [rates, setRates] = useState<Record<PartnerRole, string>>({ broker: '0', developer: '0', investor: '0', sales: '0' });
  const [tiers, setTiers] = useState<Record<(typeof TIER_KEYS)[number], string>>({ silverAt: '', goldAt: '', silverBonus: '', goldBonus: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); };
  const apply = (d: Loaded) => {
    setSaved(d); setEnabled(d.rules.enabled);
    setRates(Object.fromEntries(PARTNER_ROLES.map((k) => [k, String(d.rules.rates[k])])) as Record<PartnerRole, string>);
    setTiers({ silverAt: String(d.tiers.silverAt), goldAt: String(d.tiers.goldAt), silverBonus: String(d.tiers.silverBonus), goldBonus: String(d.tiers.goldBonus) });
  };
  useEffect(() => { adminApi<Loaded>('/api/admin/partner-program').then((d) => apply({ rules: d.rules, tiers: d.tiers ?? DEFAULT_TIERS })).catch(fail); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const bad = PARTNER_ROLES.some((k) => { const n = Number(rates[k]); return rates[k].trim() === '' || !Number.isFinite(n) || n < 0 || n > RATE_MAX; });
  const parsedTiers = parseTierRules(tiers);
  const changed = !!saved && (saved.rules.enabled !== enabled || PARTNER_ROLES.some((k) => Number(rates[k]) !== saved.rules.rates[k])
    || TIER_KEYS.some((k) => Number(tiers[k]) !== saved.tiers[k]));

  const save = async () => {
    if (!parsedTiers) return;
    setBusy(true); setMsg('');
    try {
      const body = { enabled, rates: Object.fromEntries(PARTNER_ROLES.map((k) => [k, Number(rates[k])])), tiers: parsedTiers };
      const d = await adminApi<Loaded>('/api/admin/partner-program', { method: 'PUT', body: JSON.stringify(body) });
      apply(d);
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
      <h4 className="mb-1 text-sm font-semibold text-foreground">{t('tiersTitle')}</h4>
      <p className="mb-3 text-xs text-muted-foreground">{t('tiersIntro', { max: RATE_MAX })}</p>
      <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {TIER_KEYS.map((k) => (
          <label key={k} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-input p-3 text-sm text-foreground">
            {t(`tier_${k}`)}
            <span className="flex items-center gap-1"><input className={inp} dir="ltr" type="number" inputMode="decimal" min={k.endsWith('At') ? 1 : 0} max={k.endsWith('At') ? TIER_AT_MAX : RATE_MAX} step={k.endsWith('At') ? 1 : 0.25} aria-label={t(`tier_${k}`)} value={tiers[k]} onChange={(e) => setTiers({ ...tiers, [k]: e.target.value })} />{k.endsWith('At') ? '' : '%'}</span>
          </label>
        ))}
      </div>
      {!parsedTiers && <p className="mb-2 text-xs text-red-400">{t('badTiers', { max: RATE_MAX })}</p>}
      <div className="flex items-center gap-3">
        <Btn onClick={save} disabled={busy || bad || !parsedTiers || !changed}>{busy ? t('saving') : t('save')}</Btn>
        {msg && <span className="text-xs text-foreground/80" role="status">{msg}</span>}
      </div>
    </Card>
  );
}
