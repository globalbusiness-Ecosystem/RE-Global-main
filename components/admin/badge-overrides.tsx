'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Field, inputCls } from './admin-ui';
import { VerifiedBadge } from '@/components/verified-badge';
import { BADGE_LEVELS, badgeLevelName } from '@/lib/badge-level';
import { parseOverrideLevel, parseOverrideUser } from '@/lib/badge-override';
import { useLabels } from './admin-lang';
import { REWARDS } from '@/lib/admin-panels-i18n';

type Row = { username: string; level: number };

// Admin (owner): the badge colour of a named member, by hand. A manual level replaces the automatic one until it is removed.
export default function BadgeOverrides({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(REWARDS);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [user, setUser] = useState('');
  const [level, setLevel] = useState('3');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(() => {
    adminApi<{ overrides: Row[] }>('/api/admin/badge-overrides')
      .then((d) => setRows(d.overrides))
      .catch((e) => { if (e instanceof UnauthorizedError) onUnauthorized(); else { setRows([]); setMsg('❌ ' + e.message); } });
  }, [onUnauthorized]);
  useEffect(load, [load]);

  const name = parseOverrideUser(user);
  const lvl = parseOverrideLevel(level);
  const run = async (method: 'PUT' | 'DELETE', username: string, done: string) => {
    setBusy(true); setMsg('');
    try {
      await adminApi('/api/admin/badge-overrides', { method, body: JSON.stringify({ username, level: Number(level) }) });
      setMsg(done);
      if (method === 'PUT') setUser('');
      load();
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : ''));
    } finally { setBusy(false); }
  };

  return (
    <Card title={t('bo_title')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('bo_intro')}</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label={t('bo_user')}>
          <input className={inputCls} dir="ltr" maxLength={64} value={user} onChange={(e) => setUser(e.target.value)} />
        </Field>
        <Field label={t('bo_level')}>
          <select className={inputCls} value={level} onChange={(e) => setLevel(e.target.value)}>
            {BADGE_LEVELS.map((l) => <option key={l} value={l}>{l} · {badgeLevelName(l, lang)}</option>)}
          </select>
        </Field>
        <div className="flex items-end">
          <Btn onClick={() => name && lvl && void run('PUT', name, t('bo_saved'))} disabled={busy || !name || !lvl}>{busy ? '...' : t('bo_save')}</Btn>
        </div>
      </div>
      {user.trim() !== '' && !name && <p className="mt-2 text-xs text-red-400">{t('bo_bad_user')}</p>}
      <ul className="mt-3 space-y-2">
        {rows?.length === 0 && <li className="text-xs text-muted-foreground">{t('bo_empty')}</li>}
        {rows?.map((r) => (
          <li key={r.username} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2">
            <span className="flex items-center gap-2 text-sm"><VerifiedBadge language={lang} size={24} level={r.level as never} /><bdi dir="ltr">{r.username}</bdi></span>
            <Btn kind="ghost" onClick={() => void run('DELETE', r.username, t('bo_cleared'))} disabled={busy}>{t('bo_auto')}</Btn>
          </li>
        ))}
      </ul>
      {msg && <p className="mt-2 text-xs text-foreground">{msg}</p>}
    </Card>
  );
}
