import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { PROPS, TYPE_NAMES } from '@/lib/admin-panels-i18n';
import { GAP_LABELS } from '@/lib/listing-quality';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
const FILES = ['properties-tab', 'property-form', 'property-owner-panel'].map((n) => `components/admin/${n}.tsx`);
const dict = PROPS as Record<string, { ar: string; en: string }>;

describe('the properties tab and form: Arabic and English', () => {
  it('both languages filled, English without Arabic letters, same {placeholders}', () => {
    for (const [k, v] of Object.entries(PROPS)) {
      expect(v.ar.length, k).toBeGreaterThan(0);
      expect(v.en.length, k).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), `${k} en has Arabic letters`).toBe(false);
      expect(placeholders(v.en), `${k} placeholders`).toBe(placeholders(v.ar));
    }
  });
  it('each screen reads the language, has no Arabic in code, and asks only for texts that exist', () => {
    for (const file of FILES) {
      const s = read(file);
      expect(s, file).toContain('useLabels(PROPS)');
      expect(ARABIC.test(s.split('\n').filter((l) => !l.trim().startsWith('//') && !/\bid: '[a-z]+', icon:/.test(l)).join('\n')), `${file} still has Arabic`).toBe(false);
      for (const m of s.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in PROPS, `${file} asks for "${m[1]}"`).toBe(true);
    }
  });
  it('every listing gap, status, property kind, amenity and language has a name, and the Arabic of the gaps matches the server list', () => {
    for (const [k, label] of Object.entries(GAP_LABELS)) {
      expect(`gap_${k}` in PROPS, k).toBe(true);
      expect(dict[`gap_${k}`].ar, k).toBe(label);
    }
    for (const k of ['status_available', 'status_sold', 'status_under_construction', 'pt_apartment', 'pt_villa', 'pt_penthouse', 'pt_commercial', 'am_pool', 'am_gym', 'am_parking', 'am_security', 'lang_ar', 'lang_fr', 'lang_es', 'lang_pt', 'lang_ur', 'lang_zh']) expect(k in PROPS, k).toBe(true);
    expect(Object.keys(TYPE_NAMES).length).toBeGreaterThan(5);
  });
});
