'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Badge, Btn, Card, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { GATE } from '@/lib/admin-panels-i18n';
import { partiesFrom, type BlockEntry, type GateReason } from '@/lib/wallet-gate';

type Key = keyof typeof GATE & string;
type Verdict = { ok: true } | { ok: false; reasons: GateReason[]; blocked: string[] };
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

// The wallets this app will not help with, and a check of a deal's wallets before it goes ahead.
// The deal contract is open to every wallet and can not be changed: this list only decides what the app does. Nothing is sent to the chain.
export default function WalletGatePanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(GATE);
  const [rows, setRows] = useState<BlockEntry[] | null>(null);
  const [address, setAddress] = useState('');
  const [reason, setReason] = useState('');
  const [buyer, setBuyer] = useState('');
  const [payees, setPayees] = useState('');
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); };
  useEffect(() => {
    adminApi<{ entries: BlockEntry[] }>('/api/admin/wallet-blocklist').then((d) => setRows(d.entries)).catch(fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const post = async (payload: Record<string, unknown>) => adminApi<{ result?: string; entries?: BlockEntry[]; verdict?: Verdict }>('/api/admin/wallet-blocklist', { method: 'POST', body: JSON.stringify(payload) });
  const add = async () => {
    setBusy(true); setMsg('');
    try { const d = await post({ action: 'add', address, reason }); if (d.entries) setRows(d.entries); setMsg(t(d.result === 'same' ? 'same' : 'added')); if (d.result !== 'full') { setAddress(''); setReason(''); } }
    catch (e) { fail(e); } finally { setBusy(false); }
  };
  const remove = async (a: string) => {
    if (!window.confirm(t('confirmRemove', { a: short(a) }))) return;
    setBusy(true); setMsg('');
    try { const d = await post({ action: 'remove', address: a }); if (d.entries) setRows(d.entries); setMsg(t('removed')); }
    catch (e) { fail(e); } finally { setBusy(false); }
  };
  const check = async () => {
    setBusy(true); setMsg(''); setVerdict(null);
    try { const d = await post({ action: 'check', parties: partiesFrom(buyer, payees) }); setVerdict(d.verdict ?? null); }
    catch (e) { fail(e); } finally { setBusy(false); }
  };

  if (!rows) return <Card title={t('title')}><p className="text-sm text-muted-foreground" role="status">{msg || '…'}</p></Card>;
  return (
    <div className="space-y-4">
      <Card title={t('title')} right={<Badge tone={rows.length ? 'gold' : 'gray'}>{t('count', { n: rows.length })}</Badge>}>
        <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
        {msg && <p className="mb-3 text-xs text-foreground/80" role="status">{msg}</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          <input aria-label={t('address')} placeholder={t('address')} className={inputCls} dir="ltr" value={address} onChange={(e) => setAddress(e.target.value)} />
          <input aria-label={t('reason')} placeholder={t('reason')} className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <div className="mt-2"><Btn small onClick={add} disabled={busy || !address.trim() || reason.trim().length < 3}>{t('addBtn')}</Btn></div>
        {rows.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">{t('empty')}</p> : (
          <ul className="mt-3 space-y-2">
            {rows.map((r) => (
              <li key={r.address} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-input p-3 text-xs">
                <span><span className="font-mono" dir="ltr">{short(r.address)}</span> · {r.reason}<span className="block text-muted-foreground">{t('by', { by: r.by })} · {r.at.slice(0, 10)}</span></span>
                <Btn small kind="ghost" onClick={() => remove(r.address)} disabled={busy}>{t('remove')}</Btn>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title={t('checkTitle')}>
        <p className="mb-3 text-xs text-muted-foreground">{t('checkIntro')}</p>
        <input aria-label={t('buyer')} placeholder={t('buyer')} className={inputCls} dir="ltr" value={buyer} onChange={(e) => setBuyer(e.target.value)} />
        <textarea aria-label={t('payees')} placeholder={t('payees')} className={inputCls + ' mt-2 h-24 font-mono'} dir="ltr" value={payees} onChange={(e) => setPayees(e.target.value)} />
        <div className="mt-2"><Btn small onClick={check} disabled={busy}>{t('checkBtn')}</Btn></div>
        <div className="mt-3" role="status">
          {verdict?.ok === true && <p className="text-xs">✅ {t('okMsg')}</p>}
          {verdict?.ok === false && (
            <ul className="space-y-1">
              {verdict.reasons.map((r) => <li key={r} className="text-xs text-red-300">❌ {t(`r_${r}` as Key)}</li>)}
              {verdict.blocked.map((a) => <li key={a} className="font-mono text-xs text-red-300" dir="ltr">🚫 {short(a)}</li>)}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}
