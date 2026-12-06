'use client';

import { useEffect, useMemo, useState } from 'react';
import { deployCommands, tokenCommands, isContractId, validAlias, validateEscrowConfig, type EscrowConfig, type SigningMode } from '@/lib/escrow-config';
import { adminApi, UnauthorizedError, Badge, Btn, Card, fmtDate, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { ESCROWP } from '@/lib/admin-panels-i18n';

type State = { config: EscrowConfig | null; revision: number; contractId: string | null; contractRevision: number; network: string | null; signingMode: SigningMode };
type Data = { state: State; history: { revision: number; kind: string; at: string; by: string; note: string }[]; networks: string[] };
type Key = keyof typeof ESCROWP & string;

// The owner's settings for the on-chain escrow contract. It saves what the owner approved, prepares the deploy commands for Pi Testnet
// and records the contract id. It never holds a key and never deploys.
export default function EscrowConfigPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(ESCROWP);
  const [data, setData] = useState<Data | null>(null);
  const [text, setText] = useState('');
  const [threshold, setThreshold] = useState('2');
  const [note, setNote] = useState('');
  const [alias, setAlias] = useState('deployer');
  const [cid, setCid] = useState('');
  const [tok, setTok] = useState('');
  const [perDeal, setPerDeal] = useState('');
  const [totalCap, setTotalCap] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState(false);

  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); };
  const apply = (d: Data) => {
    setData(d);
    if (d.state.config) { setText(d.state.config.arbiters.join('\n')); setThreshold(String(d.state.config.threshold)); }
  };
  const load = () => adminApi<Data>('/api/admin/escrow-config').then(apply).catch(fail);
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const lines = useMemo(() => text.split('\n').map((s) => s.trim()).filter(Boolean), [text]);
  const check = useMemo(() => validateEscrowConfig(lines, threshold), [lines, threshold]);
  const saved = data?.state.config ?? null;
  const dirty = !saved || JSON.stringify(saved.arbiters) !== JSON.stringify(lines) || String(saved.threshold) !== threshold.trim();
  const cmds = useMemo(() => (saved && validAlias(alias) ? deployCommands(saved, alias).join('\n') : ''), [saved, alias]);

  const tokCmds = useMemo(() => (saved && data?.state.contractId && validAlias(alias) ? (tokenCommands(saved, data.state.contractId, tok.trim(), perDeal.trim(), totalCap.trim(), alias, 'pi-testnet', undefined, data.state.signingMode) ?? []).join('\n') : ''), [saved, data, alias, tok, perDeal, totalCap]);

  const post = async (payload: Record<string, unknown>, okMsg: (d: { revision: number }) => string) => {
    setBusy(true); setMsg('');
    try {
      const res = await fetch('/api/admin/escrow-config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const d = await res.json().catch(() => ({}));
      if (res.status === 401) { onUnauthorized(); return; }
      if (!res.ok || d?.ok === false) { setMsg('❌ ' + (typeof d?.error === 'string' ? d.error : t('error'))); return; }
      setMsg(okMsg(d)); setNote(''); setCid(''); await load();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(cmds); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ }
  };

  if (!data) return <Card title={t('title')}><p className="text-sm text-muted-foreground" role="status">{msg || '…'}</p></Card>;
  const { state } = data;
  const stale = state.contractId !== null && state.contractRevision !== state.revision;
  return (
    <Card title={t('title')} right={state.contractId ? <Badge tone="gold">{t('current')}</Badge> : undefined}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>

      <label className="mb-3 block text-xs text-muted-foreground">{t('arbiters')}
        <textarea className={inputCls + ' mt-1 font-mono'} dir="ltr" rows={4} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <label className="mb-3 block text-xs text-muted-foreground">{t('threshold')}
        <input className={inputCls + ' mt-1 w-24'} dir="ltr" type="number" min={1} max={9} value={threshold} onChange={(e) => setThreshold(e.target.value)} />
      </label>
      {lines.length > 0 && (check.ok ? (
        <div className="mb-3 space-y-1 text-xs" role="status">
          <p className="text-green-300">{t('valid')}</p>
          {check.warnings.map((w) => <p key={w} className="text-yellow-300">{t(`warn_${w}` as Key)}</p>)}
        </div>
      ) : (
        <ul className="mb-3 space-y-1 text-xs text-red-300" role="status">
          {check.issues.map((i, k) => <li key={k}>{t(`issue_${i.code}` as Key, { n: i.index ?? 0 })}</li>)}
        </ul>
      ))}
      <input className={inputCls + ' mb-3'} maxLength={120} placeholder={t('note')} aria-label={t('note')} value={note} onChange={(e) => setNote(e.target.value)} />
      <Btn onClick={() => post({ action: 'config', arbiters: lines, threshold: Number(threshold), note }, (d) => t('saved', { n: d.revision }))} disabled={busy || !check.ok || !dirty}>{busy ? t('saving') : t('save')}</Btn>
      {msg && <p className="mt-3 text-xs text-foreground/80" role="status">{msg}</p>}

      <h3 className="mb-2 mt-5 text-xs font-bold text-muted-foreground">{t('commandsTitle')}</h3>
      {!saved ? <p className="text-sm text-muted-foreground">{t('needSave')}</p> : (
        <>
          <label className="mb-2 block text-xs text-muted-foreground">{t('alias')}
            <input className={inputCls + ' mt-1 w-48'} dir="ltr" autoComplete="off" value={alias} onChange={(e) => setAlias(e.target.value)} />
          </label>
          {dirty && <p className="mb-2 text-xs text-yellow-300">{t('unsavedNote')}</p>}
          {cmds && <pre className="mb-2 overflow-x-auto rounded-xl border border-border bg-input p-3 text-xs text-foreground" dir="ltr">{cmds}</pre>}
          <Btn kind="ghost" onClick={copy} disabled={!cmds}>{copied ? t('copied') : t('copy')}</Btn>
        </>
      )}

      <h3 className="mb-2 mt-5 text-xs font-bold text-muted-foreground">{t('modeTitle')}</h3>
      <div className="mb-2 space-y-2 text-xs text-foreground" role="radiogroup" aria-label={t('modeTitle')}>
        {(['single', 'distributed'] as const).map((m) => (
          <label key={m} className="flex items-start gap-2">
            <input type="radio" name="signing-mode" checked={state.signingMode === m} disabled={busy} onChange={() => post({ action: 'mode', mode: m }, () => t('modeSaved'))} />
            <span>{t(m === 'single' ? 'modeSingle' : 'modeDistributed')}</span>
          </label>
        ))}
      </div>
      {state.signingMode === 'distributed' && <p className="mb-2 text-xs text-muted-foreground">{t('modeHelpDistributed')}</p>}

      <h3 className="mb-2 mt-5 text-xs font-bold text-muted-foreground">{t('contractTitle')}</h3>
      {state.contractId ? <p className="mb-2 break-all font-mono text-xs text-foreground" dir="ltr">{state.contractId} · {state.network}</p> : <p className="mb-2 text-sm text-muted-foreground">{t('noContract')}</p>}
      {stale && <p className="mb-2 rounded-xl border border-yellow-500/40 bg-yellow-500/10 p-3 text-xs text-yellow-200" role="status">{t('stale')}</p>}
      <p className="mb-2 text-xs text-muted-foreground">{t('contractHelp')}</p>
      <div className="flex flex-wrap gap-2">
        <input className={inputCls + ' flex-1 font-mono'} dir="ltr" autoComplete="off" spellCheck={false} placeholder={t('contractId')} aria-label={t('contractId')} value={cid} onChange={(e) => setCid(e.target.value.trim())} />
        <Btn onClick={() => post({ action: 'contract', contractId: cid, network: data.networks[0] }, () => t('recorded'))} disabled={busy || !saved || dirty || !isContractId(cid)}>{t('record')}</Btn>
      </div>

      {state.contractId && saved && (
        <>
          <h3 className="mb-2 mt-5 text-xs font-bold text-muted-foreground">{t('tokenTitle')}</h3>
          <p className="mb-2 text-xs text-muted-foreground">{t('tokenHelp')}</p>
          <input className={inputCls + ' mb-2 font-mono'} dir="ltr" autoComplete="off" spellCheck={false} placeholder={t('tokenId')} aria-label={t('tokenId')} value={tok} onChange={(e) => setTok(e.target.value)} />
          <div className="mb-2 flex flex-wrap gap-2">
            <input className={inputCls + ' w-48 font-mono'} dir="ltr" inputMode="numeric" placeholder={t('perDeal')} aria-label={t('perDeal')} value={perDeal} onChange={(e) => setPerDeal(e.target.value)} />
            <input className={inputCls + ' w-48 font-mono'} dir="ltr" inputMode="numeric" placeholder={t('totalCap')} aria-label={t('totalCap')} value={totalCap} onChange={(e) => setTotalCap(e.target.value)} />
          </div>
          {tokCmds && <pre className="overflow-x-auto rounded-xl border border-border bg-input p-3 text-xs text-foreground" dir="ltr">{tokCmds}</pre>}
        </>
      )}

      <h3 className="mb-2 mt-5 text-xs font-bold text-muted-foreground">{t('historyTitle')}</h3>
      {data.history.length === 0 ? <p className="text-sm text-muted-foreground">{t('noHistory')}</p> : (
        <ul className="space-y-1.5">
          {data.history.map((h, i) => (
            <li key={i} className="rounded-xl border border-border bg-input p-2.5 text-xs text-foreground">
              r{h.revision} · {fmtDate(h.at, lang)} · {h.by} · {t(`kind_${h.kind}` as Key)}{h.note ? ' · ' + h.note : ''}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
