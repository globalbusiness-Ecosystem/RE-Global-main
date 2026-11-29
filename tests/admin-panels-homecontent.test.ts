import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { HOMEC } from '@/lib/admin-panels-i18n';
import { ANNOUNCEMENT_KINDS, LINK_PAGES } from '@/lib/announcements';
import { FEATURE_ICON_KEYS } from '@/lib/home-features';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
const FILES = ['announcements-settings', 'home-features-settings', 'app-icon-settings'].map((n) => `components/admin/${n}.tsx`);

describe('announcements, home strip and app icon settings: Arabic and English', () => {
  it('both languages filled, English without Arabic letters, same {placeholders}', () => {
    for (const [k, v] of Object.entries(HOMEC)) {
      expect(v.ar.length, k).toBeGreaterThan(0);
      expect(v.en.length, k).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), `${k} en has Arabic letters`).toBe(false);
      expect(placeholders(v.en), `${k} placeholders`).toBe(placeholders(v.ar));
    }
  });
  it('each panel reads the language, has no Arabic in code, and asks only for texts that exist', () => {
    for (const file of FILES) {
      const s = read(file);
      expect(s, file).toContain('useLabels(HOMEC)');
      expect(ARABIC.test(s.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')), `${file} still has Arabic`).toBe(false);
      for (const m of s.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in HOMEC, `${file} asks for "${m[1]}"`).toBe(true);
    }
  });
  it('every announcement kind, link page and strip icon has a name', () => {
    for (const k of ANNOUNCEMENT_KINDS) expect(`kind_${k}` in HOMEC, k).toBe(true);
    for (const p of LINK_PAGES) expect(`page_${p}` in HOMEC, p).toBe(true);
    for (const k of FEATURE_ICON_KEYS) expect(`ic_${k}` in HOMEC, k).toBe(true);
  });
});
