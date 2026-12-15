'use client';

import { useEffect, useMemo, useState } from 'react';
import { auditCovers, catalog, statuses, validateAudit, validateScenario, verdict, type AuditRecord, type LabReport, type Scenario } from '@/lib/security-lab';
import { adminApi, UnauthorizedError, Badge, Btn, Card, fmtDate, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { LABP } from '@/lib/admin-panels-i18n';
import LabContractPages from './lab-contract-pages';
import LabOverview from './lab-overview';
import { filterScenarios, fmtNum, shortHash } from '@/lib/lab-overview';

type Data = { state: { report: LabReport | null; receivedAt: string | null; audit: AuditRecord | null }; history: { at: string; kind: string; detail: string }[]; reportConfigured: boolean };
type Key = keyof typeof LABP & string;

const TEMPLATE = JSON.stringify({
  id: 'esc-my-scenario', contract: 'escrow', severity: 'high', title: 'Describe what must always be true',
  steps: [{ do: 'create' }, { do: 'fund' }, { do: 'assert_solvent' }],
}, null, 2);

const tone = (st: string) => (st === 'pass' ? 'green' : st === 'fail' ? 'red' : 'gray');

// Shows what the security lab last proved, drafts new scenarios and records the external audit. It runs nothing and holds no key.
export default function SecurityLabPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(LABP);
  const [data, setData] = useState<Data | null>(null);
  const [contract, setContract] = useState('all');
  const [status, setStatus] = useState('all');
  const [sevF, setSevF] = useState('all');
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const [aud, setAud] = useState({ auditor: '', reference: '', auditedAt: '', escrow: '', shares: '', deal: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); };
  const load = () => adminApi<Data>('/api/admin/security-lab').then(setData).catch(fail);
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const cat = useMemo(() => catalog(), []);
  const report = data?.state.report ?? null;
  const st = useMemo(() => statuses(cat, report), [cat, report]);
  const v = useMemo(() => verdict(cat, report), [cat, report]);
  const shown = useMemo(() => filterScenarios(cat, st, { contract, status, severity: sevF, q }), [cat, st, contract, status, sevF, q]);

  const parsed = useMemo(() => {
    if (!draft.trim()) return null;
    try { return validateScenario(JSON.parse(draft), cat.map((s) => s.id)); } catch { return 'json' as const; }
  }, [draft, cat]);
  const auditCheck = useMemo(() => validateAudit({ auditor: aud.auditor, reference: aud.reference, auditedAt: aud.auditedAt, wasm: { escrow: aud.escrow.trim(), shares: aud.shares.trim(), deal: aud.deal.trim() }, note: aud.note }), [aud]);

  const copy = async () => { try { await navigator.clipboard.writeText(draft); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ } };
  const saveAudit = async () => {
    setBusy(true); setMsg('');
    try {
      const res = await fetch('/api/admin/security-lab', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'audit', auditor: aud.auditor, reference: aud.reference, auditedAt: aud.auditedAt, wasm: { escrow: aud.escrow.trim(), shares: aud.shares.trim(), deal: aud.deal.trim() }, note: aud.note }) });
      const d = await res.json().catch(() => ({}));
      if (res.status === 401) { onUnauthorized(); return; }
      if (!res.ok || d?.ok === false) { setMsg('❌ ' + (typeof d?.error === 'string' ? d.error : t('error'))); return; }
      setMsg(t('auditSaved')); await load();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  if (!data) return <Card title={t('title')}><p className="text-sm text-muted-foreground" role="status">{msg || '…'}</p></Card>;
  const audit = data.state.audit;
  const covered = auditCovers(audit, report);
  const stateTone = v.state === 'passing' ? 'green' : v.state === 'never' ? 'gray' : 'red';
  return (
    <Card title={t('title')} right={<Badge tone={stateTone}>{t(`state_${v.state}` as Key)}</Badge>}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      {!data.reportConfigured && <p className="mb-3 rounded-xl border border-yellow-500/40 bg-yellow-500/10 p-3 text-xs text-yellow-200" role="status">{t('notConfigured')}</p>}

      <p className="mb-1 text-sm text-foreground">{t('summary', { p: v.passing, t: v.total, cp: v.criticalPassing, ct: v.criticalTotal })}</p>
      {report && (
        <div className="mb-3 space-y-0.5 text-xs text-muted-foreground" dir="ltr">
          <p>{t('lastReport', { when: data.state.receivedAt ? fmtDate(data.state.receivedAt, lang) : '-' })}</p>
          <p>{t('commit')}: <span className="font-mono">{report.commit.slice(0, 12)}</span></p>
          <p>{t('wasmEscrow')}: <span className="font-mono" title={report.wasm.escrow}>{shortHash(report.wasm.escrow)}</span></p>
          <p>{t('wasmShares')}: <span className="font-mono" title={report.wasm.shares}>{shortHash(report.wasm.shares)}</span></p>
          <p>{t('wasmDeal')}: <span className="font-mono" title={report.wasm.deal}>{shortHash(report.wasm.deal)}</span></p>
        </div>
      )}

      <LabOverview cat={cat} st={st} />
      <LabContractPages report={report} audit={data.state.audit} cat={cat} st={st} onUnauthorized={onUnauthorized} />

      <div className="mb-2 flex flex-wrap gap-1.5">
        {['all', 'escrow', 'shares', 'deal'].map((c) => (
          <Btn key={c} kind={contract === c ? 'gold' : 'ghost'} onClick={() => setContract(c)}>{c === 'all' ? t('all') : t(`contract_${c}` as Key)}</Btn>
        ))}
      </div>
      <div className="mb-2 grid gap-2 sm:grid-cols-3">
        <label className="text-xs text-muted-foreground">{t('filterStatus')}
          <select className={inputCls + ' mt-1'} value={status} onChange={(e) => setStatus(e.target.value)}>
            {['all', 'pass', 'fail', 'missing'].map((k) => <option key={k} value={k}>{k === 'all' ? t('all') : t(`st_${k}` as Key)}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">{t('filterSeverity')}
          <select className={inputCls + ' mt-1'} value={sevF} onChange={(e) => setSevF(e.target.value)}>
            {['all', 'critical', 'high', 'medium', 'low'].map((k) => <option key={k} value={k}>{k === 'all' ? t('all') : t(`sev_${k}` as Key)}</option>)}
          </select>
        </label>
        <input className={inputCls + ' self-end'} dir="ltr" maxLength={80} placeholder={t('searchPlaceholder')} aria-label={t('searchPlaceholder')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="mb-2 text-xs text-muted-foreground tabular-nums" role="status">{t('shownCount', { n: fmtNum(shown.length, lang), t: fmtNum(cat.length, lang) })}</p>
      {shown.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">{t('noMatch')}</p>}
      <ul className="space-y-1.5">
        {shown.map((s: Scenario) => (
          <li key={s.id} className="rounded-xl border border-border bg-input p-2.5 text-xs text-foreground">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={tone(st[s.id])}>{t(`st_${st[s.id]}` as Key)}</Badge>
              <Badge tone={s.severity === 'critical' ? 'red' : 'gray'}>{t(`sev_${s.severity}` as Key)}</Badge>
              <span className="font-mono" dir="ltr">{s.id}</span>
            </div>
            <p className="mt-1" dir="ltr">{s.title}</p>
            {st[s.id] === 'fail' && <p className="mt-1 text-red-300" dir="ltr">{report?.results.find((r) => r.id === s.id)?.message}</p>}
            <details className="mt-1">
              <summary className="cursor-pointer text-muted-foreground">{t('showSteps')} ({s.steps.length})</summary>
              <pre className="mt-1 overflow-x-auto text-[11px]" dir="ltr">{JSON.stringify(s, null, 2)}</pre>
            </details>
          </li>
        ))}
      </ul>

      <h3 className="mb-2 mt-5 text-xs font-bold text-muted-foreground">{t('editorTitle')}</h3>
      <p className="mb-2 text-xs text-muted-foreground">{t('editorHelp')}</p>
      <textarea className={inputCls + ' mb-2 font-mono'} dir="ltr" rows={8} spellCheck={false} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={t('editorTitle')} />
      {parsed === 'json' && <p className="mb-2 text-xs text-red-300" role="status">{t('notJson')}</p>}
      {parsed && parsed !== 'json' && (parsed.ok
        ? <p className="mb-2 text-xs text-green-300" role="status">{t('editorValid', { file: `contracts/scenarios/${parsed.value.contract}.json` })}</p>
        : <ul className="mb-2 space-y-1 text-xs text-red-300" role="status">{parsed.issues.map((i, k) => <li key={k}>{t(`issue_${i.code}` as Key, { n: i.n ?? 0 })}</li>)}</ul>)}
      <div className="flex gap-2">
        <Btn kind="ghost" onClick={() => setDraft(TEMPLATE)}>{t('template')}</Btn>
        <Btn kind="ghost" onClick={copy} disabled={!draft.trim()}>{copied ? t('copied') : t('copy')}</Btn>
      </div>

      <h3 className="mb-2 mt-5 text-xs font-bold text-muted-foreground">{t('auditTitle')}</h3>
      <p className="mb-2 text-xs text-muted-foreground">{t('auditHelp')}</p>
      {audit ? (
        <div className="mb-3 rounded-xl border border-border bg-input p-2.5 text-xs text-foreground" dir="ltr">
          <p>{audit.auditor} · {audit.reference} · {audit.auditedAt}</p>
          <p className="break-all font-mono">{audit.wasm.escrow}</p>
          <p className="break-all font-mono">{audit.wasm.shares}</p>
          <p className="break-all font-mono">{audit.wasm.deal}</p>
        </div>
      ) : <p className="mb-3 text-sm text-muted-foreground">{t('auditNone')}</p>}
      {audit && (covered ? <p className="mb-3 text-xs text-green-300" role="status">{t('auditCovers')}</p> : <p className="mb-3 rounded-xl border border-yellow-500/40 bg-yellow-500/10 p-3 text-xs text-yellow-200" role="status">{t('auditStale')}</p>)}
      <div className="grid gap-2 sm:grid-cols-2">
        <input className={inputCls} maxLength={80} placeholder={t('auditAuditor')} aria-label={t('auditAuditor')} value={aud.auditor} onChange={(e) => setAud({ ...aud, auditor: e.target.value })} />
        <input className={inputCls} dir="ltr" maxLength={200} placeholder={t('auditReference')} aria-label={t('auditReference')} value={aud.reference} onChange={(e) => setAud({ ...aud, reference: e.target.value })} />
        <input className={inputCls} dir="ltr" type="date" aria-label={t('auditDate')} value={aud.auditedAt} onChange={(e) => setAud({ ...aud, auditedAt: e.target.value })} />
        <input className={inputCls} maxLength={200} placeholder={t('auditNote')} aria-label={t('auditNote')} value={aud.note} onChange={(e) => setAud({ ...aud, note: e.target.value })} />
        <input className={inputCls + ' font-mono'} dir="ltr" spellCheck={false} placeholder={t('wasmEscrow')} aria-label={t('wasmEscrow')} value={aud.escrow} onChange={(e) => setAud({ ...aud, escrow: e.target.value.trim() })} />
        <input className={inputCls + ' font-mono'} dir="ltr" spellCheck={false} placeholder={t('wasmShares')} aria-label={t('wasmShares')} value={aud.shares} onChange={(e) => setAud({ ...aud, shares: e.target.value.trim() })} />
        <input className={inputCls + ' font-mono'} dir="ltr" spellCheck={false} placeholder={t('wasmDeal')} aria-label={t('wasmDeal')} value={aud.deal} onChange={(e) => setAud({ ...aud, deal: e.target.value.trim() })} />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Btn kind="ghost" onClick={() => report && setAud({ ...aud, escrow: report.wasm.escrow, shares: report.wasm.shares, deal: report.wasm.deal })} disabled={!report}>{t('auditUseReport')}</Btn>
        <Btn onClick={saveAudit} disabled={busy || !auditCheck.ok}>{t('auditSave')}</Btn>
      </div>
      {!auditCheck.ok && (aud.auditor || aud.reference || aud.escrow || aud.shares || aud.deal || aud.auditedAt) && (
        <ul className="mt-2 space-y-1 text-xs text-red-300" role="status">{auditCheck.issues.map((i, k) => <li key={k}>{t(`issue_${i.code}` as Key)}</li>)}</ul>
      )}
      {msg && <p className="mt-3 text-xs text-foreground/80" role="status">{msg}</p>}

      <h3 className="mb-2 mt-5 text-xs font-bold text-muted-foreground">{t('historyTitle')}</h3>
      {data.history.length === 0 ? <p className="text-sm text-muted-foreground">{t('noHistory')}</p> : (
        <ul className="space-y-1.5">
          {data.history.map((h, i) => (
            <li key={i} className="rounded-xl border border-border bg-input p-2.5 text-xs text-foreground">{fmtDate(h.at, lang)} · {t(`kind_${h.kind}` as Key)} · {h.detail}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}
