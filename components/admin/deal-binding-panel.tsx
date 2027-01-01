'use client';

import { useEffect, useState } from 'react';
import type { DeployedContract } from '@/lib/deployed-contracts';
import { parseDealId, shortDealRef } from '@/lib/deal-id';
import { verifyChainPath } from '@/lib/onchain-link';
import { adminApi, UnauthorizedError, Badge, Btn, Card } from './admin-ui';
import { useLabels } from './admin-lang';
import { DEALB } from '@/lib/admin-panels-i18n';
import type { BindingCheck } from '@/lib/deal-binding-check';

type Row = { id: string; propertyTitle: string; type: string; status: string; amount: number; currency: string; contractId: string; dealId: string };
const short = (id: string) => `${id.slice(0, 6)}…${id.slice(-4)}`;

// The tie between a platform contract and its deal on the chain. The number is the one the deal contract gave the deal; a tie is written once.
// The server checks on the chain that the deal exists. This screen holds no key and sends nothing to the chain.
export default function DealBindingPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(DEALB);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [deals, setDeals] = useState<DeployedContract[]>([]);
  const [pickC, setPickC] = useState<Record<string, string>>({});
  const [pickD, setPickD] = useState<Record<string, string>>({});
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); };
  useEffect(() => {
    adminApi<{ rows: Row[] }>('/api/admin/deal-binding').then((d) => setRows(d.rows)).catch(fail);
    adminApi<{ contracts: DeployedContract[] }>('/api/admin/deployed-contracts').then((d) => setDeals(d.contracts.filter((c) => c.kind === 'deal' && c.status !== 'retired'))).catch(fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ask = (platformId: string, contractId: string, dealId: string) =>
    adminApi<{ check: BindingCheck }>('/api/admin/deal-binding', { method: 'POST', body: JSON.stringify({ action: 'check', platformId, contractId, dealId }) }).then((d) => d.check);
  const differences = (c: BindingCheck) => [
    '❌ ' + t('mismatch'),
    ...c.problems.map((p) => '• ' + t(`p_${p}`)),
    t('facts', { buyer: c.facts.buyer || '—', payer: c.facts.payer || '—', amount: c.facts.amount || '—', paid: c.facts.paid || '—', state: c.facts.state || '—' }),
  ].join('\n');

  // A tie made before these checks existed can be compared too; nothing is changed.
  const verifyTie = async (r: Row) => {
    setBusy(r.id); setMsg('');
    try {
      const c = await ask(r.id, r.contractId, r.dealId);
      setMsg(c.problems.length ? `${r.propertyTitle || r.id}\n${differences(c)}` : `✅ ${r.propertyTitle || r.id}: ${t('matches')}`);
    } catch (e) { fail(e); } finally { setBusy(''); }
  };

  const bind = async (r: Row) => {
    const contractId = pickC[r.id] ?? deals[0]?.contractId ?? '';
    const dealId = parseDealId(pickD[r.id]);
    if (!contractId || !dealId) { setMsg(t('badInput')); return; }
    setBusy(r.id); setMsg('');
    try {
      const c = await ask(r.id, contractId, dealId);
      if (c.problems.length) { setMsg(differences(c)); return; }
      if (!window.confirm(`${t('facts', { ...c.facts })}\n${t('confirm', { id: shortDealRef(contractId, dealId) })}`)) return;
      const d = await adminApi<{ rows: Row[] }>('/api/admin/deal-binding', { method: 'POST', body: JSON.stringify({ platformId: r.id, contractId, dealId }) });
      setRows(d.rows); setMsg(t('bound'));
    } catch (e) { fail(e); } finally { setBusy(''); }
  };

  if (!rows) return <Card title={t('title')}><p className="text-sm text-muted-foreground" role="status">{msg || '…'}</p></Card>;
  const tied = rows.filter((r) => r.dealId).length;
  const shown = rows.filter((r) => !onlyOpen || !r.dealId);
  return (
    <Card title={t('title')} right={<Badge tone="gray">{t('summary', { n: tied, t: rows.length })}</Badge>}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      <div className="mb-3 flex gap-1.5">
        <Btn kind={onlyOpen ? 'gold' : 'ghost'} onClick={() => setOnlyOpen(true)}>{t('filterOpen')}</Btn>
        <Btn kind={onlyOpen ? 'ghost' : 'gold'} onClick={() => setOnlyOpen(false)}>{t('filterAll')}</Btn>
      </div>
      {msg && <p className="mb-3 whitespace-pre-line break-all text-xs text-foreground/80" role="status">{msg}</p>}
      {shown.length === 0 ? <p className="text-sm text-muted-foreground">{t('empty')}</p> : (
        <ul className="space-y-2">
          {shown.map((r) => (
            <li key={r.id} className="rounded-xl border border-border bg-input p-3 text-xs text-foreground">
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-bold">{r.propertyTitle || r.id}</span>
                <Badge tone="gray">{r.type}</Badge><Badge tone="gray">{r.status}</Badge>
                <span className="text-muted-foreground" dir="ltr">{r.amount} {r.currency}</span>
              </div>
              {r.dealId ? (
                <p>
                  <span aria-hidden>🔒 </span>{t('tiedTo')}: <span className="font-mono" dir="ltr">{shortDealRef(r.contractId, r.dealId)}</span>
                  {' · '}<a className="underline" href={verifyChainPath(r.contractId, r.dealId)} target="_blank" rel="noreferrer">{t('verify')}</a>
                  <span className="mt-1 block text-muted-foreground" dir="ltr">{short(r.contractId)} · #{r.dealId}</span>
                  <Btn kind="ghost" small onClick={() => verifyTie(r)} disabled={busy === r.id}>{t('compare')}</Btn>
                </p>
              ) : deals.length === 0 ? <p className="text-muted-foreground">{t('noDeals')}</p> : (
                <div className="flex flex-wrap items-center gap-2">
                  <select aria-label={t('contract')} className="rounded-lg border border-border bg-background px-2 py-1" dir="ltr" value={pickC[r.id] ?? deals[0].contractId} onChange={(e) => setPickC({ ...pickC, [r.id]: e.target.value })}>
                    {deals.map((c) => <option key={c.contractId} value={c.contractId}>{(c.label ? c.label + ' · ' : '') + short(c.contractId)}</option>)}
                  </select>
                  <input aria-label={t('dealNo')} placeholder={t('dealNo')} inputMode="numeric" className="w-28 rounded-lg border border-border bg-background px-2 py-1" dir="ltr" value={pickD[r.id] ?? ''} onChange={(e) => setPickD({ ...pickD, [r.id]: e.target.value })} />
                  <Btn small onClick={() => bind(r)} disabled={busy === r.id || !parseDealId(pickD[r.id])}>{t('bind')}</Btn>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
