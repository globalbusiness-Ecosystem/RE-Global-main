'use client';

import { useEffect, useMemo, useState } from 'react';
import { ACTIONS, actionsFor, effectKeys, emergencyCommands, needsToken, type Action } from '@/lib/emergency';
import { reviewArbiters } from '@/lib/arbiter-review';
import { isContractId, validAlias, type SigningMode } from '@/lib/escrow-config';
import { capsCheck } from '@/lib/token-state';
import { fmtEta, shortAddr, watchNotes } from '@/lib/queue-watch';
import type { Settings } from '@/lib/instance-state';
import type { DeployedContract } from '@/lib/deployed-contracts';
import { adminApi, UnauthorizedError, Badge, Btn, Card, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { EMRG } from '@/lib/admin-panels-i18n';
import EmergencyDrill from './emergency-drill';

type Key = keyof typeof EMRG & string;
const short = (id: string) => `${id.slice(0, 6)}…${id.slice(-4)}`;

// The emergency stop of a deployed contract: it builds the commands, the arbiters sign them on their own devices. Nothing is sent from here.
export default function EmergencyPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(EMRG);
  const [rows, setRows] = useState<DeployedContract[] | null>(null);
  const [cid, setCid] = useState('');
  const [action, setAction] = useState<Action>('pause');
  const [token, setToken] = useState('');
  const [perDeal, setPerDeal] = useState('');
  const [total, setTotal] = useState('');
  const [alias, setAlias] = useState('deployer');
  const [mode, setMode] = useState<SigningMode>('distributed');
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState('');
  const [picked, setPicked] = useState<{ cid: string; set: string[] } | null>(null);
  const [cfg, setCfg] = useState<{ cid: string; read: string; now: number; settings: Settings | null } | null>(null);
  const [tok, setTok] = useState<{ key: string; read: string; listed: boolean; perDeal: string | null; total: string | null; paused: boolean | null; now: number; queued: { perDeal: string; total: string; eta: number } | null } | null>(null);
  const [live, setLive] = useState<{ cid: string; read: string; paused: boolean | null } | 'checking' | null>(null);

  useEffect(() => {
    adminApi<{ contracts: DeployedContract[] }>('/api/admin/deployed-contracts').then((d) => setRows(d.contracts))
      .catch((e) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const eligible = useMemo(() => (rows ?? []).filter((r) => (r.kind === 'deal' || r.kind === 'shares') && r.status !== 'retired' && r.arbiters.length > 0), [rows]);
  const row = eligible.find((r) => r.contractId === cid) ?? eligible[0];
  const kind = row?.kind === 'shares' ? 'shares' : 'deal';
  const act: Action = actionsFor(kind).includes(action) ? action : 'pause';
  const signers = row ? (picked && picked.cid === row.contractId ? picked.set : row.arbiters.slice(0, row.threshold)) : [];
  const toggle = (a: string) => { if (row) setPicked({ cid: row.contractId, set: signers.includes(a) ? signers.filter((x) => x !== a) : [...signers, a] }); };
  const cmds = useMemo(() => (row ? emergencyCommands({ action: act, kind, cfg: { arbiters: row.arbiters, threshold: row.threshold }, signers, contractId: row.contractId, token: token.trim(), perDeal: perDeal.trim(), total: total.trim(), alias, mode })?.join('\n') ?? '' : ''), [row, act, kind, token, perDeal, total, alias, mode, signers]);
  const findings = useMemo(() => (row ? reviewArbiters([row]).filter((f) => f.id !== 'shared_signer') : []), [row]);
  const fx = effectKeys(act, kind);
  const rowId = row?.contractId ?? '';

  const check = async (id: string) => {
    setLive('checking');
    try {
      const d = await adminApi<{ read: string; paused: boolean | null }>('/api/admin/contract-paused', { method: 'POST', body: JSON.stringify({ contractId: id }) });
      setLive({ cid: id, read: d.read, paused: d.paused });
    } catch (e) { if (e instanceof UnauthorizedError) onUnauthorized(); else setLive({ cid: id, read: 'unreachable', paused: null }); }
  };
  useEffect(() => { if (rowId) void check(rowId); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [rowId]);
  const shown = live && live !== 'checking' && live.cid === rowId ? live : null; // null while reading
  const known = shown && shown.read === 'ok' && shown.paused !== null ? shown.paused : null;
  const stateKey: Key = !shown ? 'st_checking' : shown.read === 'not_found' ? 'st_not_found' : known === null ? 'st_unknown' : known ? 'st_paused' : 'st_running';
  useEffect(() => {
    if (!rowId) return;
    let stale = false;
    adminApi<{ read: string; now: number; settings: Settings | null }>('/api/admin/contract-settings', { method: 'POST', body: JSON.stringify({ contractId: rowId }) })
      .then((d) => { if (!stale) setCfg({ cid: rowId, read: d.read, now: d.now, settings: d.settings }); })
      .catch((e) => { if (e instanceof UnauthorizedError) onUnauthorized(); else if (!stale) setCfg({ cid: rowId, read: 'unreachable', now: 0, settings: null }); });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowId]);
  const shownCfg = cfg && cfg.cid === rowId ? cfg : null;
  const notes = shownCfg && shownCfg.settings && row ? watchNotes(shownCfg.settings, { arbiters: row.arbiters, threshold: row.threshold }, shownCfg.now) : [];
  const tokenId = token.trim();
  const tokenOn = kind === 'deal' && needsToken(act) && isContractId(tokenId);
  const tokKey = tokenOn ? `${rowId}|${tokenId}` : '';
  useEffect(() => {
    if (!tokKey) return;
    let stale = false;
    adminApi<{ read: string; listed: boolean; perDeal: string | null; total: string | null; paused: boolean | null; now: number; queued: { perDeal: string; total: string; eta: number } | null }>('/api/admin/token-state', { method: 'POST', body: JSON.stringify({ contractId: rowId, token: tokenId }) })
      .then((d) => { if (!stale) setTok({ key: tokKey, read: d.read, listed: d.listed, perDeal: d.perDeal, total: d.total, paused: d.paused, now: d.now, queued: d.queued }); })
      .catch((e) => { if (e instanceof UnauthorizedError) onUnauthorized(); else if (!stale) setTok({ key: tokKey, read: 'unreachable', listed: false, perDeal: null, total: null, paused: null, now: 0, queued: null }); });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokKey]);
  const shownTok = tok && tok.key === tokKey ? tok : null;
  // undefined: not read (yet, or the network did not answer). null: the contract does not list the token. Otherwise its caps and switch.
  const info = shownTok && shownTok.read === 'ok' ? (shownTok.listed && shownTok.perDeal && shownTok.total && shownTok.paused !== null ? { perDeal: BigInt(shownTok.perDeal), total: BigInt(shownTok.total), paused: shownTok.paused } : null) : undefined;
  const tokNote: Key[] = [];
  if (tokenOn && info !== undefined) {
    if (info === null) tokNote.push('tk_not_listed');
    else {
      if (act === 'pause_token' && info.paused) tokNote.push('tk_already_paused');
      if (act === 'resume_token' && !info.paused) tokNote.push('tk_already_running');
      if (act === 'lower_caps') { const c = capsCheck(info, perDeal.trim(), total.trim()); if (c) tokNote.push(`cc_${c}` as Key); }
    }
  }
  const sameState: Key | null = known === null ? null : act === 'pause' && known ? 'st_already_paused' : act === 'resume' && !known ? 'st_already_running' : null;

  const copy = async () => { try { await navigator.clipboard.writeText(cmds); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ } };

  if (!rows) return <Card title={t('title')}><p className="text-sm text-muted-foreground" role="status">{msg || '…'}</p></Card>;
  if (!row) return <Card title={t('title')}><p className="text-sm text-muted-foreground">{t('noContracts')}</p></Card>;
  return (
    <Card title={t('title')} right={<Badge tone="gold">{t('quorum', { k: row.threshold, n: row.arbiters.length })}</Badge>}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      {findings.length > 0 && (
        <ul className="mb-3 space-y-1.5">
          {findings.map((f) => <li key={f.id} className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-2 text-xs">⚠️ {t(`r_${f.id}` as Key)}</li>)}
        </ul>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs">{t('contract')}
          <select className={inputCls} value={row.contractId} onChange={(e) => setCid(e.target.value)}>
            {eligible.map((r) => <option key={r.contractId} value={r.contractId}>{(r.label || r.kind) + ' · ' + short(r.contractId)}</option>)}
          </select>
        </label>
        <label className="text-xs">{t('action')}
          <select className={inputCls} value={act} onChange={(e) => setAction(e.target.value as Action)}>
            {ACTIONS.filter((a) => actionsFor(kind).includes(a)).map((a) => <option key={a} value={a}>{t(`a_${a}` as Key)}</option>)}
          </select>
        </label>
        {needsToken(act) && (
          <label className="text-xs sm:col-span-2">{t('token')}
            <input className={inputCls} dir="ltr" value={token} onChange={(e) => setToken(e.target.value)} />
          </label>
        )}
        {act === 'lower_caps' && (
          <>
            <label className="text-xs">{t('perDeal')}<input className={inputCls} dir="ltr" inputMode="numeric" value={perDeal} onChange={(e) => setPerDeal(e.target.value)} /></label>
            <label className="text-xs">{t('total')}<input className={inputCls} dir="ltr" inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value)} /></label>
          </>
        )}
        <label className="text-xs">{t('alias')}<input className={inputCls} dir="ltr" value={alias} onChange={(e) => setAlias(e.target.value)} /></label>
        <label className="text-xs">{t('mode')}
          <select className={inputCls} value={mode} onChange={(e) => setMode(e.target.value as SigningMode)}>
            <option value="distributed">{t('m_distributed')}</option>
            <option value="single">{t('m_single')}</option>
          </select>
        </label>
      </div>
      {!validAlias(alias) && <p className="mt-2 text-xs text-red-300">❌ {t('badAlias')}</p>}
      <div className="mt-3 rounded-xl border border-border bg-input p-3 text-xs">
        <p className="font-semibold">{t('sg_title')}</p>
        <p className="text-muted-foreground">{t('sg_hint', { k: row.threshold })}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {row.arbiters.map((a) => (
            <label key={a} className="flex items-center gap-1.5 rounded-lg border border-border px-2 py-1" dir="ltr">
              <input type="checkbox" checked={signers.includes(a)} onChange={() => toggle(a)} />
              <span className="font-mono">{shortAddr(a)}</span>
            </label>
          ))}
        </div>
        {signers.length !== row.threshold && <p className="mt-1 text-amber-300">⚠️ {t('sg_count', { k: row.threshold, n: signers.length })}</p>}
      </div>
      <div className="mt-3 space-y-1 rounded-xl border border-border bg-input p-3 text-xs" role="status">
        <p className="text-muted-foreground">{t('cfg_title')}</p>
        {!shownCfg ? <p>{t('st_checking')}</p> : !shownCfg.settings ? <p>{t(shownCfg.read === 'not_found' ? 'st_not_found' : 'st_unknown')}</p> : (
          <>
            {shownCfg.settings.arbiters && shownCfg.settings.threshold !== null && <p>{t('cfg_live', { k: shownCfg.settings.threshold, n: shownCfg.settings.arbiters.length })}</p>}
            {!shownCfg.settings.queued && <p className="text-muted-foreground">{t('w_none')}</p>}
          </>
        )}
        {notes.map((n) => <p key={n.id} className="text-amber-300">⚠️ {t(`w_${n.id}` as Key, n.vars)}</p>)}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-input p-3 text-xs" role="status">
        <span className="text-muted-foreground">{t('state')}:</span>
        <Badge tone={known === null ? 'gold' : known ? 'red' : 'green'}>{t(stateKey)}</Badge>
        <Btn small kind="ghost" onClick={() => void check(rowId)}>{t('refresh')}</Btn>
      </div>
      {sameState && <p className="mt-2 text-xs text-amber-300">ℹ️ {t(sameState)}</p>}
      {tokenOn && (
        <div className="mt-3 space-y-1 rounded-xl border border-border bg-input p-3 text-xs" role="status">
          <p className="text-muted-foreground">{t('tk_title')}</p>
          {!shownTok ? <p>{t('st_checking')}</p> : shownTok.read !== 'ok' ? <p>{t('st_unknown')}</p> : info ? (
            <p>{t('tk_caps', { p: String(info.perDeal), t: String(info.total) })} · <Badge tone={info.paused ? 'red' : 'green'}>{t(info.paused ? 'st_paused' : 'st_running')}</Badge></p>
          ) : null}
          {shownTok && shownTok.read === 'ok' && shownTok.queued && <p className="text-amber-300">⚠️ {t(shownTok.queued.eta <= shownTok.now ? 'tq_ready' : 'tq_waiting', { when: fmtEta(shownTok.queued.eta), p: shownTok.queued.perDeal, t: shownTok.queued.total })}</p>}
          {tokNote.map((k) => <p key={k} className={k === 'cc_ok' ? 'text-green-300' : 'text-amber-300'}>{k === 'cc_ok' ? '✓' : 'ℹ️'} {t(k)}</p>)}
        </div>
      )}
      <div className="mt-3 space-y-1 rounded-xl border border-border bg-input p-3 text-xs">
        <p>{t(fx.does as Key)}</p>
        {fx.keeps && <p className="text-muted-foreground">{t(fx.keeps as Key)}</p>}
      </div>
      {cmds ? (
        <div className="mt-3">
          <code className="block overflow-x-auto whitespace-pre rounded-lg bg-background p-2 font-mono text-[11px]" dir="ltr">{cmds}</code>
          <div className="mt-2"><Btn small kind="ghost" onClick={copy}>{copied ? t('copied') : t('copy')}</Btn></div>
        </div>
      ) : <p className="mt-3 text-xs text-muted-foreground">{t('fill')}</p>}
      <p className="mt-3 text-xs text-muted-foreground">{t('drill')}</p>
      <EmergencyDrill contractId={rowId} onUnauthorized={onUnauthorized} />
    </Card>
  );
}
