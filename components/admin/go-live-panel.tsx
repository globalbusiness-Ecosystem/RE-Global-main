'use client';

import { useEffect, useMemo, useState } from 'react';
import { catalog } from '@/lib/security-lab';
import type { AuditRecord, LabReport } from '@/lib/security-lab';
import type { DeployedContract } from '@/lib/deployed-contracts';
import type { PathProperty } from '@/lib/property-path';
import type { DrillEntry } from '@/lib/drill';
import { chainTargets, readiness, summarize, type ItemState } from '@/lib/go-live';
import { formatNumber } from '@/lib/format';
import type { Settings } from '@/lib/instance-state';
import type { TtlFact } from '@/lib/ttl';
import { adminApi, UnauthorizedError, Badge, Card } from './admin-ui';
import { useLabels } from './admin-lang';
import { GOLIVE } from '@/lib/admin-panels-i18n';

type Key = keyof typeof GOLIVE & string;
const ICON: Record<ItemState, string> = { ok: '✅', bad: '❌', warn: '⚠️', na: '➖' };

// "Can we go live?": every condition in one list, each with what to do when it is not met. It only reads (contracts, lab, properties).
export default function GoLivePanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(GOLIVE);
  const cat = useMemo(() => catalog(), []);
  const [contracts, setContracts] = useState<DeployedContract[] | null>(null);
  const [lab, setLab] = useState<{ report: LabReport | null; audit: AuditRecord | null; reportConfigured: boolean } | null>(null);
  const [facts, setFacts] = useState<{ properties: PathProperty[]; links: Record<string, string> } | null>(null);
  const [drills, setDrills] = useState<DrillEntry[] | null | undefined>(undefined); // undefined: still loading, null: could not be read
  const [chain, setChain] = useState<Record<string, Settings | null> | undefined>(undefined); // what the network says; undefined: still loading
  const [code, setCode] = useState<Record<string, string | null>>({}); // the code each of those contracts runs
  const [ttl, setTtl] = useState<Record<string, TtlFact | null> | undefined>(undefined); // how long each contract's storage lives; undefined: still loading
  const [err, setErr] = useState('');

  useEffect(() => {
    const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setErr(e instanceof Error ? e.message : t('error')); };
    adminApi<{ contracts: DeployedContract[] }>('/api/admin/deployed-contracts').then((d) => setContracts(d.contracts)).catch(fail);
    adminApi<{ state: { report: LabReport | null; audit: AuditRecord | null }; reportConfigured: boolean }>('/api/admin/security-lab')
      .then((d) => setLab({ report: d.state.report, audit: d.state.audit, reportConfigured: d.reportConfigured })).catch(fail);
    adminApi<{ properties: PathProperty[]; links: Record<string, string> }>('/api/admin/property-path').then(setFacts).catch(fail);
    adminApi<{ entries: DrillEntry[] }>('/api/admin/emergency-drill').then((d) => setDrills(d.entries)).catch((e) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setDrills(null); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Once the contract list is here, read each public deal contract from the network (read only; a contract that can not be read is simply missing from the answer).
  useEffect(() => {
    if (!contracts) return;
    const targets = chainTargets(contracts);
    if (targets.length === 0) { setChain({}); return; }
    let stale = false;
    Promise.all(targets.map((c) => adminApi<{ settings: Settings | null; wasmHash: string | null }>(`/api/admin/contract-settings?contractId=${c.contractId}`)
      .then((d) => [c.contractId, d.settings, d.wasmHash] as const)
      .catch((e) => { if (e instanceof UnauthorizedError) onUnauthorized(); return [c.contractId, null, null] as const; })))
      .then((rows) => { if (!stale) { setCode(Object.fromEntries(rows.map(([id, , h]) => [id, h]))); setChain(Object.fromEntries(rows.map(([id, s]) => [id, s]))); } });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contracts]);

  // The same for the storage of each live deal or shares contract (read only; one that can not be read is simply missing from the answer).
  useEffect(() => {
    if (!contracts) return;
    const holders = contracts.filter((c) => c.status !== 'retired' && (c.kind === 'deal' || c.kind === 'shares'));
    if (holders.length === 0) { setTtl({}); return; }
    let stale = false;
    Promise.all(holders.map((c) => adminApi<TtlFact>(`/api/admin/ttl?contractId=${c.contractId}`)
      .then((d) => [c.contractId, { read: d.read, instance: d.instance, code: d.code }] as const)
      .catch((e) => { if (e instanceof UnauthorizedError) onUnauthorized(); return [c.contractId, null] as const; })))
      .then((rows) => { if (!stale) setTtl(Object.fromEntries(rows)); });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contracts]);

  const r = useMemo(() => (contracts && lab && facts && drills !== undefined && chain !== undefined && ttl !== undefined
    ? readiness({ reportConfigured: lab.reportConfigured, report: lab.report, audit: lab.audit, cat, contracts, properties: facts.properties, links: facts.links, drills, chain, code, ttl, now: Date.now() })
    : null), [contracts, lab, facts, drills, chain, code, ttl, cat]);

  if (!r) return <Card title={t('title')}><p className="text-sm text-muted-foreground" role="status">{err ? '❌ ' + err : '…'}</p></Card>;
  const missing = r.items.filter((x) => x.state === 'bad').length;
  const sm = summarize(r.items);
  const pct = sm.total ? Math.round((sm.ok / sm.total) * 100) : 0;
  return (
    <Card title={t('title')} right={<Badge tone={r.ready ? 'green' : 'red'}>{r.ready ? t('verdictOk') : t('verdictNo', { n: missing })}</Badge>}>
      <div className="mb-4 rounded-xl border border-border bg-input p-3" aria-live="polite">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-bold">{t('sum_progress', { n: formatNumber(sm.ok, lang, 0), of: formatNumber(sm.total, lang, 0) })}</span>
          <span dir="ltr">{formatNumber(pct, lang, 0)}%</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-background" role="progressbar" aria-valuemin={0} aria-valuemax={sm.total} aria-valuenow={sm.ok}>
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
        </div>
        {sm.next ? (
          <div className="mt-3 text-xs">
            <p className="font-bold text-amber-300">{t('sum_next')}: {t(`i_${sm.next.id}` as Key)}</p>
            <p className="mt-1 text-muted-foreground">{t(`h_${sm.next.id}` as Key)}</p>
            {sm.next.which && sm.next.which.length > 0 && <p className="mt-1 break-all font-mono text-[11px] text-amber-300" dir="ltr">{t('which')} {sm.next.which.join(' · ')}</p>}
          </div>
        ) : <p className="mt-3 text-xs text-emerald-300">{t('sum_done')}</p>}
      </div>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      <ul className="space-y-2">
        {r.items.map((x) => (
          <li key={x.id} className="rounded-xl border border-border bg-input p-3 text-xs text-foreground">
            <div className="flex flex-wrap items-center gap-1.5">
              <span aria-hidden>{ICON[x.state]}</span>
              <span className="text-sm font-bold">{t(`i_${x.id}` as Key)}</span>
              {x.of !== undefined && x.state !== 'na' && <Badge tone="gray">{x.n}/{x.of}</Badge>}
              <span className="sr-only"> — {t(`s_${x.state}` as Key)}</span>
            </div>
            {(x.state === 'bad' || x.state === 'warn') && <p className="mt-1 text-muted-foreground">{t(`h_${x.id}` as Key)}</p>}
            {(x.state === 'bad' || x.state === 'warn') && x.which && x.which.length > 0 && <p className="mt-1 break-all font-mono text-[11px] text-amber-300" dir="ltr">{t('which')} {x.which.join(' · ')}</p>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
