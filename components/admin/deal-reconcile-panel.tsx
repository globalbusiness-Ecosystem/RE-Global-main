'use client';

import { useEffect, useState } from 'react';
import { FINDINGS, worst, type Finding, type DealState } from '@/lib/deal-snapshot';
import { formatUnits } from '@/lib/payout-split';
import { shortDealRef } from '@/lib/deal-id';
import { adminApi, UnauthorizedError, Badge, Btn, Card } from './admin-ui';
import { useLabels } from './admin-lang';
import ReconciliationCard from './reconciliation-card';
import { RECON, WALR } from '@/lib/admin-panels-i18n';
import type { Row as WalletRow, Summary as WalletSummary } from '@/lib/wallet-ready';

type Key = keyof typeof RECON & string;
type Row = { platformId: string; contractId: string; dealId: string; propertyTitle: string; status: string; findings: Finding[] };
type Orphan = { id: string; platformContractId: string; contractId: string; dealId: string };
type Wallets = { state: 'checked' | 'not_needed' | 'closed' | 'unreadable'; rows?: WalletRow[]; summary?: WalletSummary };
type Checked = { read: string; findings: Finding[]; snapshot: { state: DealState; price: string; deadline: number } | null; wallets?: Wallets | null };
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-6)}`;
const TONE = { bad: 'red', warn: 'gold', info: 'gray' } as const;

// Our records of the tied deals against what the chain shows. It reads only: nothing is written and nothing is sent to the chain.
export default function DealReconcilePanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(RECON);
  const { t: w } = useLabels(WALR);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [orphans, setOrphans] = useState<Orphan[]>([]);
  const [seen, setSeen] = useState<Record<string, Checked>>({});
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); };
  useEffect(() => {
    adminApi<{ rows: Row[]; orphans: Orphan[] }>('/api/admin/deal-reconcile').then((d) => { setRows(d.rows); setOrphans(d.orphans); }).catch(fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const one = async (id: string) => {
    const d = await adminApi<Checked>('/api/admin/deal-reconcile', { method: 'POST', body: JSON.stringify({ platformId: id }) });
    setSeen((s) => ({ ...s, [id]: d }));
  };
  const run = async (ids: string[]) => {
    setBusy(ids.length === 1 ? ids[0] : '*'); setMsg('');
    try { for (const id of ids) await one(id); } catch (e) { fail(e); } finally { setBusy(''); }
  };

  if (!rows) return <Card title={t('title')}><p className="text-sm text-muted-foreground" role="status">{msg || '…'}</p></Card>;
  const all = rows.map((r) => ({ r, f: seen[r.platformId]?.findings ?? r.findings }));
  const problems = all.filter((x) => worst(x.f) === 'bad' || worst(x.f) === 'warn').length + orphans.length;
  return (
    <div className="space-y-4">
    <ReconciliationCard onUnauthorized={onUnauthorized} />
    <Card title={t('title')} right={<Badge tone={problems ? 'red' : 'green'}>{t('summary', { n: rows.length, p: problems })}</Badge>}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      {msg && <p className="mb-3 text-xs text-foreground/80" role="status">{msg}</p>}
      <div className="mb-3"><Btn small onClick={() => run(rows.map((r) => r.platformId))} disabled={busy !== '' || rows.length === 0}>{busy === '*' ? t('checking') : t('checkAll')}</Btn></div>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">{t('noTies')}</p> : (
        <ul className="space-y-2">
          {all.map(({ r, f }) => {
            const c = seen[r.platformId];
            return (
              <li key={r.platformId} className="rounded-xl border border-border bg-input p-3 text-xs text-foreground">
                <div className="mb-1 flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-bold">{r.propertyTitle || r.platformId}</span>
                  <span className="font-mono text-muted-foreground" dir="ltr">{shortDealRef(r.contractId, r.dealId)}</span>
                  {c?.snapshot && <Badge tone="blue">{t(`s_${c.snapshot.state}` as Key)}</Badge>}
                  {c?.snapshot && <span className="font-mono" dir="ltr">{formatUnits(BigInt(c.snapshot.price))}</span>}
                  {!c && <Badge tone="gray">{t('unchecked')}</Badge>}
                  {c && f.length === 0 && <Badge tone="green">{t('ok')}</Badge>}
                </div>
                {f.length > 0 && (
                  <ul className="mb-1 space-y-0.5">
                    {f.map((x) => <li key={x}><Badge tone={TONE[FINDINGS[x]]}>{t(`f_${x}` as Key)}</Badge></li>)}
                  </ul>
                )}
                {c?.wallets?.state === 'checked' && c.wallets.summary && c.wallets.rows && (c.wallets.summary.ok
                  ? <p className="mb-1"><Badge tone="green">{t('w_ok')}</Badge></p>
                  : (
                    <div className="mb-1 space-y-0.5" role="alert">
                      {c.wallets.summary.blocking > 0 && <p><Badge tone="red">{t('w_bad', { n: c.wallets.summary.blocking })}</Badge></p>}
                      {c.wallets.summary.unread > 0 && <p><Badge tone="gold">{t('w_unread')}</Badge></p>}
                      {c.wallets.rows.filter((x) => x.verdict !== 'ok' && x.verdict !== 'issuer').map((x) => (
                        <p key={x.address} className="font-mono text-[11px]" dir="ltr">{short(x.address)} · {w(`v_${x.verdict}` as keyof typeof WALR & string)}</p>
                      ))}
                    </div>
                  ))}
                {c?.wallets?.state === 'unreadable' && <p className="mb-1"><Badge tone="gold">{t('w_unread')}</Badge></p>}
                {c?.wallets?.state === 'closed' && <p className="mb-1 text-muted-foreground">{t('w_closed')}</p>}
                {c?.wallets?.state === 'not_needed' && <p className="mb-1 text-muted-foreground">{t('w_na')}</p>}
                <Btn small kind="ghost" onClick={() => run([r.platformId])} disabled={busy !== ''}>{busy === r.platformId ? t('checking') : t('checkOne')}</Btn>
              </li>
            );
          })}
        </ul>
      )}
      {orphans.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-1 text-xs font-bold">{t('orphans')}</h3>
          <p className="mb-2 text-xs text-muted-foreground">{t('orphansIntro')}</p>
          <ul className="space-y-1">
            {orphans.map((o) => <li key={o.id} className="font-mono text-xs" dir="ltr">⚠️ {shortDealRef(o.contractId, o.dealId)} → {o.platformContractId}</li>)}
          </ul>
        </div>
      )}
    </Card>
    </div>
  );
}
