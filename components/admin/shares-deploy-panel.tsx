'use client';

import { useEffect, useMemo, useState } from 'react';
import { validAlias, type EscrowConfig } from '@/lib/escrow-config';
import { sharesDeployCommands, validateShares } from '@/lib/shares-config';
import { adminApi, UnauthorizedError, Btn, Card, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { SHARESDEP } from '@/lib/admin-panels-i18n';

type Key = keyof typeof SHARESDEP & string;

// Prepares the deploy commands of one property's shares contract from values the owner types here. Nothing is stored, no key is held, nothing is deployed.
export default function SharesDeployPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(SHARESDEP);
  const [cfg, setCfg] = useState<EscrowConfig | null | undefined>(undefined);
  const [f, setF] = useState({ name: '', symbol: '', country: 'EG', decimals: '7', totalSupply: '', issuer: '', tokens: '', feeBps: '100', feeTo: '', mode: 'Allowlist', maxHolderBps: '0', tradingOpensAt: '0' });
  const [alias, setAlias] = useState('deployer');
  const [copied, setCopied] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  useEffect(() => {
    adminApi<{ state: { config: EscrowConfig | null } }>('/api/admin/escrow-config').then((d) => setCfg(d.state.config)).catch((e) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setCfg(null); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tokens = useMemo(() => f.tokens.split('\n').map((s) => s.trim()).filter(Boolean), [f.tokens]);
  const started = f.name.trim() !== '' || f.totalSupply.trim() !== '' || f.issuer.trim() !== '';
  const check = useMemo(() => validateShares({ ...f, incomeTokens: tokens }), [f, tokens]);
  const cmds = useMemo(() => (check.ok && cfg && validAlias(alias) ? (sharesDeployCommands(check.params, cfg, alias) ?? []).join('\n') : ''), [check, cfg, alias]);
  const copy = async () => { try { await navigator.clipboard.writeText(cmds); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ } };

  const field = (k: keyof typeof f, label: Key, cls = 'w-full') => (
    <label className="block text-xs text-muted-foreground">{t(label)}
      <input className={inputCls + ' mt-1 ' + cls} dir="ltr" autoComplete="off" spellCheck={false} value={f[k]} onChange={set(k)} />
    </label>
  );

  if (cfg === undefined) return <Card title={t('title')}><p className="text-sm text-muted-foreground" role="status">…</p></Card>;
  return (
    <Card title={t('title')}>
      <p className="mb-2 text-xs text-muted-foreground">{t('intro')}</p>
      <p className="mb-3 text-xs text-yellow-300">{t('immutable')}</p>
      {!cfg ? <p className="text-sm text-muted-foreground">{t('needSave')}</p> : (
        <div className="space-y-3">
          {field('name', 'name')}
          <div className="grid grid-cols-2 gap-3">{field('symbol', 'symbol')}{field('country', 'country')}</div>
          <div className="grid grid-cols-2 gap-3">{field('decimals', 'decimals')}{field('totalSupply', 'supply')}</div>
          {field('issuer', 'issuer')}
          <label className="block text-xs text-muted-foreground">{t('tokens')}
            <textarea className={inputCls + ' mt-1 font-mono'} dir="ltr" rows={3} spellCheck={false} value={f.tokens} onChange={set('tokens')} />
          </label>
          <div className="grid grid-cols-2 gap-3">{field('feeBps', 'fee')}{field('feeTo', 'feeTo')}</div>
          <label className="block text-xs text-muted-foreground">{t('mode')}
            <select className={inputCls + ' mt-1 w-48'} dir="ltr" value={f.mode} onChange={set('mode')}><option>Allowlist</option><option>Open</option></select>
          </label>
          <div className="grid grid-cols-2 gap-3">{field('maxHolderBps', 'maxHolder')}{field('tradingOpensAt', 'opens')}</div>
          {started && (check.ok ? <p className="text-xs text-green-300" role="status">{t('valid')}</p> : (
            <ul className="space-y-1 text-xs text-red-300" role="status">{check.issues.map((i, k) => <li key={k}>{t(`issue_${i.code}` as Key, { n: i.index ?? 0 })}</li>)}</ul>
          ))}
          <label className="block text-xs text-muted-foreground">{t('alias')}
            <input className={inputCls + ' mt-1 w-48'} dir="ltr" autoComplete="off" value={alias} onChange={(e) => setAlias(e.target.value)} />
          </label>
          {cmds && <pre className="overflow-x-auto rounded-xl border border-border bg-input p-3 text-xs text-foreground" dir="ltr">{cmds}</pre>}
          <Btn kind="ghost" onClick={copy} disabled={!cmds}>{copied ? t('copied') : t('copy')}</Btn>
        </div>
      )}
    </Card>
  );
}
