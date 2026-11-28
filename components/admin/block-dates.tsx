'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Field, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { BLOCKS } from '@/lib/admin-panels-i18n';

type Prop = { id: string; title: string; type: string };
type Block = { id: string; start: string; end: string; note: string };
const feedUrl = (id: string) => `${typeof window === 'undefined' ? '' : window.location.origin}/api/bookings/ical/${encodeURIComponent(id)}.ics`;

// Admin: close dates on a hotel or rental (maintenance, owner stay). Guests then cannot book or pay for those nights.
export default function BlockDates({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(BLOCKS);
  const [props, setProps] = useState<Prop[] | null>(null);
  const [pid, setPid] = useState('');
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const fail = useCallback((e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + ((e as Error).message || t('error'))); }, [onUnauthorized, t]);

  useEffect(() => {
    adminApi<{ properties: Prop[] }>('/api/admin/properties')
      .then((d) => setProps((d.properties || []).filter((p) => p.type === 'hotel' || p.type === 'rent')))
      .catch(fail);
  }, [fail]);

  const loadBlocks = useCallback((id: string) => {
    if (!id) { setBlocks([]); return; }
    adminApi<{ blocks: Block[] }>('/api/admin/blocks?propertyId=' + encodeURIComponent(id)).then((d) => setBlocks(d.blocks || [])).catch(fail);
  }, [fail]);
  useEffect(() => { loadBlocks(pid); }, [pid, loadBlocks]);

  if (!props || props.length === 0) return null;

  const add = async () => {
    setBusy(true); setMsg('');
    try {
      await adminApi('/api/admin/blocks', { method: 'POST', body: JSON.stringify({ propertyId: pid, start, end, note }) });
      setStart(''); setEnd(''); setNote(''); setMsg(t('closed'));
      loadBlocks(pid);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const remove = async (b: Block) => {
    if (!window.confirm(t('confirmOpen', { start: b.start, end: b.end }))) return;
    setBusy(true); setMsg('');
    try {
      await adminApi(`/api/admin/blocks?propertyId=${encodeURIComponent(pid)}&id=${encodeURIComponent(b.id)}`, { method: 'DELETE' });
      loadBlocks(pid);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  return (
    <Card title={t('title')}>
      <p className="mb-2 text-xs text-muted-foreground">{t('intro')}</p>
      {msg && <p className="mb-2 text-xs text-foreground">{msg}</p>}
      {pid && (
        <div className="mb-3 rounded-xl border border-border bg-card p-3 text-xs text-foreground/80">
          <p className="mb-1">{t('icalIntro')}</p>
          <div className="flex items-center gap-2">
            <input readOnly aria-label={t('icalAria')} dir="ltr" className={inputCls} value={feedUrl(pid)} onFocus={(e) => e.currentTarget.select()} />
            <Btn small kind="ghost" onClick={() => { try { navigator.clipboard.writeText(feedUrl(pid)); setMsg(t('copied')); } catch { /* ignore */ } }}>{t('copy')}</Btn>
          </div>
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label={t('property')}>
            <select className={inputCls} value={pid} onChange={(e) => setPid(e.target.value)}>
              <option value="">{t('choose')}</option>
              {props.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </Field>
        </div>
        {pid && (
          <>
            <Field label={t('from')}><input type="date" className={inputCls} value={start} onChange={(e) => setStart(e.target.value)} /></Field>
            <Field label={t('to')}><input type="date" className={inputCls} value={end} min={start} onChange={(e) => setEnd(e.target.value)} /></Field>
            <div className="sm:col-span-2"><Field label={t('note')}><input className={inputCls} value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} /></Field></div>
            <div className="sm:col-span-2"><Btn onClick={add} disabled={busy || !start || !end}>{busy ? '...' : t('closeBtn')}</Btn></div>
          </>
        )}
      </div>
      {pid && blocks.length > 0 && (
        <div className="mt-3 space-y-2">
          {blocks.map((b) => (
            <div key={b.id} className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 text-xs text-foreground/80">
              <span dir="ltr">{b.start} → {b.end}</span>
              <span className="min-w-0 flex-1 truncate">{b.note}</span>
              <Btn small kind="ghost" onClick={() => remove(b)} disabled={busy}>{t('openBtn')}</Btn>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
