'use client';

import { useEffect, useState } from 'react';
import { splitBottom } from '@/lib/admin-bottom-nav';
import { tabLabel, tr, type AdminLang } from '@/lib/admin-i18n';

type T = { id: string; icon: string; label: string };

// The bottom bar on a phone: the first sections, the open one, and a "More" sheet with the rest and the Security link.
export default function BottomNav({ tabs, tab, lang, go }: { tabs: T[]; tab: string; lang: AdminLang; go: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const { primary, more } = splitBottom(tabs.map((t) => t.id), tab);
  const byId = (id: string) => tabs.find((t) => t.id === id) as T;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const cols = primary.length + 1; // the last column is "More", or Security when nothing is hidden
  const item = (t: T) => (
    <button key={t.id} onClick={() => { setOpen(false); go(t.id); }} aria-current={tab === t.id ? 'page' : undefined} className={`py-2.5 text-[11px] font-semibold ${tab === t.id ? 'text-accent' : 'text-muted-foreground'}`}>
      <span className="block text-lg leading-none">{t.icon}</span>{tabLabel(t.id, lang, t.label)}
    </button>
  );
  return (
    <>
      {open && (
        <>
          <button type="button" aria-label={tr('close', lang)} className="fixed inset-0 z-20 bg-black/40 md:hidden" onClick={() => setOpen(false)} />
          <div role="menu" className="fixed inset-x-2 bottom-[60px] z-30 grid grid-cols-3 gap-2 rounded-2xl border border-border bg-sidebar p-3 shadow-xl md:hidden">
            {more.map((id) => { const t = byId(id); return (
              <button key={id} role="menuitem" onClick={() => { setOpen(false); go(id); }} className="rounded-xl border border-border bg-card px-1 py-2.5 text-center text-[11px] font-semibold text-foreground">
                <span className="block text-xl leading-none">{t.icon}</span>{tabLabel(id, lang, t.label)}
              </button>
            ); })}
            <a href="/admin/security" role="menuitem" className="rounded-xl border border-border bg-card px-1 py-2.5 text-center text-[11px] font-semibold text-foreground">
              <span className="block text-xl leading-none">🛡️</span>{tr('security', lang)}
            </a>
          </div>
        </>
      )}
      <nav aria-label={tr('bottomAria', lang)} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} className="fixed inset-x-0 bottom-0 z-20 grid border-t border-border bg-sidebar md:hidden">
        {primary.map((id) => item(byId(id)))}
        {more.length > 0 ? (
          <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={`py-2.5 text-[11px] font-semibold ${open || more.includes(tab) ? 'text-accent' : 'text-muted-foreground'}`}>
            <span className="block text-lg leading-none">⋯</span>{tr('more', lang)}
          </button>
        ) : (
          <a href="/admin/security" className="py-2.5 text-center text-[11px] font-semibold text-muted-foreground">
            <span className="block text-lg leading-none">🛡️</span>{tr('security', lang)}
          </a>
        )}
      </nav>
    </>
  );
}
