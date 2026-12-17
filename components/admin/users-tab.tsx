'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import UserDetail from './user-detail';
import { adminApi, UnauthorizedError, Btn, Card, Stat, Empty, Badge, inputCls, fmtDate } from './admin-ui';
import { useLabels } from './admin-lang';
import { USERS } from '@/lib/admin-panels-i18n';
import { FILTERS, filterUsers, initials, PAGE, userCounts, type UserRow } from '@/lib/users-view';
import { fmtNum } from '@/lib/lab-overview';
import { useFeedback } from './admin-feedback';
import { errorText } from '@/lib/admin-feedback';

export default function UsersTab({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(USERS);
  const fb = useFeedback();
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState('');

  const load = useCallback(() => {
    adminApi<{ users: UserRow[] }>('/api/admin/users')
      .then((d) => setUsers(d.users))
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(load, [load]);

  const counts = useMemo(() => userCounts(users || []), [users]);
  const filtered = useMemo(() => filterUsers(users || [], { filter, q }), [users, q, filter]);

  const toggleBan = async (u: UserRow) => {
    const ask = u.banned
      ? await fb.confirm({ title: t('unbanTitle', { u: u.username }), confirmLabel: t('unban') })
      : await fb.confirm({ title: t('banTitle', { u: u.username }), body: t('banBody'), confirmLabel: t('ban'), danger: true, reasonLabel: t('banReason') });
    if (!ask.ok) return;
    try {
      await adminApi('/api/admin/users', { method: 'POST', body: JSON.stringify({ username: u.username, banned: !u.banned, reason: u.banned ? '' : ask.reason }) });
      load();
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized();
      else fb.notify('error', errorText(e));
    }
  };

  if (error) return <Empty>❌ {error}</Empty>;
  if (!users) return <Empty>{t('loading')}</Empty>;

  const f_label = (k: (typeof FILTERS)[number]) => t(`f_${k}` as 'f_all');
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={t('users')} value={fmtNum(counts.all, lang)} />
        <Stat label={t('buyers')} value={fmtNum(counts.buyers, lang)} />
        <Stat label={t('f_verified')} value={fmtNum(counts.verified, lang)} />
        <Stat label={t('bannedStat')} value={fmtNum(counts.banned, lang)} />
      </div>
      <Card title={t('users')}>
        <div className="flex flex-wrap items-center gap-2">
          <input className={`${inputCls} min-w-[12rem] flex-1 sm:max-w-sm`} placeholder={t('searchPh')} aria-label={t('searchAria')} maxLength={80} value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} />
          <div role="group" aria-label={t('filterAria')} className="flex flex-wrap gap-1.5">
            {FILTERS.map((k) => (
              <button key={k} type="button" aria-pressed={filter === k} onClick={() => { setFilter(k); setShown(PAGE); }}
                className={`rounded-full border px-3 py-1 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${filter === k ? 'border-accent bg-accent text-black' : 'border-border text-foreground hover:bg-muted'}`}>
                {f_label(k)} <span className="tabular-nums opacity-80">{fmtNum(counts[k], lang)}</span>
              </button>
            ))}
          </div>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">{t('note')} · {t('sortNote')}</p>
      </Card>
      {filtered.length === 0 && <Empty>{t('none')}</Empty>}
      <ul className="space-y-2">
        {filtered.slice(0, shown).map((u) => (
          <li key={u.username} className={`rounded-2xl border bg-card p-3 ${u.banned ? 'border-red-900' : 'border-border'}`}>
            <div className="flex flex-wrap items-center gap-3">
              <span aria-hidden className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${u.banned ? 'bg-red-500/15 text-red-200' : 'bg-accent/15 text-accent'}`}>{initials(u.username)}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold text-foreground">@{u.username}</p>
                {u.email && <p className="truncate text-xs text-muted-foreground" dir="ltr">{u.email}</p>}
                <div className="mt-1 flex flex-wrap gap-1">
                  {u.banned && <Badge tone="red">{u.banReason ? t('bBannedWhy', { r: u.banReason }) : t('bBanned')}</Badge>}
                  {u.emailVerified && <Badge tone="green">{t('bVerified')}</Badge>}
                  {(u.contracts ?? 0) > 0 && <Badge tone="gold">{t('bContracts', { n: u.contracts ?? 0, spent: u.spent ?? 0 })}</Badge>}
                </div>
                {u.lastActivity && <p className="mt-1 text-[11px] text-muted-foreground/70">{t('lastActivity', { d: fmtDate(u.lastActivity, lang) })}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Btn small kind="ghost" onClick={() => setOpen(open === u.username ? '' : u.username)}>{open === u.username ? t('hide') : t('details')}</Btn>
                <Btn small kind={u.banned ? 'gold' : 'ghost'} onClick={() => toggleBan(u)}>{u.banned ? t('unban') : t('ban')}</Btn>
              </div>
            </div>
            {open === u.username && <div className="mt-3"><UserDetail username={u.username} onUnauthorized={onUnauthorized} /></div>}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{t('shownOf', { a: fmtNum(Math.min(shown, filtered.length), lang), b: fmtNum(filtered.length, lang) })}</span>
        {filtered.length > shown && <Btn kind="ghost" onClick={() => setShown(shown + PAGE)}>{t('more', { n: filtered.length - shown })}</Btn>}
      </div>
    </div>
  );
}
