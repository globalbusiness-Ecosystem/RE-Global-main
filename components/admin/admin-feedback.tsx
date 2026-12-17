'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { canConfirm, cycleIndex, dropToast, MAX_REASON, pushToast, toastMs, type ConfirmOpts, type ConfirmResult, type Toast } from '@/lib/admin-feedback';
import { useLabels } from './admin-lang';
import { FEED } from '@/lib/admin-panels-i18n';
import { inputCls } from './admin-ui';

type Api = { confirm: (o: ConfirmOpts) => Promise<ConfirmResult>; notify: (kind: Toast['kind'], text: string) => void };

// Outside the provider (a test, a page without it) it falls back to the browser's own boxes, so nothing breaks.
const Ctx = createContext<Api>({
  confirm: async (o) => ({ ok: typeof window !== 'undefined' && window.confirm([o.title, o.body].filter(Boolean).join('\n\n')), reason: '' }),
  notify: (_k, text) => { if (typeof window !== 'undefined') window.alert(text); },
});
export const useFeedback = () => useContext(Ctx);

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [href], select:not([disabled])';

// One dialog and one stack of notices for the whole admin: a confirmation that says what will happen, with a reason box or a
// type-to-confirm field when the action moves money or blocks a person; and short notices that screen readers announce.
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const { t } = useLabels(FEED);
  const [req, setReq] = useState<{ o: ConfirmOpts; done: (r: ConfirmResult) => void } | null>(null);
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLElement | null>(null);

  const confirm = useCallback((o: ConfirmOpts) => new Promise<ConfirmResult>((done) => {
    back.current = (document.activeElement as HTMLElement) ?? null;
    setTyped(''); setReason('');
    setReq({ o, done });
  }), []);
  const notify = useCallback((kind: Toast['kind'], text: string) => {
    const id = ++seq.current;
    setToasts((cur) => pushToast(cur, { kind, text }, id));
    window.setTimeout(() => setToasts((cur) => dropToast(cur, id)), toastMs(kind));
  }, []);
  const api = useMemo(() => ({ confirm, notify }), [confirm, notify]);

  const close = useCallback((ok: boolean) => {
    setReq((cur) => { if (cur) cur.done({ ok, reason: reason.trim().slice(0, MAX_REASON) }); return null; });
    window.setTimeout(() => back.current?.focus?.(), 0);
  }, [reason]);

  useEffect(() => {
    if (!req) return;
    const els = () => Array.from(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    const first = req.o.danger ? box.current?.querySelector<HTMLElement>('[data-cancel]') : (els()[0] ?? null);
    (first ?? els()[0])?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close(false); return; }
      if (e.key !== 'Tab') return;
      const list = els();
      const next = cycleIndex(list.indexOf(document.activeElement as HTMLElement), list.length, e.shiftKey);
      if (next >= 0) { e.preventDefault(); list[next].focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [req, close]);

  const o = req?.o;
  const ready = o ? canConfirm(o, typed, reason) : false;
  return (
    <Ctx.Provider value={api}>
      {children}
      {o && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/70 p-3 sm:items-center" onMouseDown={(e) => { if (e.target === e.currentTarget) close(false); }}>
          <div ref={box} role="alertdialog" aria-modal="true" aria-labelledby="feed-title" aria-describedby={o.body ? 'feed-body' : undefined}
            className={`w-full max-w-md rounded-2xl border bg-card p-5 shadow-2xl ${o.danger ? 'border-red-500/50' : 'border-border'}`}>
            <h2 id="feed-title" className="text-base font-bold text-foreground"><span aria-hidden>{o.danger ? '⚠️ ' : ''}</span>{o.title}</h2>
            {o.body && <p id="feed-body" className="mt-2 whitespace-pre-line text-sm leading-relaxed text-foreground/85">{o.body}</p>}
            {o.reasonLabel && (
              <label className="mt-3 block text-xs font-semibold text-muted-foreground">{o.reasonLabel}
                <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={MAX_REASON} rows={2} className={`${inputCls} mt-1`} />
              </label>
            )}
            {o.typeToConfirm && (
              <label className="mt-3 block text-xs font-semibold text-muted-foreground">{t('typePrompt', { v: o.typeToConfirm })}
                <input value={typed} onChange={(e) => setTyped(e.target.value)} dir="ltr" autoComplete="off" className={`${inputCls} mt-1`} />
              </label>
            )}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button type="button" data-cancel onClick={() => close(false)} className="rounded-lg border border-border px-4 py-2 text-sm font-bold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]">{t('cancel')}</button>
              <button type="button" disabled={!ready} onClick={() => close(true)}
                className={`rounded-lg px-4 py-2 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-40 ${o.danger ? 'bg-red-600 text-foreground hover:bg-red-500' : 'bg-accent text-black hover:brightness-110'}`}>{o.confirmLabel ?? t('ok')}</button>
            </div>
          </div>
        </div>
      )}
      <div aria-label={t('notices')} className="pointer-events-none fixed bottom-20 start-3 end-3 z-[80] flex flex-col items-center gap-2 md:bottom-4 md:items-end">
        {toasts.map((x) => (
          <p key={x.id} role={x.kind === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto max-w-md rounded-xl border px-4 py-2.5 text-sm font-semibold shadow-lg ${x.kind === 'error' ? 'border-red-500/50 bg-red-950 text-red-100' : 'border-green-500/40 bg-green-950 text-green-100'}`}>
            <span aria-hidden>{x.kind === 'error' ? '❌ ' : '✅ '}</span>{x.text}
          </p>
        ))}
      </div>
    </Ctx.Provider>
  );
}
