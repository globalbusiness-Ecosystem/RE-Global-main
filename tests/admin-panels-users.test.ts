import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { USERS } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
const FILES = ['users-tab', 'user-detail'].map((n) => `components/admin/${n}.tsx`);

describe('the users tab: Arabic and English', () => {
  it('both languages filled, English without Arabic letters, same {placeholders}', () => {
    for (const [k, v] of Object.entries(USERS)) {
      expect(v.ar.length, k).toBeGreaterThan(0);
      expect(v.en.length, k).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), `${k} en has Arabic letters`).toBe(false);
      expect(placeholders(v.en), `${k} placeholders`).toBe(placeholders(v.ar));
    }
  });
  it('each screen reads the language, has no Arabic in code, and asks only for texts that exist', () => {
    for (const file of FILES) {
      const s = read(file);
      expect(s, file).toContain('useLabels(USERS)');
      expect(ARABIC.test(s.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')), `${file} still has Arabic`).toBe(false);
      for (const m of s.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in USERS, `${file} asks for "${m[1]}"`).toBe(true);
    }
  });
  it('the states a booking, share purchase, listing or payout can be in all have a name', () => {
    for (const k of ['confirmed', 'review', 'cancelled', 'open', 'sold', 'paid', 'pending', 'failed', 'refunded']) expect(`st_${k}` in USERS, k).toBe(true);
  });
});
