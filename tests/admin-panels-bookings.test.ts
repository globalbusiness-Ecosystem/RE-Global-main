import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ARRIVALS, BLOCKS, BOOKINGS, OCCUPANCY } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');

const PANELS: [string, string, Record<string, { ar: string; en: string }>][] = [
  ['BOOKINGS', 'components/admin/bookings-panel.tsx', BOOKINGS],
  ['ARRIVALS', 'components/admin/arrivals-panel.tsx', ARRIVALS],
  ['OCCUPANCY', 'components/admin/occupancy-panel.tsx', OCCUPANCY],
  ['BLOCKS', 'components/admin/block-dates.tsx', BLOCKS],
];

describe('the bookings panels: Arabic and English', () => {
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
      const used = [...s.matchAll(/\bt\('([A-Za-z_]+)'/g)].map((m) => m[1]);
      expect(used.length, name).toBeGreaterThan(3);
      for (const k of used) expect(k in dict, `${file} asks for "${k}"`).toBe(true);
    }
  });
  it('every booking state has a name', () => {
    for (const s of ['confirmed', 'review', 'cancelled']) expect(`status_${s}` in BOOKINGS, s).toBe(true);
  });
  it('the cancel messages still say the refund of a card payment is done by hand at the payment provider', () => {
    expect(BOOKINGS.confirmCard.en.toLowerCase()).toContain('refund it yourself');
    expect(BOOKINGS.confirmCard.ar).toContain('بنفسك');
  });
  it('the text lookup keeps its identity until the language changes, so panels can use it in effect dependencies', () => {
    expect(read('components/admin/admin-lang.tsx')).toContain('[dict, lang]');
    expect(read('components/admin/block-dates.tsx')).toContain('[onUnauthorized, t]');
  });
});
