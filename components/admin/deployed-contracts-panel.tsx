'use client';

import { useEffect, useMemo, useState } from 'react';
import { KINDS, STATUSES, validateEntry, type DeployedContract, type EntryIssue, type Kind, type Status } from '@/lib/deployed-contracts';
import { adminApi, UnauthorizedError, Badge, Btn, Card, fmtDate, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { DEPC } from '@/lib/admin-panels-i18n';

type Row = DeployedContract & { addedAt: string; addedBy: string };
type Key = keyof typeof DEPC & string;
type Current = { state: { config: { arbiters: string[]; threshold: number } | null; contractId: string | null; network: string | null } };

const tone = (s: Status) => (s === 'retired' ? 'gray' : s === 'candidate' ? 'gold' : 'blue');

// The list of contracts the owner deployed. It remembers where each contract lives and how it is set up; it holds no key and sends nothing.
export default function DeployedContractsPanel({ onUnauthorized, onChanged }: { onUnauthorized: () => void; onChanged?: () => void }) {
  const { lang, t } = useLabels(DEPC);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [kind, setKind] = useState<Kind>('deal');
  const [cid, setCid] = useState('');
  const [text, setText] = useState('');
  const [threshold, setThreshold] = useState('2');
  const [wasmHash, setWasmHash] = useState('');
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<Status>('test');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); };
  const load = () => adminApi<{ contracts: Row[] }>('/api/admin/deployed-contracts').then((d) => setRows(d.contracts)).catch(fail);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  const lines = useMemo(() => text.split('\n').map((s) => s.trim()).filter(Boolean), [text]);
  const entry = useMemo(() => ({ contractId: cid.trim(), kind, network: 'pi-testnet', status, arbiters: lines, threshold: Number(threshold), wasmHash, label, note }), [cid, kind, status, lines, threshold, wasmHash, label, note]);
  const check = useMemo(() => validateEntry(entry), [entry]);

  const post = async (payload: Record<string, unknown>, ok: string): Promise<boolean> => {
    setBusy(true); setMsg('');
    try {
      const d = await adminApi<{ contracts: Row[] }>('/api/admin/deployed-contracts', { method: 'POST', body: JSON.stringify(payload) });
      setRows(d.contracts); setMsg(ok); onChanged?.(); return true;
    } catch (e) { fail(e); return false; } finally { setBusy(false); }
  };

  const fromCurrent = async () => {
    setMsg('');
    try {
      const d = await adminApi<Current>('/api/admin/escrow-config');
      if (!d.state.contractId || !d.state.config) { setMsg(t('noCurrent')); return; }
      setKind('deal'); setCid(d.state.contractId); setText(d.state.config.arbiters.join('\n')); setThreshold(String(d.state.config.threshold));
    } catch (e) { fail(e); }
  };

  const issueText = (i: EntryIssue) => t(`issue_${i}` as Key);

  return (
    <Card title={t('title')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      {rows === null ? null : rows.length === 0 ? <p className="mb-3 text-sm text-muted-foreground">{t('empty')}</p> : (
        <ul className="mb-4 space-y-2">
          {rows.map((r) => (
            <li key={r.contractId} className="rounded-xl border border-border bg-input p-3 text-xs text-foreground">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <Badge tone={tone(r.status)}>{t(`status_${r.status}` as Key)}</Badge>
                <Badge>{t(`kind_${r.kind}` as Key)}</Badge>
                {r.kind === 'deal' && r.arbiters.length > 0 && <Badge tone={r.threshold === r.arbiters.length && r.arbiters.length > 1 ? 'red' : 'green'}>{t('signs', { k: r.threshold, n: r.arbiters.length })}</Badge>}
                <Badge tone={r.visibility === 'public' ? 'green' : 'gray'}>{t(`visibility_${r.visibility}` as Key)}</Badge>
                {r.label && <span className="font-bold">{r.label}</span>}
              </div>
              <p className="break-all font-mono" dir="ltr">{r.contractId} · {r.network}</p>
              {r.wasmHash ? <p className="break-all font-mono text-muted-foreground" dir="ltr">wasm {r.wasmHash}</p> : <p className="text-amber-300">{t('noHash')}</p>}
              {r.note && <p className="mt-1 text-muted-foreground">{r.note}</p>}
              <p className="mt-1 text-muted-foreground">{fmtDate(r.addedAt, lang)} · {r.addedBy}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Btn kind="ghost" small disabled={busy} onClick={() => post({ action: 'hash', contractId: r.contractId }, t('hashSaved'))}>{t('readHash')}</Btn>
                {r.kind === 'deal' && <Btn kind="ghost" small disabled={busy} onClick={() => post({ action: 'arbiters', contractId: r.contractId }, t('arbitersSaved'))}>{t('readArbiters')}</Btn>}
                <Btn kind="ghost" small disabled={busy} onClick={() => post({ action: 'visibility', contractId: r.contractId, visibility: r.visibility === 'public' ? 'private' : 'public' }, t('updated'))}>{r.visibility === 'public' ? t('unpublish') : t('publish')}</Btn>
                {r.status === 'retired'
                  ? <Btn kind="ghost" small disabled={busy} onClick={() => post({ action: 'status', contractId: r.contractId, status: 'test', note: '' }, t('updated'))}>{t('reopen')}</Btn>
                  : <Btn kind="ghost" small disabled={busy} onClick={() => post({ action: 'status', contractId: r.contractId, status: 'retired', note: '' }, t('updated'))}>{t('retire')}</Btn>}
              </div>
            </li>
          ))}
        </ul>
      )}

      <h3 className="mb-2 text-xs font-bold text-muted-foreground">{t('addTitle')}</h3>
      <div className="mb-2"><Btn kind="ghost" small onClick={fromCurrent}>{t('fromCurrent')}</Btn></div>
      <input className={inputCls + ' mb-2 font-mono'} dir="ltr" autoComplete="off" spellCheck={false} placeholder={t('contractId')} aria-label={t('contractId')} value={cid} onChange={(e) => setCid(e.target.value.trim())} />
      <div className="mb-2 flex flex-wrap gap-2">
        <select className={inputCls + ' w-56'} aria-label={t('kind')} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {KINDS.map((k) => <option key={k} value={k}>{t(`kind_${k}` as Key)}</option>)}
        </select>
        <select className={inputCls + ' w-44'} aria-label={t('status')} value={status} onChange={(e) => setStatus(e.target.value as Status)}>
          {STATUSES.map((s) => <option key={s} value={s}>{t(`status_${s}` as Key)}</option>)}
        </select>
      </div>
      {kind === 'deal' && (
        <>
          <textarea className={inputCls + ' mb-2 min-h-[84px] font-mono text-xs'} dir="ltr" spellCheck={false} placeholder={t('arbiters')} aria-label={t('arbiters')} value={text} onChange={(e) => setText(e.target.value)} />
          <input className={inputCls + ' mb-2 w-40'} inputMode="numeric" placeholder={t('threshold')} aria-label={t('threshold')} value={threshold} onChange={(e) => setThreshold(e.target.value)} />
        </>
      )}
      <input className={inputCls + ' mb-2 font-mono'} dir="ltr" autoComplete="off" spellCheck={false} maxLength={64} placeholder={t('wasmHash')} aria-label={t('wasmHash')} value={wasmHash} onChange={(e) => setWasmHash(e.target.value.trim())} />
      <input className={inputCls + ' mb-2'} maxLength={60} placeholder={t('label')} aria-label={t('label')} value={label} onChange={(e) => setLabel(e.target.value)} />
      <input className={inputCls + ' mb-3'} maxLength={160} placeholder={t('note')} aria-label={t('note')} value={note} onChange={(e) => setNote(e.target.value)} />
      {cid !== '' && !check.ok && <ul className="mb-2 space-y-1 text-xs text-red-300">{check.issues.map((i) => <li key={i}>{issueText(i)}</li>)}</ul>}
      {check.ok && check.warnings.length > 0 && <ul className="mb-2 space-y-1 text-xs text-yellow-200" role="status">{check.warnings.map((w) => <li key={w}>{t(`warn_${w}` as Key)}</li>)}</ul>}
      <Btn onClick={() => post({ action: 'add', entry }, t('added')).then((ok) => { if (ok) setCid(''); })} disabled={busy || !check.ok}>{t('add')}</Btn>
      {msg && <p className="mt-2 text-xs text-foreground" role="status">{msg}</p>}
    </Card>
  );
}
