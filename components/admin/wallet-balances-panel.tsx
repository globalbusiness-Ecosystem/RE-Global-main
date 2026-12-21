'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Badge, Btn, Card, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { useWallet } from './wallet-bar';
import { WBL } from '@/lib/admin-panels-i18n';
import { ADDRESS, MAX_ADDRESSES, shortAddress, type Known, type WalletRead } from '@/lib/wallet-balances';

const STORE = 'admin-balance-wallets';
const loadSaved = (): string[] => { try { const v = JSON.parse(localStorage.getItem(STORE) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && ADDRESS.test(x)).slice(0, MAX_ADDRESSES) : []; } catch { return []; } };
const save = (list: string[]) => { try { localStorage.setItem(STORE, JSON.stringify(list)); } catch { /* storage blocked: the list lives for this visit only */ } };

// What each wallet holds (the native coin and every token). It reads only: nothing is signed or sent, and the list of wallets you add is kept in this browser only.
export default function WalletBalancesPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(WBL);
  const me = useWallet();
  const [known, setKnown] = useState<Known[] | null>(null);
  const [extra, setExtra] = useState<string[]>([]);
  const [reads, setReads] = useState<Record<string, WalletRead>>({});
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState('');

  const fail = useCallback((e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg(t('error')); }, [onUnauthorized, t]);
  useEffect(() => { setExtra(loadSaved()); adminApi<{ known: Known[] }>('/api/admin/wallet-balances').then((d) => setKnown(d.known)).catch(fail); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const mine = me.status === 'connected' ? me.address : '';
  const labelOf = (a: string): string => (a === mine ? t('role_mine') : known?.some((k) => k.address === a) ? t('role_arbiter') : t('role_added'));
  const addresses = [...new Set([...(mine ? [mine] : []), ...(known ?? []).map((k) => k.address), ...extra])].slice(0, MAX_ADDRESSES);
  const key = addresses.join(',');

  const read = useCallback(async (list: string[]) => {
    if (list.length === 0) return;
    setBusy(true); setMsg('');
    try {
      const d = await adminApi<{ wallets: WalletRead[] }>('/api/admin/wallet-balances', { method: 'POST', body: JSON.stringify({ addresses: list }) });
      setReads(Object.fromEntries(d.wallets.map((w) => [w.address, w])));
    } catch (e) { fail(e); } finally { setBusy(false); }
  }, [fail]);
  useEffect(() => { if (known) void read(key ? key.split(',') : []); }, [known, key, read]);

  const add = () => {
    const a = text.trim();
    if (!ADDRESS.test(a)) { setMsg(t('badAddress')); return; }
    if (addresses.length >= MAX_ADDRESSES) { setMsg(t('tooMany', { n: MAX_ADDRESSES })); return; }
    const next = [...new Set([...extra, a])]; setExtra(next); save(next); setText(''); setMsg('');
  };
  const remove = (a: string) => { const next = extra.filter((x) => x !== a); setExtra(next); save(next); };
  const copy = async (a: string) => { try { await navigator.clipboard.writeText(a); setCopied(a); setTimeout(() => setCopied(''), 2000); } catch { /* clipboard blocked */ } };

  if (!known) return <Card title={t('title')}><p className="text-sm text-muted-foreground" role="status">{msg || '…'}</p></Card>;
  return (
    <Card title={t('title')} right={<Btn small kind="ghost" onClick={() => void read(addresses)} disabled={busy}>{busy ? t('refreshing') : t('refresh')}</Btn>}>
      <p className="mb-3 text-xs text-muted-foreground">{t('intro')}</p>
      <div className="mb-3 flex flex-wrap items-end gap-2 text-xs">
        <label className="block min-w-[16rem] flex-1 font-semibold">{t('addLabel')}
          <input className={inputCls + ' mt-1 font-mono'} dir="ltr" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <Btn small onClick={add} disabled={!text.trim()}>{t('add')}</Btn>
      </div>
      {msg && <p className="mb-2 text-xs text-red-500" role="alert">{msg}</p>}
      {addresses.length === 0 ? <p className="text-sm text-muted-foreground">{t('empty')}</p> : (
        <ul className="space-y-2">
          {addresses.map((a) => {
            const r = reads[a];
            const k = known.find((x) => x.address === a);
            return (
              <li key={a} className="rounded-xl border border-border bg-input p-3 text-xs text-foreground">
                <div className="mb-1 flex flex-wrap items-center gap-1.5">
                  <Badge tone={a === mine ? 'green' : 'gray'}>{labelOf(a)}</Badge>
                  <span className="font-mono text-muted-foreground" dir="ltr">{shortAddress(a)}</span>
                  <Btn small kind="ghost" onClick={() => void copy(a)}>{copied === a ? t('copied') : t('copy')}</Btn>
                  {extra.includes(a) && a !== mine && <Btn small kind="ghost" onClick={() => remove(a)}>{t('remove')}</Btn>}
                </div>
                {k && k.contracts.length > 0 && <p className="mb-1 text-muted-foreground">{t('judges')} {k.contracts.join(' · ')}</p>}
                {!r ? <p className="text-muted-foreground">…</p>
                  : r.read === 'no_account' ? <Badge tone="red">{t('noAccount')}</Badge>
                  : r.read === 'unreachable' ? <Badge tone="gray">{t('unreachable')}</Badge>
                  : (
                    <ul className="grid gap-1 sm:grid-cols-2" dir="ltr">
                      {r.balances.map((b) => (
                        <li key={b.code + b.issuer} className="flex items-baseline justify-between gap-2 rounded-lg bg-background px-2 py-1">
                          <span className="font-bold">{b.code === 'native' ? t('native') : b.code}{b.issuer && <span className="ms-1 font-mono text-[10px] font-normal text-muted-foreground">{shortAddress(b.issuer)}</span>}</span>
                          <span className="font-mono">{b.amount}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                {r && r.read === 'ok' && r.balances.length <= 1 && <p className="mt-1 text-muted-foreground">{t('piOnly')}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
