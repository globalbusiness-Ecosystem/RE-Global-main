'use client';

import { useCallback, useEffect, useState } from 'react';
import { PARTNER_STATUSES, type PartnerRole, type PartnerStatus } from '@/lib/partners';
import { COUNTRIES } from '@/lib/legal-profiles';
import { adminApi, UnauthorizedError, Btn, Card, Badge, Empty, fmtDate } from './admin-ui';
import { useLabels } from './admin-lang';
import { PARTNERS } from '@/lib/admin-panels-i18n';
import { PARTNER_STATUS_TONE } from './partner-labels';
import { useFeedback } from './admin-feedback';

type Row = { username: string; role: PartnerRole; company: string; country: string; phone: string; about: string; website: string; listed: boolean; status: PartnerStatus; note: string; createdAt: string | null; approvedAt: string | null };
type Action = 'approve' | 'reject' | 'suspend' | 'reinstate';
type Key = keyof typeof PARTNERS;
const isKey = (k: string): k is Key => k in PARTNERS;

// Which steps the server allows from each status (the server checks again).
const STEPS: Record<PartnerStatus, { action: Action; label: Key; kind: 'gold' | 'ghost' | 'danger'; note: 'required' | 'optional' | 'none' }[]> = {
  pending: [{ action: 'approve', label: 'btnApprove', kind: 'gold', note: 'optional' }, { action: 'reject', label: 'btnReject', kind: 'danger', note: 'required' }],
  rejected: [{ action: 'approve', label: 'btnApprove', kind: 'gold', note: 'optional' }],
  approved: [{ action: 'suspend', label: 'btnSuspend', kind: 'danger', note: 'optional' }],
  suspended: [{ action: 'reinstate', label: 'btnReinstate', kind: 'gold', note: 'none' }],
};

export default function PartnerApplicationsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(PARTNERS);
  const fb = useFeedback();
  const role = (r: string) => (isKey(`role_${r}`) ? t(`role_${r}` as Key) : r);
  const [filter, setFilter] = useState<PartnerStatus>('pending');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');

  const fail = useCallback((e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message); }, [onUnauthorized]);
  const load = useCallback(() => {
    adminApi<{ partners: Row[]; counts: Record<string, number> }>(`/api/admin/partners?status=${filter}`).then((d) => { setRows(d.partners); setCounts(d.counts); setError(''); }).catch(fail);
  }, [filter, fail]);
  useEffect(() => { setRows(null); load(); }, [load]);

  const act = async (p: Row, s: (typeof STEPS)[PartnerStatus][number]) => {
    let note = '';
    if (s.note !== 'none' || s.action === 'approve') {
      const ask = await fb.confirm({
        title: t(s.label), confirmLabel: t(s.label), danger: s.kind === 'danger',
        body: s.action === 'approve' ? t('confirmApprove', { company: p.company, role: role(p.role) }) : undefined,
        ...(s.note !== 'none' ? { reasonLabel: t(s.note === 'required' ? 'promptReject' : 'promptNote'), requireReason: s.note === 'required' } : {}),
      });
      if (!ask.ok) return;
      note = ask.reason;
    }
    setBusy(p.username);
    try {
      const res = await adminApi<{ mailed?: boolean }>('/api/admin/partners', { method: 'PUT', body: JSON.stringify({ username: p.username, action: s.action, note }) });
      setNotice(res?.mailed ? t('mailed') : t('notMailed'));
      load();
    }
    catch (e) { fail(e); } finally { setBusy(''); }
  };

  return (
    <Card title={t('appTitle')}>
      <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label={t('filterAria')}>
        {PARTNER_STATUSES.map((s) => (
          <button key={s} type="button" aria-pressed={filter === s} onClick={() => setFilter(s)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${filter === s ? 'border-accent bg-accent text-black' : 'border-border text-foreground/80'}`}>
            {t(`pstatus_${s}`)} ({counts[s] ?? 0})
          </button>
        ))}
      </div>
      {notice ? <p className="mb-2 text-xs text-foreground/80" role="status">{notice}</p> : null}
      {error ? <Empty>❌ {error}</Empty> : !rows ? null : rows.length === 0 ? <Empty>{t('noApps')}</Empty> : (
        <div className="space-y-2">
          {rows.map((p) => (
            <div key={p.username} className="rounded-xl border border-border bg-input p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-foreground" dir="auto">{p.company}</span>
                <Badge tone="blue">{role(p.role)}</Badge>
                <Badge tone={PARTNER_STATUS_TONE[p.status]}>{t(`pstatus_${p.status}`)}</Badge>
                {p.listed && <Badge>{t('listed')}</Badge>}
              </div>
              <p className="mt-1 text-xs text-muted-foreground" dir="auto">@{p.username} · {COUNTRIES[p.country]?.[lang] ?? p.country} · <span dir="ltr">{p.phone}</span> · {fmtDate(p.createdAt, lang)}</p>
              <p className="mt-2 text-sm text-foreground" dir="auto">{p.about}</p>
              {p.website && <a href={p.website} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 inline-block text-xs text-accent" dir="ltr">{p.website}</a>}
              {p.note && <p className="mt-2 rounded-md bg-muted p-2 text-xs text-foreground/80">📝 {p.note}</p>}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {STEPS[p.status].map((s) => <Btn key={s.action} small kind={s.kind} disabled={busy === p.username} onClick={() => act(p, s)}>{t(s.label)}</Btn>)}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
