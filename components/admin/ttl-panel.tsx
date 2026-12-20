'use client';

import { useEffect, useState } from 'react';
import { DEFAULT_DAYS, WARN_DAYS, URGENT_DAYS, extendAllCommand, extendCommand, worstLevel, type TtlLevel } from '@/lib/ttl';
import { validAlias } from '@/lib/escrow-config';
import { adminApi, UnauthorizedError, Badge, Btn, Card, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { TTLP } from '@/lib/admin-panels-i18n';
import TtlExtendButton from './ttl-extend-button';

type Key = keyof typeof TTLP & string;
type Row = { contractId: string; kind: string; label: string };
type Part = { days: number; level: TtlLevel } | null;
type Checked = { read: 'ok' | 'not_found' | 'unreachable'; wasmHash: string | null; instance: Part; code: Part };
const TONE = { ok: 'green', soon: 'gold', urgent: 'red', expired: 'red' } as const;
const short = (id: string) => `${id.slice(0, 6)}…${id.slice(-4)}`;

// How long each contract's settings and code will live on the chain. It reads only. Extending is a command you run on your own computer with your own key.
export default function TtlPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(TTLP);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [seen, setSeen] = useState<Record<string, Checked>>({});
  const [alias, setAlias] = useState('deployer');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('error'))); };
  useEffect(() => {
    adminApi<{ rows: Row[] }>('/api/admin/ttl').then((d) => setRows(d.rows)).catch(fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (ids: string[]) => {
    setBusy(ids.length === 1 ? ids[0] : '*'); setMsg('');
    try {
      for (const id of ids) {
        const d = await adminApi<Checked>('/api/admin/ttl', { method: 'POST', body: JSON.stringify({ contractId: id }) });
        setSeen((s) => ({ ...s, [id]: d }));
      }
    } catch (e) { fail(e); } finally { setBusy(''); }
  };

  if (!rows) return <Card title={t('title')}><p className="text-sm text-muted-foreground" role="status">{msg || '…'}</p></Card>;
  const levels = Object.values(seen).flatMap((c) => [c.instance?.level, c.code?.level, c.read === 'not_found' ? 'expired' : undefined].filter((x): x is TtlLevel => !!x));
  const worst = worstLevel(levels);
  // every contract that is not checked yet or that needs it (an archived one cannot be extended, it must be restored first), in one command
  const allIds = rows.filter((r) => { const c = seen[r.contractId]; return !c || (c.read !== 'not_found' && (c.read === 'unreachable' || [c.instance?.level, c.code?.level].some((l) => l && l !== 'ok'))); }).map((r) => r.contractId);
  const allCmd = extendAllCommand({ contractIds: allIds, days: DEFAULT_DAYS, alias, send: false });
  const partView = (label: string, p: Part) => (p ? <span className="inline-flex items-center gap-1">{label}: <Badge tone={TONE[p.level]}>{t('daysLeft', { n: p.days })}</Badge></span> : null);
  return (
    <Card title={t('title')} right={levels.length ? <Badge tone={TONE[worst]}>{t(`l_${worst}` as Key)}</Badge> : undefined}>
      <p className="mb-2 text-xs text-muted-foreground">{t('intro', { warn: WARN_DAYS, urgent: URGENT_DAYS })}</p>
      <p className="mb-3 text-xs text-muted-foreground">{t('how')}</p>
      {msg && <p className="mb-3 text-xs text-foreground/80" role="status">{msg}</p>}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Btn small onClick={() => run(rows.map((r) => r.contractId))} disabled={busy !== '' || rows.length === 0}>{busy === '*' ? t('checking') : t('checkAll')}</Btn>
        <label className="flex items-center gap-1 text-xs">{t('alias')}
          <input className={inputCls + ' w-32 py-1'} dir="ltr" value={alias} onChange={(e) => setAlias(e.target.value)} />
        </label>
      </div>
      {!validAlias(alias) && <p className="mb-2 text-xs text-red-300">❌ {t('badAlias')}</p>}
      {allCmd && (
        <div className="mb-3 rounded-xl border border-border bg-input p-3 text-xs text-foreground">
          <p className="mb-1 font-bold">{t('runAll', { n: allIds.length })}</p>
          <code className="block overflow-x-auto rounded-lg bg-background p-2 font-mono text-[11px]" dir="ltr">{allCmd}</code>
          <p className="mt-1 text-muted-foreground">{t('runAllHint')}</p>
        </div>
      )}
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">{t('empty')}</p> : (
        <ul className="space-y-2">
          {rows.map((r) => {
            const c = seen[r.contractId];
            const needs = c && (c.read === 'not_found' || [c.instance?.level, c.code?.level].some((l) => l && l !== 'ok'));
            const cmd = c && needs ? extendCommand({ contractId: r.contractId, wasmHash: c.wasmHash, days: DEFAULT_DAYS, alias, send: false }) : null;
            return (
              <li key={r.contractId} className="rounded-xl border border-border bg-input p-3 text-xs text-foreground">
                <div className="mb-1 flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-bold">{r.label || short(r.contractId)}</span>
                  <Badge tone="gray">{r.kind}</Badge>
                  <span className="font-mono text-muted-foreground" dir="ltr">{short(r.contractId)}</span>
                </div>
                {!c ? <Badge tone="gray">{t('unchecked')}</Badge>
                  : c.read === 'unreachable' ? <Badge tone="gray">{t('unreachable')}</Badge>
                  : c.read === 'not_found' ? <Badge tone="red">{t('archived')}</Badge>
                  : <div className="flex flex-wrap gap-3">{partView(t('instance'), c.instance)}{partView(t('code'), c.code)}</div>}
                {cmd && (
                  <div className="mt-2">
                    <p className="mb-1 text-muted-foreground">{t('runIt')}</p>
                    <code className="block overflow-x-auto rounded-lg bg-background p-2 font-mono text-[11px]" dir="ltr">{cmd}</code>
                    <p className="mt-1 text-muted-foreground">{t('thenSend')}</p>
                  </div>
                )}
                {c && c.read === 'ok' && <TtlExtendButton contractId={r.contractId} onUnauthorized={onUnauthorized} onDone={() => void run([r.contractId])} />}
                <div className="mt-2"><Btn small kind="ghost" onClick={() => run([r.contractId])} disabled={busy !== ''}>{busy === r.contractId ? t('checking') : t('checkOne')}</Btn></div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
