'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Stat, Empty, Badge } from './admin-ui';
import { downloadCsv } from '@/lib/csv-download';
import type { Overview } from '@/lib/rewards-overview';
import { useLabels } from './admin-lang';
import { REWARDS } from '@/lib/admin-panels-i18n';

type Key = keyof typeof REWARDS;
const TIER_TONE: Record<string, 'gold' | 'green' | 'blue' | 'gray'> = { bronze: 'gray', silver: 'blue', gold: 'gold', platinum: 'green' };

// Admin: how the rewards program is doing, and the members with the most points.
export default function RewardsLeaderboard({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(REWARDS);
  const tier = (x: string) => (`tier_${x}` in REWARDS ? t(`tier_${x}` as Key) : x);
  const [d, setD] = useState<(Overview & { truncated: boolean }) | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    adminApi<Overview & { truncated: boolean }>('/api/admin/rewards/overview')
      .then(setD)
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);

  if (error) return <Empty>❌ {error}</Empty>;
  if (!d) return <Empty>{t('loading')}</Empty>;

  const exportCsv = () =>
    downloadCsv('rewards', ['username', 'points', 'tier', 'stays', 'purchases', 'reviews', 'referrals'], d.top.map((m) => [m.username, m.points, m.tier, m.stays, m.purchases, m.reviews, m.referrals]));

  return (
    <Card title={t('lb_title')} right={<Btn small kind="ghost" onClick={exportCsv} disabled={!d.top.length}>⬇️ CSV</Btn>}>
      <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={t('lb_members')} value={d.totals.members} />
        <Stat label={t('lb_points')} value={d.totals.points} />
        <Stat label={t('lb_redeemed')} value={d.totals.redeemed} />
        <Stat label={t('lb_referrals')} value={d.totals.qualifiedReferrals} />
      </div>
      <p className="mb-3 text-xs text-muted-foreground">
        {Object.entries(d.totals.byTier).map(([k, n]) => `${tier(k)}: ${n}`).join(' · ')}
      </p>
      {d.truncated && <p className="mb-2 text-xs text-yellow-400">{t('lb_trunc')}</p>}
      {d.top.length === 0 && <Empty>{t('lb_none')}</Empty>}
      <div className="space-y-2">
        {d.top.map((m, i) => (
          <div key={m.username} className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card p-3">
            <div className="min-w-0">
              <p className="truncate font-bold text-foreground">{i + 1}. @{m.username}</p>
              <p className="text-xs text-muted-foreground">{t('lb_line', { s: m.stays, p: m.purchases, r: m.reviews, f: m.referrals })}</p>
            </div>
            <div className="shrink-0 text-end">
              <p className="font-bold text-foreground">{m.points}</p>
              <Badge tone={TIER_TONE[m.tier]}>{tier(m.tier)}</Badge>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
