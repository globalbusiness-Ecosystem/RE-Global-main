import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { REWARDS } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
const FILES = ['rewards-settings', 'badge-settings', 'celebration-settings', 'rewards-leaderboard'].map((n) => `components/admin/${n}.tsx`);

describe('rewards, badges, celebrations and leaderboard: Arabic and English', () => {
  it('both languages filled, English without Arabic letters, same {placeholders}', () => {
    for (const [k, v] of Object.entries(REWARDS)) {
      expect(v.ar.length, k).toBeGreaterThan(0);
      expect(v.en.length, k).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), `${k} en has Arabic letters`).toBe(false);
      expect(placeholders(v.en), `${k} placeholders`).toBe(placeholders(v.ar));
    }
  });
  it('each screen reads the language, has no Arabic in code, and asks only for texts that exist', () => {
    for (const file of FILES) {
      const s = read(file);
      expect(s, file).toContain('useLabels(REWARDS)');
      expect(ARABIC.test(s.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')), `${file} still has Arabic`).toBe(false);
      for (const m of s.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in REWARDS, `${file} asks for "${m[1]}"`).toBe(true);
    }
  });
  it('tier names, frequencies and number fields exist', () => {
    for (const k of ['bronze', 'silver', 'gold', 'platinum']) expect(`tier_${k}` in REWARDS, k).toBe(true);
    for (const k of ['once', 'daily', 'session']) expect(`ce_f_${k}` in REWARDS, k).toBe(true);
    for (const m of read('components/admin/rewards-settings.tsx').matchAll(/num\('[a-z]+', '(rw_[a-z]+)'\)/g)) expect(m[1] in REWARDS, m[1]).toBe(true);
  });
});
