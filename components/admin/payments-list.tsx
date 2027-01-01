'use client';

import { formatMoney } from '@/lib/format';
import { useEffect, useMemo, useState } from 'react';
import { downloadCsv } from '@/lib/csv-download';
import { adminApi, UnauthorizedError, Btn, Card, Stat, Empty, Badge, inputCls, fmtDate, GOLD } from './admin-ui';
import { useLabels } from './admin-lang';
import { PAYMENTS, typeLabel } from '@/lib/admin-panels-i18n';

export default function PaymentsList({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t, lang } = useLabels(PAYMENTS);
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [shown, setShown] = useState(30);

  useEffect(() => {
    adminApi<{ contracts: any[] }>('/api/admin/contracts')
      .then((d) => setRows(d.contracts))
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows || []).filter((c) => (type === 'all' || c.type === type) && (!s || [c.propertyTitle, c.buyerUsername, c.id, c.txid].some((v) => String(v || '').toLowerCase().includes(s))));
  }, [rows, q, type]);

  const total = filtered.reduce((n, c) => n + (Number(c.amount) || 0), 0);
  const types = [...new Set((rows || []).map((c) => c.type).filter(Boolean))];

  const exportCsv = () =>
    downloadCsv(
      'payments',
      ['contract_id', 'date', 'property', 'buyer', 'type', 'amount', 'currency', 'status', 'txid'],
      filtered.map((c) => [c.id, c.createdAt, c.propertyTitle, c.buyerUsername, c.type, c.amount, c.currency, c.status, c.txid]),
    );

  if (error) return <Empty>❌ {error}</Empty>;
  if (!rows) return <Empty>{t('loading')}</Empty>;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label={t('count')} value={filtered.length} />
        <Stat label={t('total')} value={formatMoney(total, 'Pi', lang)} />
        <Stat label={t('average')} value={filtered.length ? `${(total / filtered.length).toFixed(1)} π` : '—'} />
      </div>
      <Card title={t('title')} right={<Btn small kind="ghost" onClick={exportCsv} disabled={!filtered.length}>{t('export')}</Btn>}>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className={inputCls} placeholder={t('searchPh')} aria-label={t('searchAria')} value={q} onChange={(e) => { setQ(e.target.value); setShown(30); }} />
          <select aria-label={t('typeAria')} className={inputCls} value={type} onChange={(e) => { setType(e.target.value); setShown(30); }}>
            <option value="all">{t('allTypes')}</option>
            {types.map((ty) => <option key={ty} value={ty}>{typeLabel(ty, lang)}</option>)}
          </select>
        </div>
      </Card>
      {filtered.length === 0 && <Empty>{t('none')}</Empty>}
      {filtered.slice(0, shown).map((c) => (
        <div key={c.id} className="rounded-2xl border border-border bg-card p-3">
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 truncate font-bold text-foreground">{c.propertyTitle}</p>
            <span className="shrink-0 font-bold" style={{ color: GOLD }}><bdi dir="ltr">{c.amount} {c.currency}</bdi></span>
          </div>
          <p className="text-xs text-muted-foreground">@{c.buyerUsername} · {fmtDate(c.createdAt, lang)}</p>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <Badge tone="gold">{typeLabel(c.type, lang)}</Badge>
            <Badge tone={c.status === 'completed' ? 'green' : 'gray'}>{c.status}</Badge>
            <a href={'/verify/' + c.id} target="_blank" rel="noreferrer" className="text-xs text-blue-400">{t('openContract')}</a>
            {c.type === 'rent' && <Btn small kind="ghost" onClick={() => { try { navigator.clipboard.writeText(location.origin + '/verify/' + c.id); } catch { /* clipboard not available */ } }}>{t('copyOwner')}</Btn>}
          </div>
          {c.txid && <p className="mt-1 truncate text-[10px] text-muted-foreground/70" dir="ltr">tx: {c.txid}</p>}
        </div>
      ))}
      {filtered.length > shown && <div className="text-center"><Btn kind="ghost" onClick={() => setShown(shown + 30)}>{t('more', { n: filtered.length - shown })}</Btn></div>}
    </div>
  );
}
