import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CONTRACT_VIEW_LABELS } from '@/lib/contract-view-labels';
import { LANGUAGE_OPTIONS } from '@/lib/nav-i18n';
import { dirOf, languageLinks, pageRows, pickPageLanguage } from '@/lib/onchain-page';
import { KINDS, STATUSES } from '@/lib/deployed-contracts';
import type { OnchainPublic } from '@/lib/onchain-link';

const info: OnchainPublic = { contractId: 'C' + 'A'.repeat(55), network: 'pi-testnet', kind: 'deal', status: 'test', required: 3, total: 3, wasmHash: '', label: '' };
const read = (p: string) => readFileSync(p, 'utf8');

describe('the public page of a smart contract, in every language', () => {
  it('picks the language: a valid ?lang= wins, then the browser, then English', () => {
    expect(pickPageLanguage('fr', 'ar,en')).toBe('fr');
    expect(pickPageLanguage('xx', 'ar-EG,ar;q=0.9,en;q=0.8')).toBe('ar');
    expect(pickPageLanguage(undefined, 'de-DE,zh-CN;q=0.9')).toBe('zh');
    expect(pickPageLanguage(undefined, null)).toBe('en');
    expect(pickPageLanguage(['ar'], '')).toBe('en');
  });
  it('Arabic and Urdu are right-to-left, the others left-to-right', () => {
    expect(LANGUAGE_OPTIONS.filter((l) => dirOf(l.code) === 'rtl').map((l) => l.code)).toEqual(['ar', 'ur']);
  });
  it('prints every row in the chosen language, and keeps technical values left-to-right', () => {
    const ar = pageRows(info, 'ar', '12');
    expect(ar.map((r) => r.label)).toEqual(['الشبكة', 'الحالة', 'النوع', 'التوقيعات المطلوبة', 'بصمة الكود (wasm)', 'رقم الصفقة']);
    expect(ar[1].value).toBe('تجريبي'); expect(ar[1].ltr).toBe(false);
    expect(ar[3].value).toBe('3 / 3'); expect(ar[3].ltr).toBe(true);
    expect(ar[4].value).toBe('لم تُسجَّل بعد'); expect(ar[4].ltr).toBe(false);
    const withHash = pageRows({ ...info, wasmHash: 'ab'.repeat(32) }, 'en');
    expect(withHash[4].value).toBe('ab'.repeat(32)); expect(withHash[4].ltr).toBe(true);
    expect(pageRows(info, 'en')).toHaveLength(5);
  });
  it('every page label exists in all 7 languages, filled in, for every kind and status', () => {
    const keys = ['chainNotFound', 'chainNotFoundHelp', 'chainDefaultName', 'chainNetwork', 'chainStatus', 'chainType', 'chainRequired', 'chainHash', 'chainHashNone', 'chainNotice', 'chainOpen', ...KINDS.map((k) => `chainKind_${k}`), ...STATUSES.map((s) => `chainStatus_${s}`)];
    const labels = CONTRACT_VIEW_LABELS as Record<string, Record<string, string>>;
    for (const k of keys) for (const l of LANGUAGE_OPTIONS) { expect(labels[k]?.[l.code], `${k}/${l.code}`).toBeTruthy(); expect(labels[k][l.code].trim().length).toBeGreaterThan(1); }
    for (const l of LANGUAGE_OPTIONS.filter((x) => x.code !== 'en')) expect(labels.chainNotice[l.code]).not.toBe(labels.chainNotice.en);
  });
  it('offers a link to each of the 7 languages and keeps the deal number', () => {
    const links = languageLinks('ar', '5');
    expect(links).toHaveLength(7); expect(links.filter((l) => l.current).map((l) => l.code)).toEqual(['ar']);
    expect(links[0].href).toBe('?lang=en&deal=5'); expect(languageLinks('en')[1].href).toBe('?lang=ar');
  });
  it('the page is built from these parts and nothing else is hard-coded in English', () => {
    const s = read('app/verify/chain/[contractId]/page.tsx');
    expect(s).toContain('pickPageLanguage'); expect(s).toContain('dir={dir}'); expect(s).toContain('pageRows(info, lang, dealId)');
    expect(s).not.toMatch(/Smart contract not found|Signatures required|Code hash/);
  });
  it('"My contracts" shows the on-chain line on every contract card, from the same public data', () => {
    const s = read('components/pages/contracts-page.tsx');
    expect(s).toContain('<ContractChain'); expect(read('components/contract-chain.tsx')).toContain('<OnchainChip');
    expect(read('components/onchain-chip.tsx')).toContain('verifyChainPath');
    expect(read('components/use-onchain-info.ts')).toContain("'/api/onchain'");
  });
});
