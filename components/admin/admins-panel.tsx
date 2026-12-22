'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Badge, Field, inputCls, fmtDate, Failure, Loading } from './admin-ui';
import { STAFF_ROLES, type AdminRole } from '@/lib/admin-roles';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';
import { ADMINS } from '@/lib/admin-panels-i18n';

type Row = { id: string; username: string; name: string; role: AdminRole; status: 'active' | 'suspended'; lastLoginAt: string | null; suspendedReason: string; totp?: boolean };
type Rep = { actor: string; name: string; role: string; writes: number; logins: number; failedLogins: number; byGroup: Record<string, number>; lastAtMs: number };
type Key = keyof typeof ADMINS;
const HOURS: { h: number; k: Key }[] = [{ h: 24, k: 'h24' }, { h: 168, k: 'h168' }, { h: 720, k: 'h720' }];

// Owner only: staff admin accounts. Suspend anyone at any moment, change a role, reset a PIN, and read each admin's activity report.
export default function AdminsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(ADMINS);
  const fb = useFeedback();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [report, setReport] = useState<Rep[]>([]);
  const [hours, setHours] = useState(24);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [shownPin, setShownPin] = useState<{ id: string; pin: string } | null>(null);
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<AdminRole>('viewer');
  const [busy, setBusy] = useState(false);
  const [requireTotp, setRequireTotp] = useState<boolean | null>(null);
  useEffect(() => { adminApi<{ requireTotp: boolean }>('/api/admin/staff-security').then((d) => setRequireTotp(d.requireTotp)).catch(() => {}); }, []);
  const saveRequireTotp = async (v: boolean) => {
    try { const d = await adminApi<{ requireTotp: boolean }>('/api/admin/staff-security', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requireTotp: v }) }); setRequireTotp(d.requireTotp); }
    catch (e) { if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message); }
  };

  const load = useCallback((h: number) => {
    adminApi<{ admins: Row[]; report: Rep[] }>(`/api/admin/admins?hours=${h}`)
      .then((d) => { setRows(d.admins); setReport(d.report); })
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(() => { load(hours); }, [load, hours]);

  const call = async (method: 'POST' | 'PATCH' | 'DELETE', body?: Record<string, unknown>, query = '') => {
    setBusy(true); setNotice(''); setError('');
    try {
      const d = await adminApi<{ pin?: string; id?: string }>(`/api/admin/admins${query}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      load(hours);
      return d;
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message);
      return null;
    } finally { setBusy(false); }
  };

  const create = async () => {
    const d = await call('POST', { username, name, role });
    if (d?.pin) { setShownPin({ id: d.id ?? username, pin: d.pin }); setUsername(''); setName(''); }
  };
  const suspend = async (r: Row) => {
    const ask = await fb.confirm({ title: t('suspendBtn'), confirmLabel: t('suspendBtn'), danger: true, reasonLabel: t('suspendAsk', { u: r.username }) });
    if (!ask.ok) return;
    if (await call('PATCH', { id: r.id, action: 'suspend', reason: ask.reason })) setNotice(t('suspendedOk', { u: r.username }));
  };
  const resume = async (r: Row) => { if (await call('PATCH', { id: r.id, action: 'resume' })) setNotice(t('resumedOk', { u: r.username })); };
  const changeRole = async (r: Row, next: AdminRole) => { if (await call('PATCH', { id: r.id, action: 'role', role: next })) setNotice(t('roleOk', { u: r.username })); };
  const resetTotp = async (r: Row) => {
    if (!(await fb.confirm({ title: t('cancelTotp'), body: t('totpAsk', { u: r.username }), confirmLabel: t('cancelTotp'), danger: true })).ok) return;
    if (await call('PATCH', { id: r.id, action: 'resetTotp' })) setNotice(t('totpOk', { u: r.username }));
  };
  const resetPin = async (r: Row) => {
    if (!(await fb.confirm({ title: t('newPin'), body: t('pinAsk', { u: r.username }), confirmLabel: t('newPin'), danger: true })).ok) return;
    const d = await call('PATCH', { id: r.id, action: 'resetPin' });
    if (d?.pin) setShownPin({ id: r.id, pin: d.pin });
  };
  const remove = async (r: Row) => {
    if (!(await fb.confirm({ title: t('removeBtn'), body: t('removeAsk', { u: r.username }), confirmLabel: t('removeBtn'), danger: true, typeToConfirm: r.username })).ok) return;
    if (await call('DELETE', undefined, `?id=${encodeURIComponent(r.id)}`)) setNotice(t('removedOk', { u: r.username }));
  };

  if (error && !rows) return <Failure message={error} retry={() => { setError(''); load(hours); }} />;
  if (!rows) return <Loading />;
  const roleLabel = (r: string) => (`role_${r}` in ADMINS ? t(`role_${r}` as Key) : r);
  return (
    <div className="space-y-4">
      {shownPin && (
        <div className="rounded-xl border border-accent bg-card p-3 text-sm text-foreground" role="status">
          <p className="font-semibold text-accent">{t('pinShown', { id: shownPin.id })}</p>
          <p className="mt-1 select-all font-mono text-lg" dir="ltr">{shownPin.pin}</p>
          <Btn small kind="ghost" onClick={() => setShownPin(null)}>{t('pinHide')}</Btn>
        </div>
      )}
      {notice ? <p className="text-xs text-foreground/80" role="status">{notice}</p> : null}
      {error ? <p className="text-xs text-red-400" role="alert">❌ {error}</p> : null}

      {requireTotp !== null ? (
        <label className="flex items-center gap-2 rounded-xl border border-border bg-card p-3 text-sm text-foreground">
          <input type="checkbox" checked={requireTotp} onChange={(e) => saveRequireTotp(e.target.checked)} />
          {t('requireTotp')}
        </label>
      ) : null}

      <Card title={t('listTitle', { n: rows.length })}>
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">{t('listNone')}</p> : null}
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.id} className="rounded-xl border border-border bg-card p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-foreground" dir="ltr">{r.username}</span>
                <span className="text-sm text-foreground/80" dir="auto">{r.name}</span>
                <Badge tone={r.status === 'active' ? 'green' : 'red'}>{r.status === 'active' ? t('active') : t('suspended')}</Badge>
                <Badge tone={r.totp ? 'green' : 'gold'}>{r.totp ? t('totpOn') : t('totpOff')}</Badge>
                <span className="text-xs text-muted-foreground">{t('lastLogin', { d: fmtDate(r.lastLoginAt, lang) })}</span>
              </div>
              {r.suspendedReason ? <p className="mt-1 text-xs text-muted-foreground" dir="auto">{t('why', { r: r.suspendedReason })}</p> : null}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select value={r.role} disabled={busy} onChange={(e) => changeRole(r, e.target.value as AdminRole)} className={`${inputCls} !w-auto !py-1.5 text-xs`} aria-label={t('roleAria')}>
                  {STAFF_ROLES.map((x) => <option key={x} value={x}>{roleLabel(x)}</option>)}
                </select>
                {r.status === 'active' ? <Btn small kind="danger" onClick={() => suspend(r)} disabled={busy}>{t('suspendBtn')}</Btn> : <Btn small onClick={() => resume(r)} disabled={busy}>{t('resumeBtn')}</Btn>}
                <Btn small kind="ghost" onClick={() => resetPin(r)} disabled={busy}>{t('newPin')}</Btn>
                {r.totp ? <Btn small kind="ghost" onClick={() => resetTotp(r)} disabled={busy}>{t('cancelTotp')}</Btn> : null}
                <Btn small kind="ghost" onClick={() => remove(r)} disabled={busy}>{t('removeBtn')}</Btn>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card title={t('newTitle')}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('fUser')}><input className={inputCls} dir="ltr" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={24} autoCapitalize="none" /></Field>
          <Field label={t('fName')}><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></Field>
          <Field label={t('fRole')}>
            <select className={inputCls} value={role} onChange={(e) => setRole(e.target.value as AdminRole)}>{STAFF_ROLES.map((x) => <option key={x} value={x}>{roleLabel(x)}</option>)}</select>
          </Field>
        </div>
        <div className="mt-3"><Btn onClick={create} disabled={busy || !username}>{t('create')}</Btn></div>
        <p className="mt-2 text-xs text-muted-foreground">{t('newNote')}</p>
      </Card>

      <Card title={t('repTitle')} right={
        <select value={hours} onChange={(e) => setHours(Number(e.target.value))} className={`${inputCls} !w-auto !py-1 text-xs`} aria-label={t('periodAria')}>{HOURS.map((x) => <option key={x.h} value={x.h}>{t(x.k)}</option>)}</select>
      }>
        {report.length === 0 ? <p className="text-sm text-muted-foreground">{t('repNone')}</p> : (
          <div className="space-y-2">
            {report.map((s) => (
              <div key={s.actor} className="rounded-xl border border-border bg-card p-3 text-sm">
                <p className="font-semibold text-foreground">{s.name} <span className="text-xs font-normal text-muted-foreground" dir="ltr">{s.actor}{s.role ? ` · ${s.role}` : ''}</span></p>
                <p className="mt-1 text-xs text-foreground/80">{t('repLine', { w: s.writes, l: s.logins })}{s.failedLogins ? t('repFailed', { n: s.failedLogins }) : ''}</p>
                <p className="mt-1 text-xs text-muted-foreground" dir="auto">{Object.entries(s.byGroup).map(([g, n]) => `${g}: ${n}`).join(' · ') || '—'}</p>
                <p className="mt-1 text-xs text-muted-foreground">{t('repLast', { d: s.lastAtMs ? fmtDate(new Date(s.lastAtMs).toISOString(), lang) : '—' })}</p>
              </div>
            ))}
          </div>
        )}
        <p className="mt-2 text-xs text-muted-foreground">{t('repMail')}</p>
      </Card>
    </div>
  );
}
