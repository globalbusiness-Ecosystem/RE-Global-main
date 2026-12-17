'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Badge, Empty, fmtDate, GOLD, Failure, Loading } from './admin-ui';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';
import { CARD_ORDERS } from '@/lib/admin-panels-i18n';

type Order = { id: string; uid: string; propertyId: string | null; amountMinor: number; currency: string; status: string; providerId: string | null; createdAt: string | null; handedOverAt: string | null; note: string };

const TONE = { paid: 'green', pending: 'gold', failed: 'red', refunded: 'blue' } as const;
type Key = keyof typeof CARD_ORDERS;
const isKey = (k: string): k is Key => k in CARD_ORDERS;

// What a short code from the blockchain step, the account check or the registry check means for the admin.
// Each one is the name of a text in the dictionary; a code that is not there is shown as it is.
const ANCHOR_HELP = (code: string): string => code.replace(':', '_');
const CHECK_HELP = (code: string): string => `check_${code}`;
const REGISTRY_HELP = (code: string): string => `reg_${code}`;

// Orders paid by card. Paid ones wait for the admin to hand the property over, then get marked as handed over.
export default function CardOrdersPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t, lang } = useLabels(CARD_ORDERS);
  const fb = useFeedback();
  const say = (key: string, raw: string): string => (isKey(key) ? t(key) : raw);
  const [rows, setRows] = useState<Order[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(() => {
    adminApi<{ orders: Order[] }>('/api/admin/card-orders')
      .then((d) => setRows(d.orders))
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(() => { load(); }, [load]);

  const handOver = async (id: string) => {
    const ask = await fb.confirm({ title: t('handOverBtn'), body: t('confirmHandOver'), confirmLabel: t('handOverBtn'), reasonLabel: t('notePrompt') });
    if (!ask.ok) return;
    const note = ask.reason;
    setBusy(id);
    try {
      await adminApi('/api/admin/card-orders', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, note }) });
      load();
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message);
    } finally { setBusy(''); }
  };

  const check = async () => {
    setBusy('check');
    try {
      const r = await adminApi<{ code: string; publicKey?: string; balance?: number; registry?: string }>('/api/admin/contracts/check');
      setNotice(`${say(CHECK_HELP(r.code), r.code)}${r.publicKey ? t('account', { key: r.publicKey }) : ''}${typeof r.balance === 'number' ? t('balance', { n: r.balance }) : ''}${r.registry ? ` | ${say(REGISTRY_HELP(r.registry), r.registry)}` : ''}`);
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message);
    } finally { setBusy(''); }
  };

  const anchor = async () => {
    setBusy('anchor');
    try {
      const r = await adminApi<{ created: number; createdFailed: number; anchored: number; recorded: number; failed: number; total: number; errors?: string[]; keysRepaired?: number }>('/api/admin/contracts/anchor', { method: 'POST' });
      const head = r.keysRepaired ? t('repaired', { n: r.keysRepaired }) : '';
      const failPart = r.failed ? t('anchorFailedPart', { n: r.failed, why: (r.errors ?? []).map((e) => say(ANCHOR_HELP(e), e)).join(' / ') || t('retryLater') }) : '';
      let body: string;
      if (r.created > 0 || r.createdFailed > 0) {
        body = t('createdLine', { n: r.created, fail: r.createdFailed ? t('createdFailedPart', { n: r.createdFailed }) : '' }) + (r.total === 0 ? '' : t('anchoredLine', { a: r.anchored, rec: r.recorded }));
      } else if (r.total === 0) {
        body = t('allAnchored');
      } else {
        body = t('anchoredSummary', { a: r.anchored, rec: r.recorded, total: r.total, fail: failPart });
      }
      setNotice(head + body);
    } catch (e) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setError((e as Error).message);
    } finally { setBusy(''); }
  };

  if (error) return <Failure message={error} retry={() => { setError(''); load(); }} />;
  if (!rows) return <Loading />;
  if (rows.length === 0) return <Empty>{t('none')}</Empty>;
  const waiting = rows.filter((r) => r.status === 'paid' && !r.handedOverAt);
  const sorted = [...waiting, ...rows.filter((r) => !waiting.includes(r))];
  return (
    <Card title={t('title', { n: waiting.length })}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Btn onClick={anchor} disabled={busy === 'anchor'}>{t('anchorBtn')}</Btn>
        <Btn onClick={check} disabled={busy === 'check'}>{t('checkBtn')}</Btn>
        {notice ? <span className="text-xs text-foreground/80" role="status">{notice}</span> : null}
      </div>
      <div className="space-y-2">
        {sorted.slice(0, 100).map((r) => {
          const known = r.status in TONE;
          return (
            <div key={r.id} className="rounded-xl border border-border bg-card p-3">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 truncate text-xs text-muted-foreground" dir="ltr">{r.propertyId ?? '—'}</p>
                <span className="shrink-0 font-bold" style={{ color: GOLD }} dir="ltr">{(r.amountMinor / 100).toFixed(2)} {r.currency}</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                <Badge tone={known ? TONE[r.status as keyof typeof TONE] : 'gold'}>{say(`status_${r.status}`, r.status)}</Badge>
                {r.handedOverAt ? <Badge tone="green">{t('handedOver')}</Badge> : null}
                <span>{fmtDate(r.createdAt, lang)}</span>
                <span className="truncate" dir="ltr">{r.uid}</span>
              </div>
              {r.note ? <p className="mt-1 text-xs text-muted-foreground" dir="auto">📝 {r.note}</p> : null}
              {r.status === 'paid' && !r.handedOverAt && (
                <div className="mt-2"><Btn small onClick={() => handOver(r.id)} disabled={busy === r.id}>{t('handOverBtn')}</Btn></div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
