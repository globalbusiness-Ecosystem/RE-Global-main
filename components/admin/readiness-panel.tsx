'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Card, Stat, Empty } from './admin-ui';
import { GROUP_LABELS, type ReadinessCheck, type ReadinessGroup } from '@/lib/launch-readiness';

type Data = { checks: ReadinessCheck[]; summary: { ready: boolean; blocking: number; advice: number; total: number; passed: number } };

const CHIP = {
  ok: 'bg-green-500/15 text-green-300',
  warn: 'bg-yellow-500/15 text-yellow-300',
  bad: 'bg-red-500/15 text-red-300',
} as const;

// "Ready to open to the public?": a score on top, then one card per area. In each card what is still open comes first
// (blocking ones before advice), and what is done stays below in a quieter colour.
export default function ReadinessPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    adminApi<Data>('/api/admin/readiness')
      .then(setData)
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);

  if (error) return <p className="text-sm text-red-400">❌ {error}</p>;
  if (!data) return <Empty>...جاري التحميل</Empty>;
  const { summary: s } = data;
  const pct = s.total > 0 ? Math.round((s.passed / s.total) * 100) : 0;
  const groups = (Object.keys(GROUP_LABELS) as ReadinessGroup[]).filter((g) => data.checks.some((c) => c.group === g));
  return (
    <div className="space-y-4">
      <Card title={`🚀 جاهزية الإطلاق (${s.passed}/${s.total})`}>
        <div className="mb-3 flex items-center gap-3">
          <div role="progressbar" aria-label="جاهزية الإطلاق" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-3 flex-1 overflow-hidden rounded-full bg-muted">
            <div className={`h-full rounded-full transition-all ${s.ready ? 'bg-green-500' : 'bg-accent'}`} style={{ width: `${pct}%` }} />
          </div>
          <span className="w-12 text-end text-sm font-bold tabular-nums">{pct}%</span>
        </div>
        <p className={`mb-4 rounded-xl border p-3 text-sm ${s.ready ? 'border-green-500/30 bg-green-500/10 text-green-300' : 'border-red-500/40 bg-red-500/10 text-red-200'}`}>
          {s.ready ? `✅ مفيش حاجة مانعة الإطلاق${s.advice ? ` (وفيه ${s.advice} توصية)` : ''}.` : `⛔ ${s.blocking} حاجة لازم تتصلّح قبل ما تفتح الموقع للناس.`}
        </p>
        <div className="grid grid-cols-3 gap-3">
          <Stat label="تمام" value={s.passed} />
          <Stat label="لازم يتصلّح" value={s.blocking} />
          <Stat label="توصيات" value={s.advice} />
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
                <h3 className="text-sm font-bold">{GROUP_LABELS[g]}</h3>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${CHIP[worst]}`}>{done.length}/{rows.length}</span>
              </div>
              <ul className="space-y-1.5">
                {[...open, ...done].map((c) => (
                  <li key={c.id} className={`grid grid-cols-[1.25rem_1fr] gap-2 rounded-lg px-2 py-1.5 text-sm ${c.ok ? 'text-foreground/70' : c.blocking ? 'bg-red-500/10 text-red-200' : 'bg-yellow-500/10 text-yellow-200'}`}>
                    <span aria-hidden>{c.ok ? '✅' : c.blocking ? '⛔' : '⚠️'}</span>
                    <span className="min-w-0">
                      <span className="block font-medium">{c.title}</span>
                      {!c.ok && <span className="mt-0.5 block text-xs leading-relaxed opacity-80">{c.fix}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">القايمة دي بتفحص الإعدادات والأرقام بس. مراجعة المحامي لسياسة الخصوصية والشروط، وترجمة اللغات، واختبار دفعة حقيقية، لازم تتعمل بإيدك قبل الإطلاق.</p>
    </div>
  );
}
