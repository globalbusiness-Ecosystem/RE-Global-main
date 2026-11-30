'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import UserDetail from './user-detail';
import { adminApi, UnauthorizedError, Btn, Card, Stat, Empty, Badge, inputCls, fmtDate } from './admin-ui';
import { useLabels } from './admin-lang';
import { USERS } from '@/lib/admin-panels-i18n';

export default function UsersTab({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(USERS);
  const [users, setUsers] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [shown, setShown] = useState(30);
  const [open, setOpen] = useState('');

  const load = useCallback(() => {
    adminApi<{ users: any[] }>('/api/admin/users')
      .then((d) => setUsers(d.users))
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(load, [load]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (users || []).filter((u) => {
      if (filter === 'banned' && !u.banned) return false;
      if (filter === 'buyers' && !u.contracts) return false;
      if (filter === 'verified' && !u.emailVerified) return false;
      return !s || [u.username, u.email].some((v) => String(v || '').toLowerCase().includes(s));
    });
  }, [users, q, filter]);

  const toggleBan = async (u: any) => {
    let reason = '';
    if (!u.banned) {
      const r = prompt(t('banAsk', { u: u.username }));
      if (r === null) return;
      reason = r;
    } else if (!confirm(t('unbanAsk', { u: u.username }))) return;
    try {
      await adminApi('/api/admin/users', { method: 'POST', body: JSON.stringify({ username: u.username, banned: !u.banned, reason }) });
      load();
    } catch (e: any) {
      if (e instanceof UnauthorizedError) onUnauthorized();
      else alert('❌ ' + e.message);
    }
  };

  if (error) return <Empty>❌ {error}</Empty>;
  if (!users) return <Empty>{t('loading')}</Empty>;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-3">
        <Stat label={t('users')} value={users.length} />
        <Stat label={t('buyers')} value={users.filter((u) => u.contracts).length} />
        <Stat label={t('bannedStat')} value={users.filter((u) => u.banned).length} />
      </div>
      <Card title={t('users')}>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className={inputCls} placeholder={t('searchPh')} aria-label={t('searchAria')} value={q} onChange={(e) => { setQ(e.target.value); setShown(30); }} />
          <select aria-label={t('filterAria')} className={inputCls} value={filter} onChange={(e) => { setFilter(e.target.value); setShown(30); }}>
            <option value="all">{t('f_all')}</option><option value="buyers">{t('f_buyers')}</option><option value="verified">{t('f_verified')}</option><option value="banned">{t('f_banned')}</option>
          </select>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">{t('note')}</p>
      </Card>
      {filtered.length === 0 && <Empty>{t('none')}</Empty>}
      {filtered.slice(0, shown).map((u) => (
        <div key={u.username} className={`rounded-2xl border bg-card p-3 ${u.banned ? 'border-red-900' : 'border-border'}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-bold text-foreground">@{u.username}</p>
            {u.email && <p className="truncate text-xs text-muted-foreground" dir="ltr">{u.email}</p>}
            <div className="mt-1 flex flex-wrap gap-1">
              {u.banned && <Badge tone="red">{u.banReason ? t('bBannedWhy', { r: u.banReason }) : t('bBanned')}</Badge>}
              {u.emailVerified && <Badge tone="green">{t('bVerified')}</Badge>}
              {u.contracts > 0 && <Badge tone="gold">{t('bContracts', { n: u.contracts, spent: u.spent })}</Badge>}
            </div>
            {u.lastActivity && <p className="mt-1 text-[11px] text-muted-foreground/70">{t('lastActivity', { d: fmtDate(u.lastActivity, lang) })}</p>}
          </div>
          <div className="flex shrink-0 flex-col gap-1">
            <Btn small kind="ghost" onClick={() => setOpen(open === u.username ? '' : u.username)}>{open === u.username ? t('hide') : t('details')}</Btn>
            <Btn small kind={u.banned ? 'ghost' : 'danger'} onClick={() => toggleBan(u)}>{u.banned ? t('unban') : t('ban')}</Btn>
          </div>
        </div>
        {open === u.username && <UserDetail username={u.username} onUnauthorized={onUnauthorized} />}
        </div>
      ))}
      {filtered.length > shown && <div className="text-center"><Btn kind="ghost" onClick={() => setShown(shown + 30)}>{t('more', { n: filtered.length - shown })}</Btn></div>}
    </div>
  );
}
