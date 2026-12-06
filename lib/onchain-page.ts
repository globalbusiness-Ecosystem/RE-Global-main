import { cv } from '@/lib/contract-view-labels';
import { LANGUAGE_OPTIONS, type NavLanguage } from '@/lib/nav-i18n';
import { isNavLanguage, pickLanguage } from '@/lib/detect-language';
import type { OnchainPublic } from '@/lib/onchain-link';

// How the public page of a smart contract is laid out, in the 7 languages of the app. Pure: the page only prints what this returns.

export const RTL_LANGUAGES: readonly NavLanguage[] = ['ar', 'ur'];
export const dirOf = (lang: NavLanguage): 'rtl' | 'ltr' => (RTL_LANGUAGES.includes(lang) ? 'rtl' : 'ltr');

/** `?lang=` wins when valid; otherwise the first supported language of the browser (Accept-Language), then English. */
export function pickPageLanguage(param: unknown, acceptLanguage: string | null | undefined): NavLanguage {
  if (isNavLanguage(param)) return param;
  const tags = String(acceptLanguage ?? '').split(',').map((x) => x.split(';')[0].trim()).filter(Boolean);
  return pickLanguage(null, tags);
}

export type PageRow = { label: string; value: string; ltr: boolean };

/** The rows under the contract address. Technical values (network, hash, numbers) are always printed left-to-right. */
export function pageRows(info: OnchainPublic, lang: NavLanguage, dealId?: string): PageRow[] {
  const rows: PageRow[] = [
    { label: cv('chainNetwork', lang), value: info.network, ltr: true },
    { label: cv('chainStatus', lang), value: cv(`chainStatus_${info.status}` as never, lang), ltr: false },
    { label: cv('chainType', lang), value: cv(`chainKind_${info.kind}` as never, lang), ltr: false },
    { label: cv('chainRequired', lang), value: `${info.required} / ${info.total}`, ltr: true },
    { label: cv('chainHash', lang), value: info.wasmHash || cv('chainHashNone', lang), ltr: !!info.wasmHash },
  ];
  if (dealId) rows.push({ label: cv('chainDeal', lang), value: dealId, ltr: true });
  return rows;
}

export const languageLinks = (current: NavLanguage, dealId?: string): { code: NavLanguage; native: string; href: string; current: boolean }[] =>
  LANGUAGE_OPTIONS.map((l) => ({ code: l.code, native: l.native, href: `?lang=${l.code}${dealId ? `&deal=${dealId}` : ''}`, current: l.code === current }));
