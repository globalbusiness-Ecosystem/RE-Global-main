import type { AttentionItem } from '@/lib/attention-rules';

// "What needs you in this section": the alerts the server already computes, cut down to one section of the admin. Pure.

export type Pulse = { total: number; urgent: number; top: AttentionItem[]; rest: number };

export const PULSE_TABS = ['payments', 'trust', 'properties', 'users', 'content'] as const;
export const SHOWN = 2;

export function pulseFor(items: AttentionItem[], tab: string): Pulse {
  const mine = items.filter((i) => i.tab === tab);
  const sorted = [...mine.filter((i) => i.level === 'bad'), ...mine.filter((i) => i.level !== 'bad')];
  return { total: mine.length, urgent: mine.filter((i) => i.level === 'bad').length, top: sorted.slice(0, SHOWN), rest: Math.max(0, sorted.length - SHOWN) };
}

type T = (key: string, vars?: Record<string, string | number>) => string;

/** The sentence of one alert in the chosen language; an alert the dictionary does not know keeps the server's own text. */
export function attentionSentence(it: AttentionItem, t: T, has: (key: string) => boolean): string {
  const key = it.id === 'chain-account' ? `a_chain-account_${String(it.vars?.kind ?? '')}` : `a_${it.id}`;
  if (!has(key)) return it.text;
  const v: Record<string, string | number> = { ...((it.vars ?? {}) as Record<string, string | number>) };
  if (it.id === 'kyc-pending') {
    const h = Number(v.h ?? 0);
    v.age = h >= 48 ? t('kycAgeDays', { d: Math.floor(h / 24) }) : h >= 1 ? t('kycAgeHours', { h }) : '';
    v.late = v.late ? t('kycLate') : '';
  }
  return t(key, v);
}
