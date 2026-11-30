'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { idleState, type IdleState } from '@/lib/idle';
import { dirOf } from '@/lib/admin-i18n';
import { ADMUI } from '@/lib/admin-panels-i18n';
import { useLabels } from './admin-lang';

const EVENTS = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const;

// Signs the admin out after 20 minutes without activity, with a 60-second warning first.
export default function IdleGuard({ onTimeout }: { onTimeout: () => void }) {
  const { lang, t } = useLabels(ADMUI);
  const last = useRef(Date.now());
  const fired = useRef(false);
  const [state, setState] = useState<IdleState>({ phase: 'active', secondsLeft: 0 });

  const tick = useCallback(() => {
    const s = idleState(Date.now(), last.current);
    setState((cur) => (cur.phase === s.phase && (s.phase !== 'warning' || cur.secondsLeft === s.secondsLeft) ? cur : s));
    if (s.phase === 'expired' && !fired.current) {
      fired.current = true;
      onTimeout();
    }
  }, [onTimeout]);

  useEffect(() => {
    const touch = () => { if (!fired.current) last.current = Date.now(); };
    EVENTS.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(tick, 1000);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, touch));
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, [tick]);

  if (state.phase !== 'warning') return null;
  return (
    <div className="fixed inset-x-3 bottom-24 z-50 flex items-center justify-between gap-3 rounded-xl border border-accent bg-card p-3 text-sm text-foreground shadow-lg md:bottom-6 md:left-auto md:right-6 md:max-w-sm" role="alert" dir={dirOf(lang)}>
      <span>{t('idle_msg', { n: state.secondsLeft })}</span>
      <button type="button" onClick={() => { last.current = Date.now(); tick(); }} className="rounded-lg bg-accent px-3 py-1.5 font-semibold text-black">{t('idle_stay')}</button>
    </div>
  );
}
