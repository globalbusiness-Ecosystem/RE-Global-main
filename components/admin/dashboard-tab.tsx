'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Card, Stat, Empty, Badge, fmtDate, GOLD } from './admin-ui';
import { useLabels } from './admin-lang';
import { DASH, typeLabel } from '@/lib/admin-panels-i18n';
import { formatNumber } from '@/lib/format';
import ActivityLog from './activity-log';
import CspPanel from './csp-panel';
import ClientErrorsPanel from './client-errors-panel';
import ListingReportsPanel from './listing-reports-panel';
import RevokeSessions from './revoke-sessions';
import AdminPasskeysPanel from './admin-passkeys-panel';
import UserPasskeyReset from './user-passkey-reset';
import BackupPanel from './backup-panel';
import SubTabs from './sub-tabs';
import { auditLabel, auditSummary } from '@/lib/audit-labels';

export default function DashboardTab({ onUnauthorized, goto, alerts }: { onUnauthorized: () => void; goto: (tab: string) => void; alerts: { total: number; bad: number } | null }) {
  const { lang, t } = useLabels(DASH);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    adminApi('/api/admin/stats')
      .then(setData)
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);

  if (error) return <Empty>❌ {error}</Empty>;
  if (!data) return <Empty>{t('loading')}</Empty>;

  const max = Math.max(1, ...data.series.map((s: any) => s.count));
  return (
    <div className="space-y-4">
      {alerts && alerts.total > 0 && (
        <button type="button" onClick={() => goto('alerts')} className={`flex w-full items-center justify-between gap-3 rounded-2xl border p-3 text-start text-sm font-bold ${alerts.bad > 0 ? 'border-red-500/40 bg-red-500/10 text-red-200' : 'border-yellow-500/40 bg-yellow-500/10 text-yellow-200'}`}>
          <span>{t('bannerN', { n: alerts.total })}{alerts.bad > 0 ? t('bannerUrgent', { n: alerts.bad }) : ''}</span>
          <span className="shrink-0 text-xs underline">{t('bannerOpen')}</span>
        </button>
      )}
      {alerts && alerts.total === 0 && <div className="rounded-2xl border border-green-500/30 bg-green-500/10 p-3 text-sm text-green-300">{t('allGood')}</div>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t('properties')} value={data.properties.total} sub={t('propertiesSub', { hidden: data.properties.hidden, featured: data.properties.featured })} />
        <Stat label={t('contracts')} value={data.contracts.total} sub={t('last7', { n: data.contracts.last7.count })} />
        <Stat label={t('totalPaid')} value={`${formatNumber(data.contracts.totalAmount, 'en', 4)} π`} sub={t('last7Amount', { n: formatNumber(data.contracts.last7.amount, 'en', 4) })} />
        <Stat label={t('users')} value={data.users.profiles} sub={t('bannedN', { n: data.users.banned })} />
      </div>

      <Card title={t('chartTitle')}>
        <div className="flex h-28 items-end gap-1" dir="ltr">
          {data.series.map((s: any) => (
            <div key={s.date} className="flex flex-1 flex-col items-center justify-end" title={t('chartTip', { date: s.date, count: s.count, amount: s.amount })}>
              <div className="w-full rounded-t" style={{ height: `${Math.max(4, (s.count / max) * 100)}%`, background: s.count ? GOLD : 'var(--border)' }} />
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-muted-foreground" dir="ltr">
          <span>{data.series[0]?.date.slice(5)}</span><span>{data.series[data.series.length - 1]?.date.slice(5)}</span>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('byType')} right={<button onClick={() => goto('properties')} className="text-xs text-blue-400">{t('manage')}</button>}>
          {Object.keys(data.properties.byType).length === 0 ? <Empty>{t('noProps')}</Empty> : (
            <div className="flex flex-wrap gap-2">
              {Object.entries(data.properties.byType).map(([k, n]) => (
                <Badge key={k} tone="gold">{typeLabel(k, lang)}: {n as number}</Badge>
              ))}
            </div>
          )}
        </Card>
        <Card title={t('payByType')} right={<button onClick={() => goto('payments')} className="text-xs text-blue-400">{t('all')}</button>}>
          {Object.keys(data.contracts.byType).length === 0 ? <Empty>{t('noPay')}</Empty> : (
            <div className="flex flex-wrap gap-2">
              {Object.entries(data.contracts.byType).map(([k, v]: any) => (
                <Badge key={k} tone="green">{typeLabel(k, lang)}: {v.count} (<bdi dir="ltr">{v.amount} π</bdi>)</Badge>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('recent')}>
          {data.contracts.recent.length === 0 ? <Empty>{t('noContracts')}</Empty> : data.contracts.recent.map((c: any) => (
            <a key={c.id} href={'/verify/' + c.id} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-2 border-b border-border py-2 text-sm last:border-0">
              <span className="min-w-0 truncate text-foreground">{c.propertyTitle}<span className="block text-xs text-muted-foreground">@{c.buyerUsername} · {fmtDate(c.at, lang)}</span></span>
              <span className="shrink-0 font-bold" style={{ color: GOLD }}><bdi dir="ltr">{c.amount} π</bdi></span>
            </a>
          ))}
        </Card>
        <Card title={t('recentActivity')}>
          {data.activity.length === 0 ? <Empty>{t('noActivity')}</Empty> : data.activity.map((a: any) => (
            <div key={a.id} className="border-b border-border py-2 text-sm last:border-0">
              <span className="text-foreground">{auditLabel(a.action, lang)}</span>
              <span className="mx-2 text-xs text-muted-foreground">{auditSummary(a.action, a.detail, lang)}</span>
              <span className="block text-xs text-muted-foreground/70">{fmtDate(a.at, lang)}</span>
            </div>
          ))}
        </Card>
      </div>
      <SubTabs
        storeKey="dashboard"
        tabs={[
          { id: 'activity', icon: '📜', label: 'سجل النشاط', render: () => <ActivityLog onUnauthorized={onUnauthorized} /> },
          { id: 'reports', icon: '🚩', label: 'البلاغات', render: () => <ListingReportsPanel onUnauthorized={onUnauthorized} /> },
          {
            id: 'security', icon: '🛡️', label: 'الأمان والأخطاء',
            render: () => (
              <>
                <CspPanel onUnauthorized={onUnauthorized} />
                <ClientErrorsPanel onUnauthorized={onUnauthorized} />
                <AdminPasskeysPanel onUnauthorized={onUnauthorized} />
                <UserPasskeyReset onUnauthorized={onUnauthorized} />
                <RevokeSessions onUnauthorized={onUnauthorized} />
              </>
            ),
          },
          { id: 'backup', icon: '💾', label: 'النسخ الاحتياطي', render: () => <BackupPanel onUnauthorized={onUnauthorized} /> },
        ]}
      />
    </div>
  );
}
