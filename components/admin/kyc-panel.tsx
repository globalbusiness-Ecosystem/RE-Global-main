'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Badge, Empty, fmtDate, Failure, Loading } from './admin-ui';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';
import { KYC } from '@/lib/admin-panels-i18n';

type Req = { uid: string; status: string; legalName: string; country: string; phone: string; submittedAt: string | null; decidedAt: string | null; rejectReason: string; docType?: string; idNumber?: string; dupOf?: string | null; hold?: boolean; consentAt?: string | null; screenHits?: string[]; reviewReasons?: string[]; files?: string[]; proposal?: { decision: 'approved' | 'rejected'; reason: string; byName: string; by: string; at: string | null } | null };

const TONE = { pending: 'gold', approved: 'green', rejected: 'red' } as const;
const STATUS_KEY = { pending: 'status_pending', approved: 'status_approved', rejected: 'status_rejected' } as const;
const FILE_KEY = { front: 'fileFront', back: 'fileBack' } as const;

// Identity verification requests (Pi and web accounts). Pending ones come first.
export default function KycPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t, lang } = useLabels(KYC);
  const fb = useFeedback();
  const [rows, setRows] = useState<Req[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [requireAll, setRequireAll] = useState<boolean | null>(null);
  const [ret, setRet] = useState<{ years: number; autoDelete: boolean; due: number } | null>(null);
  const [fourEyes, setFourEyes] = useState<boolean | null>(null);
  useEffect(() => { adminApi<{ enabled: boolean }>('/api/admin/kyc-four-eyes').then((d) => setFourEyes(d.enabled)).catch(() => {}); }, []);
  const toggleFourEyes = async (enabled: boolean) => {
    try { const d = await adminApi<{ enabled: boolean }>('/api/admin/kyc-four-eyes', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }) }); setFourEyes(d.enabled); }
    catch (e) { if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message); }
  };

  const load = useCallback(() => {
    adminApi<{ requests: Req[] }>('/api/admin/kyc')
      .then((d) => setRows(d.requests))
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    adminApi<{ policy: { requireAll: boolean } }>('/api/admin/kyc-policy').then((d) => setRequireAll(!!d.policy?.requireAll)).catch(() => {});
  }, []);

  const loadRet = useCallback(() => {
    adminApi<{ policy: { years: number; autoDelete: boolean }; due: number }>('/api/admin/kyc-retention').then((d) => setRet({ ...d.policy, due: d.due })).catch(() => {});
  }, []);
  useEffect(() => { loadRet(); }, [loadRet]);

  const saveRet = async (next: { years: number; autoDelete: boolean }) => {
    try {
      const d = await adminApi<{ policy: { years: number; autoDelete: boolean }; due: number }>('/api/admin/kyc-retention', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
      setRet({ ...d.policy, due: d.due });
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message);
    }
  };
  const retPost = async (body: Record<string, unknown>, okMsg: string) => {
    try {
      await adminApi('/api/admin/kyc-retention', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      setNotice(okMsg); loadRet(); load();
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setNotice(t('failed', { msg: (e as Error).message }));
    }
  };
  const runNow = async () => {
    if (!ret) return;
    const ask = await fb.confirm({ title: t('runNow'), body: t('confirmRun', { n: ret.due, years: ret.years }), confirmLabel: t('runNow'), danger: true });
    if (!ask.ok) return;
    retPost({ action: 'run', confirm: true }, t('ranDone'));
  };
  const purgeOne = async (uid: string) => {
    const ask = await fb.confirm({ title: t('purge'), body: t('confirmPurge'), confirmLabel: t('purge'), danger: true });
    if (!ask.ok) return;
    retPost({ action: 'purge', uid, confirm: true }, t('purged'));
  };
  const toggleHold = (uid: string, hold: boolean) => retPost({ action: 'hold', uid, hold }, t(hold ? 'holdOn' : 'holdOff'));

  const toggleAll = async () => {
    if (requireAll === null) return;
    const next = !requireAll;
    const ask = await fb.confirm({ title: t('policyTitle'), body: t(next ? 'confirmRequireOn' : 'confirmRequireOff') });
    if (!ask.ok) return;
    try {
      await adminApi('/api/admin/kyc-policy', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requireAll: next }) });
      setRequireAll(next);
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message);
    }
  };

  const decide = async (uid: string, decision: 'approved' | 'rejected') => {
    const ask = decision === 'rejected'
      ? await fb.confirm({ title: t('reject'), reasonLabel: t('rejectPrompt'), requireReason: true, confirmLabel: t('reject'), danger: true })
      : await fb.confirm({ title: t('approve'), body: t('confirmApprove'), confirmLabel: t('approve') });
    if (!ask.ok) return;
    const reason = decision === 'rejected' ? ask.reason : '';
    setBusy(uid);
    try {
      const res = await adminApi<{ mailed?: boolean; proposed?: boolean }>('/api/admin/kyc', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ uid, decision, reason }) });
      if (res?.proposed) { setNotice(t('proposed')); load(); return; }
      setNotice(t(res?.mailed ? 'mailedYes' : 'mailedNo'));
      load();
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message);
    } finally { setBusy(''); }
  };

  if (error) return <Failure message={error} retry={() => { setError(''); load(); }} />;
  if (!rows) return <Loading />;
  if (rows.length === 0) return <Empty>{t('none')}</Empty>;
  // The one waiting longest goes first.
  const pending = rows.filter((r) => r.status === 'pending').sort((a, b) => String(a.submittedAt).localeCompare(String(b.submittedAt)));
  const sorted = [...pending, ...rows.filter((r) => r.status !== 'pending')];
  return (
    <Card title={t('title', { n: pending.length })}>
      {notice ? <p className="mb-2 text-xs text-foreground/80" role="status">{notice}</p> : null}
      {fourEyes !== null ? (
        <label className="mb-3 flex items-center gap-2 rounded-xl border border-border bg-card p-3 text-sm text-foreground">
          <input type="checkbox" checked={fourEyes} onChange={(e) => toggleFourEyes(e.target.checked)} />
          {t('fourEyes')}
        </label>
      ) : null}
      <label className="mb-3 flex items-center gap-2 rounded-xl border border-border bg-card p-3 text-sm text-foreground">
        <input type="checkbox" checked={requireAll === true} disabled={requireAll === null} onChange={toggleAll} />
        {t('requireAll')}
      </label>
      {ret ? (
        <div className="mb-3 rounded-xl border border-border bg-card p-3 text-sm text-foreground">
          <p className="mb-2 font-semibold text-foreground">{t('retTitle')}</p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2">{t('retYears')}
              <input type="number" min={1} max={30} value={ret.years} onChange={(e) => setRet({ ...ret, years: Number(e.target.value) })} onBlur={() => saveRet({ years: ret.years, autoDelete: ret.autoDelete })} className="w-16 rounded-lg border border-border bg-input px-2 py-1 text-foreground" />
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={ret.autoDelete} onChange={() => saveRet({ years: ret.years, autoDelete: !ret.autoDelete })} />
              {t('autoDelete')}
            </label>
            <span className="text-xs text-muted-foreground">{t('due', { n: ret.due })}</span>
            <Btn small onClick={runNow} disabled={ret.due === 0}>{t('runNow')}</Btn>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{t('retNote')}</p>
        </div>
      ) : null}
      <div className="space-y-2">
        {sorted.slice(0, 100).map((r) => {
          const known = r.status in STATUS_KEY;
          return (
            <div key={r.uid} className="rounded-xl border border-border bg-card p-3">
              <p className="font-semibold text-foreground" dir="auto">{r.legalName}</p>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge tone={known ? TONE[r.status as keyof typeof TONE] : 'gold'}>{known ? t(STATUS_KEY[r.status as keyof typeof STATUS_KEY]) : r.status}</Badge>
                <span dir="ltr">{r.country}</span>
                <span dir="ltr">{r.phone}</span>
                {r.idNumber ? <span dir="ltr">🪪 {r.idNumber}</span> : null}
                {r.screenHits?.length ? <span className="text-red-500">⚠ watchlist: {r.screenHits.join(', ')}</span> : null}
                {r.reviewReasons?.length ? <span className="text-amber-500" dir="ltr">⚑ review: {r.reviewReasons.join(', ')}</span> : null}
                {r.dupOf ? <span className="text-amber-500" dir="ltr">⚠ same ID as {r.dupOf}</span> : null}
                {r.hold ? <span className="text-sky-400">{t('legalHold')}</span> : null}
                {r.consentAt ? <span className="text-muted-foreground">{t('consent', { date: fmtDate(r.consentAt, lang) })}</span> : null}
                <span>{fmtDate(r.submittedAt, lang)}</span>
                <span className="truncate" dir="ltr">{r.uid}</span>
              </div>
              {r.files && r.files.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <span className="w-full text-xs text-muted-foreground">{t('openFiles', { doc: t(r.docType === 'passport' ? 'docPassport' : 'docId') })}</span>
                  {r.files.map((k) => (
                    <a key={k} href={`/api/admin/kyc/file?uid=${encodeURIComponent(r.uid)}&kind=${k}`} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-border p-1 text-center text-xs text-foreground/80">
                      <img src={`/api/admin/kyc/file?uid=${encodeURIComponent(r.uid)}&kind=${k}`} alt={k} className="h-24 w-32 rounded object-cover" loading="lazy" />
                      {t(FILE_KEY[k as keyof typeof FILE_KEY] ?? 'fileSelfie')}
                    </a>
                  ))}
                </div>
              ) : null}
              {r.rejectReason ? <p className="mt-1 text-xs text-muted-foreground" dir="auto">❌ {r.rejectReason}</p> : null}
              {r.status === 'pending' && r.proposal ? <p className="mt-1 text-xs text-accent" dir="auto">{t('proposalLine', { name: r.proposal.byName, decision: t(r.proposal.decision === 'approved' ? 'proposalApprove' : 'proposalReject'), reason: r.proposal.reason ? ` (${r.proposal.reason})` : '' })}</p> : null}
              <div className="mt-2 flex flex-wrap gap-2">
                <Btn small onClick={() => toggleHold(r.uid, !r.hold)}>{t(r.hold ? 'unhold' : 'legalHold')}</Btn>
                {!r.hold && <Btn small onClick={() => purgeOne(r.uid)}>{t('purge')}</Btn>}
              </div>
              {(r.status === 'pending' || r.status === 'approved') && (
                <div className="mt-2 flex gap-2">
                  {r.status === 'pending' && <Btn small onClick={() => decide(r.uid, 'approved')} disabled={busy === r.uid}>{t('approve')}</Btn>}
                  <Btn small onClick={() => decide(r.uid, 'rejected')} disabled={busy === r.uid}>{t(r.status === 'approved' ? 'revoke' : 'reject')}</Btn>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
