'use client';

import type { ReactNode } from 'react';
import { dateLocale, LANG_KEY, parseLang, type AdminLang } from '@/lib/admin-i18n';
import { ADMUI, pick } from '@/lib/admin-panels-i18n';
import { useAdminLang } from './admin-lang';

export const GOLD = 'var(--accent)'; // the platform's gold token, so the admin follows the brand

export class UnauthorizedError extends Error {}

/** The language the admin chose (kept in this browser); Arabic when unknown. For code that runs outside a panel. */
const storedLang = (): AdminLang => { try { return parseLang(localStorage.getItem(LANG_KEY)); } catch { return 'ar'; } };

/** fetch + JSON; throws UnauthorizedError on 401 and Error(message) on any other failure. */
export async function adminApi<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json', ...init.headers } : init?.headers,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    // A staff account without the right for this area also gets 401 from the routes. Only a really dead session logs out.
    const alive = await fetch('/api/admin-auth', { cache: 'no-store' }).then((r) => r.json()).then((j) => !!j?.ok).catch(() => false);
    if (alive) throw new Error(pick(ADMUI, 'noAccess', storedLang()));
    throw new UnauthorizedError('Unauthorized');
  }
  if (!res.ok || data?.ok === false) throw new Error(data?.error || pick(ADMUI, 'generic', storedLang()));
  return data as T;
}

export function Card({ title, right, children, className = '' }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-border bg-card p-4 sm:p-5 ${className}`}>
      {(title || right) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-base font-bold" style={{ color: GOLD }}>{title}</h2>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-input p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      {/* A long number wraps inside its card instead of running under the next one. */}
      <p className="mt-1 break-words text-xl font-bold tabular-nums text-foreground sm:text-2xl [overflow-wrap:anywhere]">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

export function Btn({
  children, onClick, kind = 'gold', disabled, type = 'button', small,
}: { children: ReactNode; onClick?: () => void; kind?: 'gold' | 'ghost' | 'danger'; disabled?: boolean; type?: 'button' | 'submit'; small?: boolean }) {
  const base = small ? 'px-3 py-1.5 text-xs' : 'px-4 py-2.5 text-sm';
  const look =
    kind === 'gold' ? 'bg-accent text-black hover:brightness-110'
    : kind === 'danger' ? 'bg-red-600 text-foreground hover:bg-red-500'
    : 'border border-border text-foreground hover:bg-muted';
  return (
    <button type={type} onClick={onClick} disabled={disabled}
      className={`${base} ${look} rounded-lg font-bold transition disabled:opacity-50`}>
      {children}
    </button>
  );
}

export const inputCls =
  'w-full rounded-lg border border-border bg-input px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-accent focus:outline-none';

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold" style={{ color: GOLD }}>{label}</span>
      {children}
    </label>
  );
}

export function Badge({ children, tone = 'gray' }: { children: ReactNode; tone?: 'gray' | 'green' | 'gold' | 'red' | 'blue' }) {
  const tones = {
    gray: 'bg-muted text-foreground/80', green: 'bg-green-900/50 text-green-300',
    gold: 'bg-yellow-900/40 text-yellow-300', red: 'bg-red-900/50 text-red-300', blue: 'bg-blue-900/40 text-blue-300',
  };
  return <span className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${tones[tone]}`}>{children}</span>;
}

/** A grey placeholder while a panel loads: the shape of the panel shows up at once instead of a blank page. Screen readers hear "loading". */
export function Loading({ rows = 3 }: { rows?: number }) {
  const { lang } = useAdminLang();
  return (
    <div role="status" aria-busy="true" className="space-y-2 rounded-2xl border border-border bg-card p-4">
      <span className="sr-only">{pick(ADMUI, 'loading', lang)}</span>
      <div aria-hidden className="h-4 w-1/3 rounded bg-muted motion-safe:animate-pulse" />
      {Array.from({ length: rows }, (_, i) => <div key={i} aria-hidden className="h-10 rounded-xl bg-muted/70 motion-safe:animate-pulse" />)}
    </div>
  );
}

/** A failed load: says what happened, and offers to try again (when the panel can). */
export function Failure({ message, retry }: { message: string; retry?: () => void }) {
  const { lang } = useAdminLang();
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-100">
      <p className="min-w-0 break-words">❌ {message}</p>
      {retry && <button type="button" onClick={retry} className="shrink-0 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]">{pick(ADMUI, 'retry', lang)}</button>}
    </div>
  );
}

/** One line for the usual `if (!data) return …`: a failure with a retry button, or the placeholder while loading. */
export function LoadState({ error, retry }: { error?: string; retry?: () => void }) {
  return error ? <Failure message={error} retry={retry} /> : <Loading />;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>;
}

export const fmtDate = (iso?: string | null, lang: AdminLang = 'ar') =>
  iso ? new Date(iso).toLocaleString(dateLocale(lang), { dateStyle: 'medium', timeStyle: 'short' }) : '—';
