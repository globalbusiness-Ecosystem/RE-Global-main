'use client';

import { useEffect, useMemo, useState } from 'react';
import { contractChecks, kindScenarios, labKindOf, pageState, type CheckState } from '@/lib/contract-lab';
import type { DeployedContract } from '@/lib/deployed-contracts';
import type { AuditRecord, LabReport, Scenario, Status } from '@/lib/security-lab';
import { catalog, statuses } from '@/lib/security-lab';
import { adminApi, UnauthorizedError, Badge, Btn, fmtDate } from './admin-ui';
import { useLabels } from './admin-lang';
import { LABC } from '@/lib/admin-panels-i18n';
import ContractRecordCard from './contract-record-card';
import ArbiterSignCard from './arbiter-sign-card';
import WalletBar from './wallet-bar';
import TrustlineCard from './trustline-card';
import DealJourneyCard from './deal-journey-card';
import TxBuildCard from './tx-build-card';
import TxSubmitCard from './tx-submit-card';

type Row = DeployedContract & { addedAt: string; addedBy: string; updatedAt?: string; updatedBy?: string };
type Key = keyof typeof LABC & string;

const ICON: Record<CheckState, string> = { ok: '✅', warn: '⚠️', bad: '❌', unknown: '❔', na: '➖' };
const stateTone = (s: 'ready' | 'problem' | 'unproven') => (s === 'ready' ? 'green' : s === 'problem' ? 'red' : 'gold');

