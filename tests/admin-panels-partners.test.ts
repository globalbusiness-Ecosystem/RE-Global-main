import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { PARTNERS } from '@/lib/admin-panels-i18n';
import { PARTNER_ROLES, PARTNER_STATUSES, COMMISSION_STATUSES } from '@/lib/partners';
import { PROJECT_STATUSES } from '@/lib/partner-projects';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');

const FILES = [
  'components/admin/partner-applications-panel.tsx',
  'components/admin/partner-program-settings.tsx',
  'components/admin/partner-commissions-panel.tsx',
  'components/admin/partner-referrals-panel.tsx',
  'components/admin/partner-projects-panel.tsx',
];

describe('the partner panels: Arabic and English', () => {
  it('both languages filled, English without Arabic letters, same {placeholders}', () => {
    for (const [k, v] of Object.entries(PARTNERS)) {
      expect(v.ar.length, `${k} ar`).toBeGreaterThan(0);
      expect(v.en.length, `${k} en`).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), `${k} en has Arabic letters`).toBe(false);
      expect(placeholders(v.en), `${k} placeholders`).toBe(placeholders(v.ar));
    }
  });
  it('each panel reads the language, keeps no Arabic letters in its code, and only asks for texts that exist', () => {
    for (const file of FILES) {
      const s = read(file);
      expect(s, file).toContain('useLabels(PARTNERS)');
      expect(ARABIC.test(s.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')), `${file} still has Arabic text`).toBe(false);
      for (const m of s.matchAll(/\bt\('([A-Za-z_]+)'/g)) expect(m[1] in PARTNERS, `${file} asks for "${m[1]}"`).toBe(true);
    }
  });
  it('every role, partner status, commission status and project status has a name', () => {
    for (const r of PARTNER_ROLES) expect(`role_${r}` in PARTNERS, r).toBe(true);
    for (const s of PARTNER_STATUSES) expect(`pstatus_${s}` in PARTNERS, s).toBe(true);
    for (const s of COMMISSION_STATUSES) expect(`cstatus_${s}` in PARTNERS, s).toBe(true);
    for (const s of PROJECT_STATUSES) expect(`jstatus_${s}` in PARTNERS, s).toBe(true);
    for (const k of ['apartment', 'villa', 'land', 'commercial', 'hotel', 'other']) expect(`kind_${k}` in PARTNERS, k).toBe(true);
  });
  it('the step buttons only use texts that exist', () => {
    for (const f of ['components/admin/partner-applications-panel.tsx', 'components/admin/partner-projects-panel.tsx']) {
      for (const m of read(f).matchAll(/label: '([A-Za-z]+)'/g)) expect(m[1] in PARTNERS, `${f} button "${m[1]}"`).toBe(true);
    }
  });
  it('dates, money and countries follow the chosen language', () => {
    for (const f of FILES) {
      for (const line of read(f).split('\n').filter((l) => /fmtDate\(|formatMoney\(/.test(l) && !l.includes('import'))) expect(line, f).toContain('lang');
    }
    expect(read('components/admin/partner-projects-panel.tsx')).toContain('COUNTRIES[p.country]?.[lang]');
  });
});
