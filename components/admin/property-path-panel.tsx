'use client';

import { useEffect, useMemo, useState } from 'react';
import { contractChecks, pageState } from '@/lib/contract-lab';
import { catalog } from '@/lib/security-lab';
import type { AuditRecord, LabReport } from '@/lib/security-lab';
import type { DeployedContract } from '@/lib/deployed-contracts';
import { STAGES, expectedKind, propertyPath, type LabState, type PathProperty, type StageState } from '@/lib/property-path';
import { adminApi, UnauthorizedError, Badge, Btn, Card } from './admin-ui';
import { useLabels } from './admin-lang';
import { PATHP } from '@/lib/admin-panels-i18n';

type Key = keyof typeof PATHP & string;
type Facts = { properties: PathProperty[]; owners: string[]; links: Record<string, string> };

const ICON: Record<StageState, string> = { done: '✅', todo: '⬜', bad: '❌', wait: '➖' };
const short = (id: string) => `${id.slice(0, 6)}…${id.slice(-4)}`;

// The road of every property, from "the host added it" to "people use it". It reads what the owner and the lab recorded and only ever
// writes one thing: which listed contract a property is tied to. It holds no key and sends nothing to the chain.
export default function PropertyPathPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(PATHP);
  const [facts, setFacts] = useState<Facts | null>(null);
  const [contracts, setContracts] = useState<DeployedContract[]>([]);
  const [lab, setLab] = useState<{ report: LabReport | null; audit: AuditRecord | null }>({ report: null, audit: null });
  const [onlyAction, setOnlyAction] = useState(false);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const cat = useMemo(() => catalog(), []);

  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); };
  useEffect(() => {
    adminApi<Facts>('/api/admin/property-path').then(setFacts).catch(fail);
    adminApi<{ contracts: DeployedContract[] }>('/api/admin/deployed-contracts').then((d) => setContracts(d.contracts)).catch(fail);
    adminApi<{ state: { report: LabReport | null; audit: AuditRecord | null } }>('/api/admin/security-lab').then((d) => setLab({ report: d.state.report, audit: d.state.audit })).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = useMemo(() => {
    if (!facts) return [];
    return facts.properties.map((p) => {
      const linked = facts.links[p.id] ?? null;
      const entry = linked ? contracts.find((c) => c.contractId === linked) ?? null : null;
      const labState: LabState | null = entry ? pageState(contractChecks(entry, lab.report, lab.audit, cat)) : null;
      const path = propertyPath({ property: p, hasOwner: facts.owners.includes(p.id), linkedContractId: linked, contract: entry, lab: labState });
      return { p, linked, path };
    });
  }, [facts, contracts, lab, cat]);

  const shown = rows.filter((r) => !onlyAction || r.path.current !== 'complete');
  const finished = rows.filter((r) => r.path.current === 'complete').length;

  const save = async (propertyId: string, contractId: string | null) => {
    setBusy(propertyId); setMsg('');
    try {
      const d = await adminApi<{ links: Record<string, string> }>('/api/admin/property-path', { method: 'POST', body: JSON.stringify({ propertyId, contractId }) });
      setFacts((f) => (f ? { ...f, links: d.links } : f));
      setMsg(t(contractId ? 'linkSaved' : 'linkRemoved'));
    } catch (e) { fail(e); } finally { setBusy(''); }
  };

  if (!facts) return <Card title={t('title')}><p className="text-sm text-muted-foreground" role="status">{msg || '…'}</p></Card>;
  return (
    <Card title={t('title')} right={<Badge tone="gray">{t('summary', { n: finished, t: rows.length })}</Badge>}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      <div className="mb-3 flex gap-1.5">
        <Btn kind={onlyAction ? 'ghost' : 'gold'} onClick={() => setOnlyAction(false)}>{t('filterAll')}</Btn>
        <Btn kind={onlyAction ? 'gold' : 'ghost'} onClick={() => setOnlyAction(true)}>{t('filterAction')}</Btn>
      </div>
      {msg && <p className="mb-3 text-xs text-foreground/80" role="status">{msg}</p>}
      {shown.length === 0 ? <p className="text-sm text-muted-foreground">{t('empty')}</p> : (
        <ul className="space-y-2">
          {shown.map(({ p, linked, path }) => {
            const need = expectedKind(p.type);
            const options = contracts.filter((c) => c.kind === need && c.status !== 'retired');
            const cur = pick[p.id] ?? linked ?? '';
            const nextStage = path.stages.find((s) => s.state !== 'done');
            return (
              <li key={p.id} className="rounded-xl border border-border bg-input p-3 text-xs text-foreground">
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-bold">{p.title || p.id}</span>
                  <Badge tone="gray">{p.type}</Badge>
                  <Badge tone="gray">{p.status}</Badge>
                  {path.blocked && <Badge tone="red">{t('st_bad')}</Badge>}
                </div>
                <ol className="mb-2 flex flex-wrap gap-1.5">
                  {STAGES.map((id) => {
                    const s = path.stages.find((x) => x.id === id)!;
                    return (
                      <li key={id} className="rounded-lg border border-border px-2 py-1" title={t(`st_${s.state}` as Key)}>
                        <span aria-hidden>{ICON[s.state]}</span> {t(`stage_${id}` as Key)}<span className="sr-only"> — {t(`st_${s.state}` as Key)}</span>
                      </li>
                    );
                  })}
                </ol>
                <p className="mb-2">
                  <span className="text-muted-foreground">{t('next')}: </span>
                  {nextStage?.reason ? t(`reason_${nextStage.reason}` as Key) : nextStage ? t(`stage_${nextStage.id}` as Key) : t('complete')}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-muted-foreground" htmlFor={`pp-${p.id}`}>{t('linkLabel')} ({t(need === 'shares' ? 'needShares' : 'needDeal')})</label>
                  {options.length === 0 && !linked ? <span className="text-muted-foreground">{t('noContracts')}</span> : (
                    <>
                      <select id={`pp-${p.id}`} className="rounded-lg border border-border bg-background px-2 py-1" dir="ltr" value={cur} onChange={(e) => setPick({ ...pick, [p.id]: e.target.value })}>
                        <option value="">{t('linkNone')}</option>
                        {linked && !options.some((c) => c.contractId === linked) && <option value={linked}>{short(linked)}</option>}
                        {options.map((c) => <option key={c.contractId} value={c.contractId}>{(c.label ? c.label + ' · ' : '') + short(c.contractId)}</option>)}
                      </select>
                      <Btn small onClick={() => save(p.id, cur || null)} disabled={busy === p.id || cur === (linked ?? '')}>{t('linkSave')}</Btn>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
