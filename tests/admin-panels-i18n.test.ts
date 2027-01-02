import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CARD_ORDERS, COMPLIANCE, DISTRIBUTIONS, KYC, PAYMENTS, PAYOUTS, TYPE_NAMES, PCHAIN, UNIT_PROJECTS, fill, pick, typeLabel } from '@/lib/admin-panels-i18n';
import { dateLocale } from '@/lib/admin-i18n';
import { fmtDate } from '@/components/admin/admin-ui';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const DICTS = { PAYMENTS, PAYOUTS, KYC, CARD_ORDERS, COMPLIANCE, DISTRIBUTIONS, UNIT_PROJECTS, PCHAIN } as Record<string, Record<string, { ar: string; en: string }>>;
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');

describe('fill and pick', () => {
  it('puts values into {placeholders} and leaves unknown ones as they are', () => {
    expect(fill('a {n} b {x}', { n: 3 })).toBe('a 3 b {x}');
    expect(fill('no holes')).toBe('no holes');
  });
  it('picks the language and fills in one step', () => {
    expect(pick(PAYMENTS, 'more', 'en', { n: 5 })).toBe('Show more (5)');
    expect(pick(PAYMENTS, 'more', 'ar', { n: 5 })).toBe('عرض المزيد (5)');
  });
});

describe('every text exists in both languages', () => {
  for (const [name, dict] of Object.entries(DICTS)) {
    it(`${name}: Arabic and English are filled, the English has no Arabic letters, and both use the same {placeholders}`, () => {
      for (const [k, v] of Object.entries(dict)) {
        expect(v.ar.length, `${name}.${k} ar`).toBeGreaterThan(0);
        expect(v.en.length, `${name}.${k} en`).toBeGreaterThan(0);
        expect(ARABIC.test(v.en), `${name}.${k} en has Arabic letters`).toBe(false);
        expect(placeholders(v.en), `${name}.${k} placeholders`).toBe(placeholders(v.ar));
      }
    });
  }
});

describe('contract types and dates', () => {
  it('every type has a name in both languages; an unknown type shows as it is', () => {
    for (const [k, v] of Object.entries(TYPE_NAMES)) { expect(typeLabel(k, 'ar')).toBe(v.ar); expect(ARABIC.test(typeLabel(k, 'en')), k).toBe(false); }
    expect(typeLabel('weird', 'en')).toBe('weird');
  });
  it('the type names live only here (no second Arabic-only copy in the shared admin components)', () => {
    const src = read('components/admin/admin-ui.tsx');
    expect(src).not.toContain('TYPE_LABELS');
    expect(src).not.toContain('STATUS_LABELS');
    for (const [k, v] of Object.entries(TYPE_NAMES)) { expect(v.ar.length, k).toBeGreaterThan(0); expect(v.en.length, k).toBeGreaterThan(0); }
  });
  it('dates use Latin digits in English and Arabic digits in Arabic; an empty date is a dash', () => {
    expect(dateLocale('en')).toBe('en-GB');
    expect(dateLocale('ar')).toBe('ar-EG');
    expect(fmtDate('2026-11-28T10:00:00Z', 'en')).toMatch(/2026/);
    expect(fmtDate('2026-11-28T10:00:00Z', 'ar')).not.toMatch(/2026/);
    expect(fmtDate(null, 'en')).toBe('—');
  });
});

describe('the three panels read the language and have no text of their own', () => {
  const files = ['components/admin/payments-list.tsx', 'components/admin/payouts-panel.tsx', 'components/admin/kyc-panel.tsx', 'components/admin/card-orders-panel.tsx', 'components/admin/compliance-panel.tsx', 'components/admin/distributions-panel.tsx'];
  it('each one uses useLabels and keeps no Arabic letters in its code', () => {
    for (const f of files) {
      const s = read(f);
      expect(s, f).toContain('useLabels(');
      const code = s.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
      expect(ARABIC.test(code), `${f} still has Arabic text`).toBe(false);
    }
  });
  it('every key a panel asks for exists in its dictionary', () => {
    const want: [string, Record<string, unknown>][] = [
      ['components/admin/payments-list.tsx', PAYMENTS], ['components/admin/payouts-panel.tsx', PAYOUTS], ['components/admin/kyc-panel.tsx', KYC],
      ['components/admin/card-orders-panel.tsx', CARD_ORDERS], ['components/admin/compliance-panel.tsx', COMPLIANCE], ['components/admin/distributions-panel.tsx', DISTRIBUTIONS],
    ];
    for (const [f, dict] of want) {
      const used = [...read(f).matchAll(/\bt\('([A-Za-z_]+)'/g)].map((m) => m[1]);
      expect(used.length, f).toBeGreaterThan(3);
      for (const k of used) expect(k in dict, `${f} asks for "${k}"`).toBe(true);
    }
  });
  it('dates are shown in the chosen language', () => {
    for (const f of files) for (const line of read(f).split('\n').filter((l) => l.includes('fmtDate(') && !l.includes('import '))) expect(line, f).toContain('lang');
  });
  it('the language hook lives next to the context', () => {
    expect(read('components/admin/admin-lang.tsx')).toContain('export function useLabels');
  });
});