// One page per deployed contract: identity, signers, the code hash against what the lab tested and the auditor reviewed, the checks, and its scenarios.
// It reads only what the owner and the lab recorded. It holds no key and sends nothing.
export default function LabContractPages({ report, audit, cat, st, onUnauthorized, only }: {
  report: LabReport | null; audit: AuditRecord | null; cat: Scenario[]; st: Record<string, Status>; onUnauthorized: () => void;
  only?: string; // a contract id: show that contract's page directly (the tab of one active contract)
}) {
  const { lang, t } = useLabels(LABC);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<string | null>(only ?? null);
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    adminApi<{ contracts: Row[] }>('/api/admin/deployed-contracts').then((d) => setRows(d.contracts)).catch((e) => {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error')));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const evaluated = useMemo(() => (rows ?? []).map((r) => ({ r, c: contractChecks(r, report, audit, cat) })), [rows, report, audit, cat]);
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ } };

  if (!rows) return <p className="mb-4 text-sm text-muted-foreground" role="status">{msg || '…'}</p>;
  const sel = evaluated.find((e) => e.r.contractId === open) ?? null;

  const short = (id: string) => `${id.slice(0, 8)}…${id.slice(-6)}`;
  const hashLine = (label: Key, v: string | undefined | null) => (
    <p className="break-all"><span className="text-muted-foreground">{t(label)}: </span><span className="font-mono">{v || t('none')}</span></p>
  );

  if (sel) {
    const { r, c } = sel;
    const k = labKindOf(r.kind);
    const mine = kindScenarios(cat, r.kind);
    const passing = mine.filter((s) => st[s.id] === 'pass').length;
    const ps = pageState(c);
    return (
      <section className="mb-5 rounded-2xl border border-border p-3" aria-label={t('title')}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {!only && <Btn kind="ghost" small onClick={() => setOpen(null)}>{t('back')}</Btn>}
          <Badge tone={stateTone(ps)}>{t(`state_${ps}` as Key)}</Badge>
          <Badge tone={r.status === 'candidate' ? 'gold' : r.status === 'retired' ? 'red' : 'gray'}>{t(`status_${r.status}` as Key)}</Badge>
          <Badge tone={r.visibility === 'public' ? 'green' : 'gray'}>{t(r.visibility === 'public' ? 'vis_public' : 'vis_private')}</Badge>
        </div>
        <h3 className="mb-1 text-sm font-bold text-foreground">{r.label || t(`kind_${r.kind}` as Key)}</h3>
        <p className="mb-3 text-xs text-muted-foreground">{t('testnetNote')}</p>

        <h4 className="mb-1 text-xs font-bold text-muted-foreground">{t('identity')}</h4>
        <div className="mb-3 space-y-0.5 text-xs text-foreground" dir="ltr">
          <p className="break-all"><span className="text-muted-foreground">{t('contractId')}: </span><span className="font-mono">{r.contractId}</span></p>
          <p><span className="text-muted-foreground">{t('network')}: </span>{r.network} · {t(`kind_${r.kind}` as Key)}</p>
          <p><span className="text-muted-foreground">{t('addedAt')}: </span>{r.addedAt ? fmtDate(r.addedAt, lang) : '-'} · {r.addedBy}</p>
          {r.updatedAt && <p><span className="text-muted-foreground">{t('updatedAt')}: </span>{fmtDate(r.updatedAt, lang)}{r.updatedBy ? ' · ' + r.updatedBy : ''}</p>}
          {r.note && <p><span className="text-muted-foreground">{t('noteLabel')}: </span>{r.note}</p>}
        </div>
        <Btn kind="ghost" small onClick={() => copy(r.contractId)}>{copied ? t('copied') : t('copy')}</Btn>

        {r.kind === 'deal' && (
          <>
            <h4 className="mb-1 mt-4 text-xs font-bold text-muted-foreground">{t('signers')}</h4>
            {r.arbiters.length === 0 ? <p className="text-xs text-muted-foreground">{t('noSigners')}</p> : (
              <>
                <p className="mb-1 text-xs text-foreground">{t('signersOf', { t: r.threshold, n: r.arbiters.length })}</p>
                <ol className="space-y-0.5 text-xs" dir="ltr">
                  {r.arbiters.map((a, i) => <li key={a} className="break-all font-mono">{i + 1}. {a}</li>)}
                </ol>
              </>
            )}
          </>
        )}

        <h4 className="mb-1 mt-4 text-xs font-bold text-muted-foreground">{t('code')}</h4>
        <div className="space-y-0.5 text-xs text-foreground" dir="ltr">
          {hashLine('hashContract', r.wasmHash)}
          {k && hashLine('hashLab', report?.wasm[k])}
          {k && hashLine('hashAudit', audit?.wasm[k])}
        </div>

        <h4 className="mb-1 mt-4 text-xs font-bold text-muted-foreground">{t('checks')}</h4>
        <ul className="space-y-1 text-xs text-foreground">
          {c.checks.map((x) => <li key={x.id}>{ICON[x.state]} {t(`check_${x.id}` as Key)}</li>)}
        </ul>

        <h4 className="mb-1 mt-4 text-xs font-bold text-muted-foreground">{t('scenarios')}</h4>
        {mine.length === 0 ? <p className="text-xs text-muted-foreground">{t('scenariosNone')}</p> : (
          <>
            <p className="mb-1 text-xs text-foreground">{t('scenariosSummary', { p: passing, t: mine.length })}</p>
            <ul className="space-y-1">
              {mine.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-input p-2 text-xs text-foreground">
                  <Badge tone={st[s.id] === 'pass' ? 'green' : st[s.id] === 'fail' ? 'red' : 'gray'}>{st[s.id]}</Badge>
                  <span className="font-mono" dir="ltr">{s.id}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        <h4 className="mb-1 mt-4 text-xs font-bold text-muted-foreground">{t('publicPage')}</h4>
        {r.visibility === 'public' && r.status !== 'retired'
          ? <a className="break-all text-xs text-blue-300 underline" dir="ltr" href={`/verify/chain/${r.contractId}`} target="_blank" rel="noreferrer">{`/verify/chain/${r.contractId}`}</a>
          : <p className="text-xs text-muted-foreground">{t('notPublic')}</p>}
      </section>
    );
  }

  if (only) return <p className="text-sm text-muted-foreground" role="status">{t('empty')}</p>;
  return (
    <section className="mb-5" aria-label={t('title')}>
      <h3 className="mb-1 text-xs font-bold text-muted-foreground">{t('title')}</h3>
      <p className="mb-2 text-xs text-muted-foreground">{t('intro')}</p>
      {evaluated.length === 0 ? <p className="text-sm text-muted-foreground">{t('empty')}</p> : (
        <ul className="space-y-1.5">
          {evaluated.map(({ r, c }) => {
            const ps = pageState(c);
            return (
              <li key={r.contractId}>
                <button type="button" onClick={() => setOpen(r.contractId)} className="w-full rounded-xl border border-border bg-input p-2.5 text-start text-xs text-foreground hover:border-accent">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={stateTone(ps)}>{t(`state_${ps}` as Key)}</Badge>
                    <Badge tone="gray">{t(`kind_${r.kind}` as Key)}</Badge>
                    <Badge tone={r.status === 'candidate' ? 'gold' : r.status === 'retired' ? 'red' : 'gray'}>{t(`status_${r.status}` as Key)}</Badge>
                    {r.label && <span>{r.label}</span>}
                  </span>
                  <span className="mt-1 block font-mono" dir="ltr">{short(r.contractId)}</span>
                  <span className="mt-1 block text-muted-foreground">{t('open')}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The page of one active contract, with what the lab recorded loaded by itself (used by the contract's own tab). */
export function ContractLabPage({ contractId, onUnauthorized }: { contractId: string; onUnauthorized: () => void }) {
  const [lab, setLab] = useState<{ report: LabReport | null; audit: AuditRecord | null } | null>(null);
  const cat = useMemo(() => catalog(), []);
  useEffect(() => {
    adminApi<{ state: { report: LabReport | null; audit: AuditRecord | null } }>('/api/admin/security-lab')
      .then((d) => setLab({ report: d.state.report, audit: d.state.audit }))
      .catch((e) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setLab({ report: null, audit: null }); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const st = useMemo(() => statuses(cat, lab?.report ?? null), [cat, lab]);
  if (!lab) return <p className="text-sm text-muted-foreground" role="status">…</p>;
  return (
    <div className="space-y-4">
      <LabContractPages report={lab.report} audit={lab.audit} cat={cat} st={st} onUnauthorized={onUnauthorized} only={contractId} />
      <WalletBar />
      <TrustlineCard onUnauthorized={onUnauthorized} />
      <DealJourneyCard contractId={contractId} onUnauthorized={onUnauthorized} />
      <TxBuildCard contractId={contractId} onUnauthorized={onUnauthorized} />
      <ArbiterSignCard contractId={contractId} onUnauthorized={onUnauthorized} />
      <TxSubmitCard contractId={contractId} onUnauthorized={onUnauthorized} />
      <ContractRecordCard contractId={contractId} onUnauthorized={onUnauthorized} />
    </div>
  );
}
