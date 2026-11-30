'use client';

import { useEffect, useState } from 'react';
import type { AdminLang } from '@/lib/admin-i18n';
import { adminApi, UnauthorizedError, Badge, fmtDate } from './admin-ui';
import { useLabels } from './admin-lang';
import { USERS } from '@/lib/admin-panels-i18n';
import { typeLabel } from '@/lib/admin-panels-i18n';

type Row = { id: string; propertyTitle?: string; amount?: number; status?: string; createdAt: string | null; [k: string]: any };
type Detail = { owed: number; contracts: Row[]; bookings: Row[]; holdings: Row[]; listings: Row[]; payouts: Row[] };

function Section({ title, rows, line, lang }: { title: string; rows: Row[]; line: (r: Row) => string; lang: AdminLang }) {
  if (rows.length === 0) return null;
  return (
    <div>
      <p className="mb-1 text-xs font-bold text-foreground/80">{title} ({rows.length})</p>
      {rows.slice(0, 10).map((r) => (
        <p key={r.id} className="border-b border-border py-1 text-xs text-muted-foreground last:border-0">{line(r)} <span className="text-muted-foreground/70">· {fmtDate(r.createdAt, lang)}</span></p>
      ))}
    </div>
  );
}

// Support view of one user: what they bought, booked, listed, and what the platform still owes them.
export default function UserDetail({ username, onUnauthorized }: { username: string; onUnauthorized: () => void }) {
  const { lang, t } = useLabels(USERS);
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    adminApi<Detail>(`/api/admin/user-detail?username=${encodeURIComponent(username)}`)
      .then(setD)
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [username, onUnauthorized]);

  if (error) return <p className="text-xs text-red-300">❌ {error}</p>;
  if (!d) return <p className="text-xs text-muted-foreground">{t('loading')}</p>;
  const st = (s: unknown) => (typeof s === 'string' && `st_${s}` in USERS ? t(`st_${s}` as keyof typeof USERS) : String(s ?? ''));
  const empty = !d.contracts.length && !d.bookings.length && !d.holdings.length && !d.listings.length && !d.payouts.length;
  return (
    <div className="mt-3 space-y-3 rounded-xl border border-border bg-sidebar p-3">
      {d.owed > 0 && <Badge tone="gold">{t('owed', { n: d.owed })}</Badge>}
      {empty && <p className="text-xs text-muted-foreground">{t('noActivity')}</p>}
      <Section lang={lang} title={t('s_contracts')} rows={d.contracts} line={(r) => `${typeLabel(r.type, lang)} · ${r.propertyTitle} · ${r.amount} π`} />
      <Section lang={lang} title={t('s_bookings')} rows={d.bookings} line={(r) => `${r.propertyTitle} · ${r.start} → ${r.end} · ${r.amount} π · ${st(r.status)}`} />
      <Section lang={lang} title={t('s_holdings')} rows={d.holdings} line={(r) => `${r.propertyTitle} · ${t('l_shares', { n: r.shares })} · ${r.amount} π · ${st(r.status)}`} />
      <Section lang={lang} title={t('s_listings')} rows={d.listings} line={(r) => `${r.propertyTitle} · ${r.shares} × ${r.pricePerShare} π · ${st(r.status)}`} />
      <Section lang={lang} title={t('s_payouts')} rows={d.payouts} line={(r) => `${r.kind === 'refund' ? t('l_refund') : t('l_proceeds')} · ${r.amount} π · ${r.status === 'paid' ? t('l_paid') : t('l_pending')}`} />
    </div>
  );
}
