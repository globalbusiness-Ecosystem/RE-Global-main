import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ADMINS } from '@/lib/admin-panels-i18n';
import { ROLE_LABELS } from '@/lib/admin-roles';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');

describe('the admins panel: Arabic and English', () => {
  it('both languages filled, English without Arabic letters, same {placeholders}', () => {
    for (const [k, v] of Object.entries(ADMINS)) {
      expect(v.ar.length, k).toBeGreaterThan(0);
      expect(v.en.length, k).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), `${k} en has Arabic letters`).toBe(false);
      expect(placeholders(v.en), `${k} placeholders`).toBe(placeholders(v.ar));
    }
  });
  it('the panel reads the language, has no Arabic in code, and asks only for texts that exist', () => {
    const s = read('components/admin/admins-panel.tsx');
    expect(s).toContain('useLabels(ADMINS)');
    expect(ARABIC.test(s.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n'))).toBe(false);
    for (const m of s.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in ADMINS, `asks for "${m[1]}"`).toBe(true);
  });
  it('every role has a name, and the Arabic is the same as the server role list', () => {
    const dict = ADMINS as Record<string, { ar: string; en: string }>;
    for (const [role, label] of Object.entries(ROLE_LABELS)) {
      expect(`role_${role}` in ADMINS, role).toBe(true);
      expect(dict[`role_${role}`].ar, role).toBe(label);
    }
  });
});
