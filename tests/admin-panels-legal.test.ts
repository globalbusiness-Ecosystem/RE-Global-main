import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { LEGALP } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
const FILES = ['legal-settings', 'contract-terms-panel', 'texts-editor'].map((n) => `components/admin/${n}.tsx`);

describe('legal, contract terms and page texts: Arabic and English', () => {
  it('both languages filled, English without Arabic letters, same {placeholders}', () => {
    for (const [k, v] of Object.entries(LEGALP)) {
      expect(v.ar.length, k).toBeGreaterThan(0);
      expect(v.en.length, k).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), `${k} en has Arabic letters`).toBe(false);
      expect(placeholders(v.en), `${k} placeholders`).toBe(placeholders(v.ar));
    }
  });
  it('each screen reads the language, has no Arabic in code, and asks only for texts that exist', () => {
    for (const file of FILES) {
      const s = read(file);
      expect(s, file).toContain('useLabels(LEGALP)');
      expect(ARABIC.test(s.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')), `${file} still has Arabic`).toBe(false);
      for (const m of s.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in LEGALP, `${file} asks for "${m[1]}"`).toBe(true);
    }
  });
  it('field labels, page labels and contract kinds all exist', () => {
    for (const m of read('components/admin/legal-settings.tsx').matchAll(/label: '(lg_[A-Za-z]+)'/g)) expect(m[1] in LEGALP, m[1]).toBe(true);
    for (const m of read('components/admin/texts-editor.tsx').matchAll(/label: '(tx_[A-Za-z]+)'/g)) expect(m[1] in LEGALP, m[1]).toBe(true);
    for (const k of ['sale', 'invest', 'rent', 'hotel', 'resale']) expect(`kind_${k}` in LEGALP, k).toBe(true);
  });
});
