'use client';

import { useState } from 'react';
import { adminApi, UnauthorizedError, Badge, Btn, Card, Empty, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { WALR } from '@/lib/admin-panels-i18n';
import { ASSET_CODE, ADDRESS, blocks, fixCommand, lowPi, parseAddresses, type Row, type Summary, type Verdict } from '@/lib/wallet-ready';

type Key = keyof typeof WALR & string;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-6)}`;
const TONE: Record<Verdict, 'green' | 'gold' | 'red' | 'gray'> = { ok: 'green', issuer: 'gray', no_account: 'red', no_trustline: 'red', not_authorized: 'red', unreadable: 'gold' };

// Before a deal is made: can every payee and the fee wallet receive the token? Reads Horizon through the server. It sends nothing and holds no key.
export default function WalletReadyPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(WALR);
  const [code, setCode] = useState('');
  const [issuer, setIssuer] = useState('');
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [asset, setAsset] = useState({ code: '', issuer: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState('');

  const run = async () => {
    const { good, bad } = parseAddresses(text);
    setMsg(''); setRows(null); setSummary(null);
    if (!ASSET_CODE.test(code.trim()) || !ADDRESS.test(issuer.trim()) || good.length === 0) { setMsg(t('needAll')); return; }
    if (bad.length) { setMsg(t('badInput', { n: bad.length })); return; }
    setBusy(true);
    try {
      const d = await adminApi<{ rows: Row[]; summary: Summary }>('/api/admin/wallet-readiness', { method: 'POST', body: JSON.stringify({ code: code.trim(), issuer: issuer.trim(), addresses: good }) });
      setRows(d.rows); setSummary(d.summary); setAsset({ code: code.trim(), issuer: issuer.trim() });
    } catch (e) { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : '')); }
    finally { setBusy(false); }
  };
  const copy = async (cmd: string) => { try { await navigator.clipboard.writeText(cmd); setCopied(cmd); setTimeout(() => setCopied(''), 2000); } catch { /* clipboard blocked */ } };

  return (
    <div className="space-y-4">
      <Card title={t('title')}>
        <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <input className={inputCls} dir="ltr" maxLength={12} placeholder={t('code')} aria-label={t('code')} value={code} onChange={(e) => setCode(e.target.value)} />
          <input className={`${inputCls} sm:col-span-2`} dir="ltr" autoComplete="off" spellCheck={false} maxLength={56} placeholder={t('issuer')} aria-label={t('issuer')} value={issuer} onChange={(e) => setIssuer(e.target.value)} />
        </div>
        <textarea className={`${inputCls} mt-2 min-h-[96px] font-mono text-xs`} dir="ltr" spellCheck={false} placeholder={t('addresses')} aria-label={t('addresses')} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="mt-2"><Btn onClick={run} disabled={busy}>{busy ? t('checking') : t('check')}</Btn></div>
        {msg && <p className="mt-2 text-xs text-foreground/80" role="status">{msg}</p>}
      </Card>
      {rows && summary && (
        <>
          <p role={summary.ok ? 'status' : 'alert'} className={`rounded-xl border p-3 text-sm font-semibold ${summary.ok ? 'border-green-500/40 bg-green-500/10 text-green-100' : 'border-red-500/40 bg-red-500/10 text-red-100'}`}>
            {summary.ok ? t('allOk', { n: summary.total }) : [summary.blocking ? t('someBad', { n: summary.blocking }) : '', summary.unread ? t('someUnread', { n: summary.unread }) : ''].filter(Boolean).join(' ')}
          </p>
          {rows.length === 0 ? <Empty>{t('check')}</Empty> : (
            <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
              {rows.map((r) => {
                const cmd = fixCommand(asset.code, asset.issuer);
                return (
                  <li key={r.address} className="space-y-1 px-3 py-2.5 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={TONE[r.verdict]}>{t(`v_${r.verdict}` as Key)}</Badge>
                      <span className="font-mono text-xs" dir="ltr" title={r.address}>{short(r.address)}</span>
                      {r.balance !== '' && <span className="text-xs text-muted-foreground">{t('balance', { b: r.balance })}</span>}
                      {lowPi(r.pi) && <Badge tone="gold">{t('lowPi', { p: r.pi })}</Badge>}
                    </div>
                    {blocks(r.verdict) || r.verdict === 'issuer' ? <p className="text-xs text-muted-foreground">{t(`h_${r.verdict}` as Key)}</p> : null}
                    {r.verdict === 'no_trustline' && (
                      <div className="flex flex-wrap items-start gap-2">
                        <code className="block max-w-full break-all rounded bg-muted p-2 text-[11px]" dir="ltr">{cmd}</code>
                        <Btn small kind="ghost" onClick={() => copy(cmd)}>{copied === cmd ? t('copied') : t('copy')}</Btn>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
