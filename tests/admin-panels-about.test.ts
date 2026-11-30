import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ABOUTF } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
const FILES = ['about-settings', 'founder-settings'].map((n) => `components/admin/${n}.tsx`);

describe('About us settings and founder card: Arabic and English', () => {
  it('both languages filled, English without Arabic letters, same {placeholders}', () => {
    for (const [k, v] of Object.entries(ABOUTF)) {
      expect(v.ar.length, k).toBeGreaterThan(0);
      expect(v.en.length, k).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), `${k} en has Arabic letters`).toBe(false);
      expect(placeholders(v.en), `${k} placeholders`).toBe(placeholders(v.ar));
    }
  });
  it('each screen reads the language, has no Arabic in code, and asks only for texts that exist', () => {
    for (const file of FILES) {
      const s = read(file);
      expect(s, file).toContain('useLabels(ABOUTF)');
      expect(ARABIC.test(s.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')), `${file} still has Arabic`).toBe(false);
      for (const m of s.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in ABOUTF, `${file} asks for "${m[1]}"`).toBe(true);
    }
  });
  it('the founder lock messages stay in the dictionary (linking needs a passkey)', () => {
    for (const k of ['fo_needPasskey', 'fo_needPasskey2', 'fo_cancelled', 'fo_stepFail', 'fo_stepNeeded', 'fo_linkedOk', 'fo_unlinkedOk']) expect(k in ABOUTF, k).toBe(true);
  });
});
