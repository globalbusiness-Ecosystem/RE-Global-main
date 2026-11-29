import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { HOLDINGS, MARKET, MARKET_FEE } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');

const PANELS: [string, string, Record<string, { ar: string; en: string }>][] = [
  ['HOLDINGS', 'components/admin/holdings-panel.tsx', HOLDINGS],
  ['MARKET', 'components/admin/market-admin-panel.tsx', MARKET],
  ['MARKET_FEE', 'components/admin/market-fee-settings.tsx', MARKET_FEE],
];

describe('the shares panels: Arabic and English', () => {
  for (const [name, , dict] of PANELS) {
    it(`${name}: both languages filled, English without Arabic letters, same {placeholders}`, () => {
      for (const [k, v] of Object.entries(dict)) {
        expect(v.ar.length, `${name}.${k} ar`).toBeGreaterThan(0);
        expect(v.en.length, `${name}.${k} en`).toBeGreaterThan(0);
        expect(ARABIC.test(v.en), `${name}.${k} en has Arabic letters`).toBe(false);
        expect(placeholders(v.en), `${name}.${k} placeholders`).toBe(placeholders(v.ar));
      }
    });
  }
  it('each panel reads the language, keeps no Arabic letters in its code, and only asks for texts that exist', () => {
    for (const [name, file, dict] of PANELS) {
      const s = read(file);
      expect(s, file).toContain('useLabels(');
      expect(ARABIC.test(s.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')), `${file} still has Arabic text`).toBe(false);
      for (const m of s.matchAll(/\bt\('([A-Za-z_]+)'/g)) expect(m[1] in dict, `${file} asks for "${m[1]}" (${name})`).toBe(true);
    }
  });
  it('every state of a purchase and of a listing has a name', () => {
    for (const s of ['confirmed', 'review', 'cancelled']) expect(`status_${s}` in HOLDINGS, s).toBe(true);
    for (const s of ['open', 'sold', 'cancelled']) expect(`status_${s}` in MARKET, s).toBe(true);
  });
  it('dates follow the chosen language', () => {
    for (const f of ['components/admin/holdings-panel.tsx', 'components/admin/market-admin-panel.tsx']) {
      for (const line of read(f).split('\n').filter((l) => l.includes('fmtDate(') && !l.includes('import'))) expect(line, f).toContain('lang');
    }
  });
});
