'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Badge, Btn, Card, Empty, Failure, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';
import WalletBar, { useWallet } from './wallet-bar';
import { PCHAIN, WLT } from '@/lib/admin-panels-i18n';
import { formatMoney, formatNumber } from '@/lib/format';
import { signEnvelope } from '@/lib/wallet-adapter';
import { walletApi } from '@/lib/wallet-store';
import { MAX_BATCH, type Op, type UnitState } from '@/lib/project-contract';

const API = '/api/admin/project-contract';
const PAGE = 20;
type Key = keyof typeof PCHAIN & string;
type Unit = { unitId: string; price: number; currency: string; shares: number; soldOnPlatform: boolean; state: UnitState; chain: { sold: number; held: boolean; paused: boolean } | null };
type View = { wasmHash: string; contract: { contractId: string } | null; chain: { read: 'ok' | 'not_found' | 'unreachable'; admin: string; pending: string; paused: boolean } | null; units: Unit[] };
type Built = { ok: true; hash: string; xdr: string; fee: string } | { ok: false; error: string; contractError?: string | null };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// One register contract per building project: create it, add and correct units, stop one unit or all of it, hand over control.
// The server builds each transaction, this wallet signs it, and the server passes on only what it built. It holds no key.
export default function ProjectContractsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(PCHAIN);
  const { t: tw } = useLabels(WLT);
  const fb = useFeedback();
  const wallet = useWallet();
  const [projects, setProjects] = useState<{ id: string; name: Record<string, string>; units: number }[] | null>(null);
  const [projectId, setProjectId] = useState('');
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(PAGE);

  const fail = useCallback((e: unknown) => {
    if (e instanceof UnauthorizedError) return onUnauthorized();
    const m = e instanceof Error ? e.message : '';
    const key = `err_${m}`;
    fb.notify('error', key in PCHAIN ? t(key as Key) : m);
  }, [onUnauthorized, fb, t]);

  useEffect(() => {
    adminApi<{ projects: { id: string; name: Record<string, string>; units: number }[] }>('/api/admin/projects')
      .then((d) => setProjects(d.projects))
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);

  const load = useCallback(() => {
    if (!projectId) return;
    adminApi<View>(`${API}?projectId=${encodeURIComponent(projectId)}`)
      .then((d) => { setView(d); setError(''); })
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [projectId, onUnauthorized]);
  useEffect(() => { setView(null); setShown(PAGE); load(); }, [load]);

  /** Build, sign in the wallet, send, then wait for the network's answer. */
  const run = async (op: Op, what: string, extra: Record<string, unknown> = {}, danger = false) => {
    const api = walletApi();
    if (wallet.status !== 'connected' || !api) { fb.notify('error', tw('connectFirst')); return; }
    if (!(await fb.confirm({ title: t('confirm', { what }), body: t('confirmBody'), danger })).ok) return;
    setBusy(true);
    try {
      const { result } = await adminApi<{ result: Built }>(API, { method: 'POST', body: JSON.stringify({ action: 'build', op, projectId, source: wallet.address, ...extra }) });
      if (!result.ok) { if (result.error === 'refused') fb.notify('error', t('refused', { e: result.contractError ?? '?' })); else fail(new Error(result.error)); return; }
      const signed = await signEnvelope(api, result.xdr, wallet.address);
      if (!signed.ok) { fb.notify('error', tw(`e_${signed.reason}` as never)); return; }
      await adminApi(API, { method: 'POST', body: JSON.stringify({ action: 'send', xdr: signed.xdr }) });
      for (let i = 0; i < 20; i++) {
        await wait(3000);
        const s = await adminApi<{ status: string; error: string }>(`${API}?hash=${result.hash}`);
        if (s.status === 'SUCCESS') { fb.notify('ok', t('done', { what })); return; }
        if (s.status === 'FAILED' || s.status === 'ERROR') { fb.notify('error', t('failed', { e: s.error || s.status })); return; }
      }
      fb.notify('ok', t('stillWaiting'));
    } catch (e) { fail(e); } finally { setBusy(false); load(); }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 64 * 1024) { fail(new Error('bad_wasm')); return; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    await run('upload', t('opUpload'), { wasm: btoa(String.fromCharCode(...bytes)) });
  };

  const unlink = async () => {
    if (!(await fb.confirm({ title: t('unlinkAsk'), body: t('unlinkBody'), danger: true })).ok) return;
    setBusy(true);
    try { await adminApi(API, { method: 'POST', body: JSON.stringify({ action: 'unlink', projectId }) }); load(); } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const chain = view?.chain;
  const live = chain?.read === 'ok';
  const isAdmin = live && wallet.address === chain.admin;
  const missing = view?.units.filter((u) => u.state === 'missing') ?? [];
  const s = q.trim().toLowerCase();
  const list = (view?.units ?? []).filter((u) => !s || u.unitId.toLowerCase().includes(s));

  return (
    <>
      <WalletBar />
      <Card title={t('title')} right={projectId ? <Btn small kind="ghost" onClick={load} disabled={busy}>{t('refresh')}</Btn> : undefined}>
        <p className="mb-2 text-xs text-muted-foreground">{t('intro')}</p>
        {!projects && !error && <Empty>{t('loading')}</Empty>}
        {projects && (
          <select className={inputCls} aria-label={t('project')} value={projectId} disabled={busy} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">{t('project')}</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{`${p.name[lang]} (${formatNumber(p.units, lang)})`}</option>)}
          </select>
        )}
        {busy && <p className="mt-2 text-xs text-yellow-300" role="status">{t('working')}</p>}
      </Card>
      {error && <Failure message={error} retry={load} />}
      {projectId && !view && !error && <Empty>{t('loading')}</Empty>}

      {view && !view.contract && (
        <Card title={t('noContract')}>
          <p className="text-xs text-muted-foreground">{t('uploadHelp')}</p>
          <input type="file" accept=".wasm" aria-label={t('opUpload')} disabled={busy} className="mt-2 block text-xs text-muted-foreground"
            onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
          {view.wasmHash ? (
            <>
              <p className="mt-2 break-all text-xs text-muted-foreground">{t('wasmReady')} <span className="font-mono" dir="ltr">{view.wasmHash}</span></p>
              <div className="mt-2"><Btn disabled={busy} onClick={() => run('deploy', t('opDeploy'))}>{t('opDeploy')}</Btn></div>
            </>
          ) : <p className="mt-2 text-xs text-yellow-300">{t('noWasm')}</p>}
        </Card>
      )}

      {view?.contract && chain && (
        <>
          <Card title={t('contract')} right={live ? <Badge tone={chain.paused ? 'red' : 'green'}>{t(chain.paused ? 'stopped' : 'running')}</Badge> : undefined}>
            <p className="break-all font-mono text-xs text-foreground" dir="ltr">{view.contract.contractId}</p>
            {!live && <p className="mt-1 text-xs text-red-300">{t(chain.read === 'not_found' ? 'notOnChain' : 'unreachable')}</p>}
            {live && (
              <>
                <p className="mt-1 break-all text-xs text-muted-foreground">{t('admin')} <span className="font-mono" dir="ltr">{chain.admin}</span></p>
                {wallet.status === 'connected' && !isAdmin && <p className="mt-1 text-xs text-yellow-300">{t('notAdmin')}</p>}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Btn small kind={chain.paused ? 'gold' : 'danger'} disabled={busy || !isAdmin} onClick={() => run('pause', t(chain.paused ? 'opResume' : 'opStop'), { paused: !chain.paused }, !chain.paused)}>{t(chain.paused ? 'opResume' : 'opStop')}</Btn>
                  <Btn small kind="ghost" disabled={busy} onClick={() => void unlink()}>{t('unlink')}</Btn>
                </div>
                <div className="mt-3 border-t border-border pt-2">
                  {chain.pending ? (
                    <>
                      <p className="break-all text-xs text-yellow-300">{t('pending')} <span className="font-mono" dir="ltr">{chain.pending}</span></p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Btn small disabled={busy || wallet.address !== chain.pending} onClick={() => run('accept', t('opAccept'), {}, true)}>{t('opAccept')}</Btn>
                        <Btn small kind="ghost" disabled={busy || !isAdmin} onClick={() => run('cancel_admin', t('opCancel'))}>{t('opCancel')}</Btn>
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <input className={inputCls + ' max-w-md font-mono'} dir="ltr" spellCheck={false} autoComplete="off" placeholder="G…" aria-label={t('newAdmin')} value={to} onChange={(e) => setTo(e.target.value)} />
                      <Btn small kind="ghost" disabled={busy || !isAdmin || !to.trim()} onClick={() => run('propose', t('opPropose'), { address: to.trim() }, true)}>{t('opPropose')}</Btn>
                    </div>
                  )}
                </div>
              </>
            )}
          </Card>

          {live && (
            <>
              <Card title={t('units', { n: formatNumber(view.units.length, lang), m: formatNumber(missing.length, lang) })}>
                {missing.length > 0 && (
                  <Btn small disabled={busy || !isAdmin || chain.paused} onClick={() => run('register', t('opRegister', { n: Math.min(missing.length, MAX_BATCH) }), { unitIds: missing.slice(0, MAX_BATCH).map((u) => u.unitId) })}>
                    {t('opRegister', { n: Math.min(missing.length, MAX_BATCH) })}
                  </Btn>
                )}
                <input className={inputCls + ' mt-2'} placeholder={t('search')} aria-label={t('search')} value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} />
              </Card>
              {list.slice(0, shown).map((u) => (
                <div key={u.unitId} className="rounded-2xl border border-border bg-card p-3">
                  <p className="font-bold text-foreground" dir="ltr">{u.unitId}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatMoney(u.price, u.currency, lang)}
                    {u.shares > 1 && ` · ${t('sharesOf', { s: formatNumber(u.chain?.sold ?? 0, lang), t: formatNumber(u.shares, lang) })}`}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    <Badge tone={u.state === 'same' ? 'green' : u.state === 'missing' ? 'gray' : u.state === 'changed' ? 'gold' : 'red'}>{t(`st_${u.state}` as Key)}</Badge>
                    {u.chain?.paused && <Badge tone="red">{t('stopped')}</Badge>}
                    {u.chain?.held && <Badge tone="gold">{t('held')}</Badge>}
                    {u.soldOnPlatform && !u.chain?.sold && <Badge tone="blue">{t('soldOff')}</Badge>}
                    {u.state === 'changed' && <Btn small disabled={busy || !isAdmin || chain.paused} onClick={() => run('update', t('opUpdate', { u: u.unitId }), { unitIds: [u.unitId] })}>{t('opUpdateShort')}</Btn>}
                    {u.chain && (
                      <Btn small kind="ghost" disabled={busy || !isAdmin}
                        onClick={() => run('unit_pause', t(u.chain?.paused ? 'opUnitResume' : 'opUnitStop', { u: u.unitId }), { unitIds: [u.unitId], paused: !u.chain?.paused }, !u.chain?.paused)}>
                        {t(u.chain.paused ? 'opResume' : 'opStop')}
                      </Btn>
                    )}
                  </div>
                </div>
              ))}
              {list.length > shown && <div className="text-center"><Btn kind="ghost" onClick={() => setShown(shown + PAGE)}>{t('more', { n: list.length - shown })}</Btn></div>}
              {view.units.length === 0 && <Empty>{t('noUnits')}</Empty>}
            </>
          )}
        </>
      )}
    </>
  );
}
