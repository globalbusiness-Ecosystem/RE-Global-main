import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CONTENT } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
const FILES = ['content-tab', 'pricing-settings'].map((n) => `components/admin/${n}.tsx`);

describe('banners, partners and Pi rate: Arabic and English', () => {
  it('both languages filled, English without Arabic letters, same {placeholders}', () => {
    for (const [k, v] of Object.entries(CONTENT)) {
      expect(v.ar.length, k).toBeGreaterThan(0);
      expect(v.en.length, k).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), `${k} en has Arabic letters`).toBe(false);
      expect(placeholders(v.en), `${k} placeholders`).toBe(placeholders(v.ar));
    }
  });
  it('each screen reads the language, has no Arabic in code (sub-tab fallbacks aside), and asks only for texts that exist', () => {
    for (const file of FILES) {
      const s = read(file);
      expect(s, file).toContain('useLabels(CONTENT)');
      expect(ARABIC.test(s.split('\n').filter((l) => !l.trim().startsWith('//') && !/\bid: '[a-z]+', icon:/.test(l)).join('\n')), `${file} still has Arabic`).toBe(false);
      for (const m of s.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in CONTENT, `${file} asks for "${m[1]}"`).toBe(true);
    }
  });
  it('every key named in the field lists and every button page exists', () => {
    const s = read('components/admin/content-tab.tsx');
    for (const m of s.matchAll(/(?:label|title|hint|empty): '([a-z]+_?[A-Za-z]*)'/g)) expect(m[1] in CONTENT, m[1]).toBe(true);
    for (const p of ['none', 'buy', 'rent', 'hotel', 'invest', 'tokenized', 'abroad', 'offplan', 'map', 'partners']) expect(`pg_${p}` in CONTENT, p).toBe(true);
  });
});
