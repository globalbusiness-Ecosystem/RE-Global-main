'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Card, Stat, Badge } from './admin-ui';
import { useLabels } from './admin-lang';
import { REVIEWS } from '@/lib/admin-panels-i18n';
import { LOW_RATING, reviewOverview, type ReviewRow } from '@/lib/review-stats';

// Admin: a quick read on guest satisfaction, above the review list. Hidden until there is at least one review.
export default function ReviewStats({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(REVIEWS);
  const [rows, setRows] = useState<ReviewRow[] | null>(null);

  useEffect(() => {
    adminApi<{ reviews: ReviewRow[] }>('/api/admin/reviews')
      .then((d) => setRows(d.reviews || []))
      .catch((e) => { if (e instanceof UnauthorizedError) onUnauthorized(); });
  }, [onUnauthorized]);

  if (!rows) return null;
  const o = reviewOverview(rows);
  if (o.count === 0) return null;
  return (
    <Card title={t('statsTitle')}>
      <div className="mb-3 grid grid-cols-3 gap-2">
        <Stat label={t('avg')} value={`${o.avg.toFixed(1)} ★`} />
        <Stat label={t('shown')} value={o.count} />
        <Stat label={t('unanswered')} value={o.unanswered} />
      </div>
      <p className="mb-2 text-xs text-muted-foreground">{t('statsHint')}</p>
      <div className="space-y-1">
        {o.properties.map((p) => (
          <div key={p.title} className="flex items-center justify-between gap-2 rounded-lg bg-card px-3 py-2 text-xs">
            <span className="min-w-0 truncate text-foreground">{p.title}</span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="text-muted-foreground">{t('reviewsN', { n: p.count })}</span>
              <Badge tone={p.avg < LOW_RATING ? 'red' : 'green'}>{p.avg.toFixed(1)} ★</Badge>
            </span>
          </div>
        ))}
      </div>
    </Card>
  );
}
