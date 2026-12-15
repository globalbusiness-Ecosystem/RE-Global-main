'use client';

import { useMemo } from 'react';
import type { Scenario, Status } from '@/lib/security-lab';
import { contractStats, fmtNum, fmtPct, mutationStats, severityCounts } from '@/lib/lab-overview';
import { Badge } from './admin-ui';
import { useLabels } from './admin-lang';
import { LABP } from '@/lib/admin-panels-i18n';

type Key = keyof typeof LABP & string;

// The first thing the owner sees in the lab: how far each contract is proven, how many of the critical attacks are blocked,
// and how many known bugs the monthly mutation test checks the lab against. It only reads numbers it is given.
export default function LabOverview({ cat, st }: { cat: Scenario[]; st: Record<string, Status> }) {
  const { lang, t } = useLabels(LABP);
  const stats = useMemo(() => contractStats(cat, st), [cat, st]);
  const sev = useMemo(() => severityCounts(cat), [cat]);
  const mut = useMemo(() => mutationStats(), []);
  const mutTotal = mut.reduce((a, m) => a + m.total, 0);
  return (
    <section className="mb-4" aria-label={t('ovTitle')}>
      <div className="grid gap-2 sm:grid-cols-3">
        {stats.map((s) => {
          const tone = s.fail > 0 ? 'bg-red-500' : s.pass === s.total && s.total > 0 ? 'bg-green-500' : 'bg-yellow-500';
          const m = mut.find((x) => x.contract === s.contract);
          return (
            <div key={s.contract} className="min-w-0 rounded-xl border border-border bg-input p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-foreground">{t(`contract_${s.contract}` as Key)}</p>
                <span className="text-lg font-bold tabular-nums text-foreground">{fmtPct(s.pct, lang)}</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.pct} aria-label={t(`contract_${s.contract}` as Key)}>
                <div className={`h-full ${tone}`} style={{ width: `${s.pct}%` }} />
              </div>
              <p className="mt-2 text-xs text-muted-foreground tabular-nums">{t('ovPass', { p: fmtNum(s.pass, lang), t: fmtNum(s.total, lang) })}</p>
              <p className="text-xs text-muted-foreground tabular-nums">{t('ovCritical', { p: fmtNum(s.criticalPass, lang), t: fmtNum(s.criticalTotal, lang) })}</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {s.fail > 0 && <Badge tone="red">{t('st_fail')} {fmtNum(s.fail, lang)}</Badge>}
                {s.missing > 0 && <Badge tone="gold">{t('st_missing')} {fmtNum(s.missing, lang)}</Badge>}
                {m && <Badge tone="blue">{t('ovBugs', { n: fmtNum(m.total, lang) })}</Badge>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        {(['critical', 'high', 'medium', 'low'] as const).map((k) => (
          <Badge key={k} tone={k === 'critical' ? 'red' : 'gray'}>{t(`sev_${k}` as Key)} {fmtNum(sev[k], lang)}</Badge>
        ))}
        <span>{t('ovMutations', { n: fmtNum(mutTotal, lang) })}</span>
      </div>
    </section>
  );
}
