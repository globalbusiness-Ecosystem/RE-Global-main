'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Card, Stat, Empty } from './admin-ui';
import { useLabels } from './admin-lang';
import { ALERTS } from '@/lib/admin-panels-i18n';
import { GROUP_LABELS, type ReadinessCheck, type ReadinessGroup } from '@/lib/launch-readiness';

type Data = { checks: ReadinessCheck[]; summary: { ready: boolean; blocking: number; advice: number; total: number; passed: number } };
type Key = keyof typeof ALERTS;
const isKey = (k: string): k is Key => k in ALERTS;

const CHIP = {
  ok: 'bg-green-500/15 text-green-300',
  warn: 'bg-yellow-500/15 text-yellow-300',
  bad: 'bg-red-500/15 text-red-300',
} as const;

// "Ready to open to the public?": a score on top, then one card per area. In each card what is still open comes first
// (blocking ones before advice), and what is done stays below in a quieter colour.
export default function ReadinessPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(ALERTS);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    adminApi<Data>('/api/admin/readiness')
      .then(setData)
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);

  // A check's title and fix in the chosen language; a check the dictionary does not know keeps the server's text.
  const title = (c: ReadinessCheck): string => {
    const base = c.id === 'kyc-mode' ? `c_kyc-mode_${c.vars?.company ? 'company' : 'manual'}` : `c_${c.id}`;
    const key = `${base}_t`;
    if (!isKey(key)) return c.title;
    const mode = String(c.vars?.mode ?? '');
    return t(key, c.id === 'platform-mode' ? { mode: isKey(`mode_${mode}`) ? t(`mode_${mode}` as Key) : mode } : undefined);
  };
  const fix = (c: ReadinessCheck): string => {
    const key = `c_${c.id}_f`;
    return isKey(key) ? t(key) : c.fix;
  };

  if (error) return <p className="text-sm text-red-400">❌ {error}</p>;
  if (!data) return <Empty>{t('loading')}</Empty>;
  const { summary: s } = data;
  const pct = s.total > 0 ? Math.round((s.passed / s.total) * 100) : 0;
  const groups = (Object.keys(GROUP_LABELS) as ReadinessGroup[]).filter((g) => data.checks.some((c) => c.group === g));
  return (
    <div className="space-y-4">
      <Card title={t('rdTitle', { p: s.passed, t: s.total })}>
        <div className="mb-3 flex items-center gap-3">
          <div role="progressbar" aria-label={t('rdAria')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-3 flex-1 overflow-hidden rounded-full bg-muted">
            <div className={`h-full rounded-full transition-all ${s.ready ? 'bg-green-500' : 'bg-accent'}`} style={{ width: `${pct}%` }} />
          </div>
          <span className="w-12 text-end text-sm font-bold tabular-nums">{pct}%</span>
        </div>
        <p className={`mb-4 rounded-xl border p-3 text-sm ${s.ready ? 'border-green-500/30 bg-green-500/10 text-green-300' : 'border-red-500/40 bg-red-500/10 text-red-200'}`}>
          {s.ready ? (s.advice ? t('rdReadyAdvice', { n: s.advice }) : t('rdReady')) : t('rdBlocked', { n: s.blocking })}
        </p>
        <div className="grid grid-cols-3 gap-3">
          <Stat label={t('rdPassed')} value={s.passed} />
          <Stat label={t('rdBlocking')} value={s.blocking} />
          <Stat label={t('rdAdvice')} value={s.advice} />
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {groups.map((g) => {
          const rows = data.checks.filter((c) => c.group === g);
          const open = rows.filter((c) => !c.ok).sort((a, b) => Number(b.blocking) - Number(a.blocking));
          const done = rows.filter((c) => c.ok);
          const worst = open.some((c) => c.blocking) ? 'bad' : open.length ? 'warn' : 'ok';
          return (
            <section key={g} className="rounded-2xl border border-border bg-card p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold">{t(`group_${g}`)}</h3>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${CHIP[worst]}`}>{done.length}/{rows.length}</span>
              </div>
              <ul className="space-y-1.5">
                {[...open, ...done].map((c) => (
                  <li key={c.id} className={`grid grid-cols-[1.25rem_1fr] gap-2 rounded-lg px-2 py-1.5 text-sm ${c.ok ? 'text-foreground/70' : c.blocking ? 'bg-red-500/10 text-red-200' : 'bg-yellow-500/10 text-yellow-200'}`}>
                    <span aria-hidden>{c.ok ? '✅' : c.blocking ? '⛔' : '⚠️'}</span>
                    <span className="min-w-0">
                      <span className="block font-medium">{title(c)}</span>
                      {!c.ok && <span className="mt-0.5 block text-xs leading-relaxed opacity-80">{fix(c)}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">{t('rdFootnote')}</p>
    </div>
  );
}
