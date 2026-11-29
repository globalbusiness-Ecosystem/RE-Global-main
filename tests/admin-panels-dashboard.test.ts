import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { DASH } from '@/lib/admin-panels-i18n';
import { AUDIT_LABELS, AUDIT_LABELS_EN, auditLabel } from '@/lib/audit-labels';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
const FILES = ['components/admin/dashboard-tab.tsx', 'components/admin/activity-log.tsx', 'components/admin/listing-reports-panel.tsx'];

describe('the dashboard tab: Arabic and English', () => {
  it('both languages filled, English without Arabic letters, same {placeholders}', () => {
    for (const [k, v] of Object.entries(DASH)) {
      expect(v.ar.length, k).toBeGreaterThan(0);
      expect(v.en.length, k).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), `${k} en has Arabic letters`).toBe(false);
      expect(placeholders(v.en), `${k} placeholders`).toBe(placeholders(v.ar));
    }
  });
  it('each screen reads the language, has no Arabic in code, and asks only for texts that exist', () => {
    for (const file of FILES) {
      const s = read(file);
      expect(s, file).toContain('useLabels(DASH)');
      expect(ARABIC.test(s.split('\n').filter((l) => !l.trim().startsWith('//') && !/\bid: '[a-z]+', icon:/.test(l) && !/^\s*id: '[a-z]+', icon:/.test(l)).join('\n')), `${file} still has Arabic`).toBe(false);
      for (const m of s.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in DASH, `${file} asks for "${m[1]}"`).toBe(true);
    }
  });
  it('every report reason has a name', () => {
    for (const r of ['illegal', 'scam', 'misleading', 'inappropriate', 'copyright', 'other']) expect(`reason_${r}` in DASH, r).toBe(true);
  });
  it('audit labels exist in English for every action, with no Arabic letters', () => {
    expect(Object.keys(AUDIT_LABELS_EN).sort()).toEqual(Object.keys(AUDIT_LABELS).sort());
    for (const [k, v] of Object.entries(AUDIT_LABELS_EN)) expect(ARABIC.test(v), k).toBe(false);
    expect(auditLabel('no-such-action', 'en')).toBe('no-such-action');
  });
});
