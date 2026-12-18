'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, fmtDate } from './admin-ui';
import { useLabels } from './admin-lang';
import { CREC } from '@/lib/admin-panels-i18n';
import { dealsCsv, recordFilename, recordJson, type ContractRecord } from '@/lib/contract-record';
import { downloadFile } from '@/lib/file-download';
import { fmtNum } from '@/lib/lab-overview';

type Saved = { id: string; savedAt: string; by: string; deals: number; open: number; locked: string };

// The record of one contract: save a dated snapshot of its data and its deals, and download any snapshot (or the current state) as JSON or CSV.
// It only reads the network and our own saved snapshots. It holds no key and sends nothing to the chain.
export default function ContractRecordCard({ contractId, onUnauthorized }: { contractId: string; onUnauthorized: () => void }) {
  const { lang, t } = useLabels(CREC);
  const [rows, setRows] = useState<Saved[] | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  const fail = useCallback((e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); }, [onUnauthorized, t]);
  const load = useCallback(() => {
    adminApi<{ rows: Saved[] }>(`/api/admin/contract-record?contractId=${contractId}&saved=1`).then((d) => setRows(d.rows)).catch((e) => { fail(e); setRows([]); });
  }, [contractId, fail]);
  useEffect(() => { load(); }, [load]);

  const give = (rec: ContractRecord, what: 'json' | 'csv') => {
    const base = recordFilename(rec.contract.contractId, rec.savedAt);
    if (what === 'json') downloadFile(`${base}.json`, recordJson(rec), 'application/json');
    else downloadFile(`${base}-deals.csv`, dealsCsv(rec.deals), 'text/csv');
    if (rec.dealsRead === 'unreachable' || rec.chain.read === 'unreachable') setMsg(t('unreadable'));
    else if (rec.dealsTruncated) setMsg(t('truncated'));
  };
  const fetchRecord = async (id: string | null): Promise<ContractRecord | null> => {
    const d = await adminApi<{ record: ContractRecord | null }>(id ? `/api/admin/contract-record?id=${id}` : `/api/admin/contract-record?contractId=${contractId}`);
    return d.record;
  };
  const download = async (key: string, id: string | null, what: 'json' | 'csv') => {
    setBusy(key); setMsg('');
    try { const rec = await fetchRecord(id); if (rec) give(rec, what); } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const save = async () => {
    setBusy('save'); setMsg('');
    try {
      const d = await adminApi<{ id: string; record: ContractRecord }>('/api/admin/contract-record', { method: 'POST', body: JSON.stringify({ contractId }) });
      setMsg(t('saved', { n: fmtNum(d.record.totals.count, lang) })); load();
    } catch (e) { fail(e); } finally { setBusy(''); }
  };

  return (
    <Card title={t('title')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      <div className="flex flex-wrap gap-2">
        <Btn onClick={save} disabled={busy !== ''}>{busy === 'save' ? t('saving') : t('save')}</Btn>
        <Btn kind="ghost" onClick={() => download('live-json', null, 'json')} disabled={busy !== ''}>{busy === 'live-json' ? t('working') : t('liveJson')}</Btn>
        <Btn kind="ghost" onClick={() => download('live-csv', null, 'csv')} disabled={busy !== ''}>{busy === 'live-csv' ? t('working') : t('liveCsv')}</Btn>
      </div>
      {msg && <p className="mt-2 text-xs text-foreground/80" role="status">{msg}</p>}
      <h3 className="mb-1 mt-4 text-xs font-bold text-muted-foreground">{t('history')}</h3>
      {!rows ? <p className="text-xs text-muted-foreground" role="status">…</p> : rows.length === 0 ? <p className="text-xs text-muted-foreground">{t('none')}</p> : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-xs">
              <span className="font-semibold tabular-nums">{fmtDate(r.savedAt, lang)}</span>
              <span className="text-muted-foreground">{t('line', { d: fmtNum(r.deals, lang), o: fmtNum(r.open, lang) })}</span>
              {r.by && <span className="text-muted-foreground">{t('by', { a: r.by })}</span>}
              <span className="ms-auto flex gap-1.5">
                <Btn small kind="ghost" onClick={() => download(`${r.id}-json`, r.id, 'json')} disabled={busy !== ''}>{t('dlJson')}</Btn>
                <Btn small kind="ghost" onClick={() => download(`${r.id}-csv`, r.id, 'csv')} disabled={busy !== ''}>{t('dlCsv')}</Btn>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
