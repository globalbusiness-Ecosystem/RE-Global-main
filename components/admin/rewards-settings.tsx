'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Field, inputCls } from './admin-ui';
import { BENEFIT_MAX, TIER_IDS, parseRules, type Rules } from '@/lib/rewards';
import { useLabels } from './admin-lang';
import { REWARDS } from '@/lib/admin-panels-i18n';

type Key = keyof typeof REWARDS;

// Admin: how many points each action earns, where each level starts, and the benefits text of every level.
export default function RewardsSettings({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(REWARDS);
  const [f, setF] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    adminApi<{ rules: Rules }>('/api/admin/rewards')
      .then(({ rules: r }) => setF({
        stay: String(r.points.stay), purchase: String(r.points.purchase), review: String(r.points.review), referral: String(r.points.referral),
        silver: String(r.tiers.silver), gold: String(r.tiers.gold), platinum: String(r.tiers.platinum),
        b_bronze: r.benefits.bronze, b_silver: r.benefits.silver, b_gold: r.benefits.gold, b_platinum: r.benefits.platinum,
      }))
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setMsg('❌ ' + e.message)));
  }, [onUnauthorized]);

  const set = (k: string, v: string) => setF((cur) => (cur ? { ...cur, [k]: v } : cur));
  const rules = f ? parseRules({
    points: { stay: f.stay, purchase: f.purchase, review: f.review, referral: f.referral },
    tiers: { silver: f.silver, gold: f.gold, platinum: f.platinum },
    benefits: { bronze: f.b_bronze, silver: f.b_silver, gold: f.b_gold, platinum: f.b_platinum },
  }) : null;

  const save = async () => {
    if (!rules) return;
    setBusy(true); setMsg('');
    try {
      await adminApi('/api/admin/rewards', { method: 'PUT', body: JSON.stringify(rules) });
      setMsg(t('rw_saved'));
    } catch (e: any) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + e.message);
    } finally { setBusy(false); }
  };

  const num = (k: string, label: Key) => (
    <Field label={t(label)}><input className={inputCls} type="number" min="0" dir="ltr" value={f?.[k] ?? ''} onChange={(e) => set(k, e.target.value)} disabled={!f} /></Field>
  );

  return (
    <div className="space-y-3">
      <Card title={t('rw_title')}>
        <p className="mb-3 text-xs text-muted-foreground">{t('rw_intro')}</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {num('stay', 'rw_stay')}
          {num('purchase', 'rw_purchase')}
          {num('review', 'rw_review')}
          {num('referral', 'rw_referral')}
        </div>
      </Card>
      <Card title={t('rw_tiersTitle')}>
        <p className="mb-3 text-xs text-muted-foreground">{t('rw_tiersIntro')}</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {num('silver', 'rw_silver')}
          {num('gold', 'rw_gold')}
          {num('platinum', 'rw_platinum')}
        </div>
        <p className="mb-2 mt-4 text-xs text-muted-foreground">{t('rw_benefits', { max: BENEFIT_MAX })}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {TIER_IDS.map((id) => (
            <Field key={id} label={t(`tier_${id}` as Key)}>
              <textarea className={inputCls} rows={2} maxLength={BENEFIT_MAX} value={f?.['b_' + id] ?? ''} onChange={(e) => set('b_' + id, e.target.value)} disabled={!f} />
            </Field>
          ))}
        </div>
        {f && !rules && <p className="mt-2 text-xs text-red-400">{t('rw_check')}</p>}
        <div className="mt-3"><Btn onClick={save} disabled={busy || !rules || !f}>{busy ? '...' : t('save')}</Btn></div>
        {msg && <p className="mt-2 text-xs text-foreground">{msg}</p>}
      </Card>
    </div>
  );
}
