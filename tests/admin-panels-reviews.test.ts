import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { NOTIFY, POLICY, REVIEWS } from '@/lib/admin-panels-i18n';
import { notifyReadiness } from '@/lib/notify-readiness';
import { REVIEW_FILTERS } from '@/lib/review-filters';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');

const PANELS: [string, string[], Record<string, { ar: string; en: string }>][] = [
  ['REVIEWS', ['components/admin/review-stats.tsx', 'components/admin/reviews-panel.tsx'], REVIEWS],
  ['POLICY', ['components/admin/cancellation-settings.tsx'], POLICY],
  ['NOTIFY', ['components/admin/notify-panel.tsx'], NOTIFY],
];

describe('reviews, cancellation policy and notifications: Arabic and English', () => {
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
    for (const [name, files, dict] of PANELS) {
      for (const file of files) {
        const s = read(file);
        expect(s, file).toContain('useLabels(');
        expect(ARABIC.test(s.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')), `${file} still has Arabic text`).toBe(false);
        for (const m of s.matchAll(/\bt\('([A-Za-z_]+)'/g)) expect(m[1] in dict, `${file} asks for "${m[1]}" (${name})`).toBe(true);
      }
    }
  });
  it('every review filter and every notification check has a name and a fix in both languages', () => {
    for (const f of REVIEW_FILTERS) expect(`filter_${f}` in REVIEWS, f).toBe(true);
    for (const i of notifyReadiness({ mailConfigured: false, adminEmailValid: false, cronSecretOk: false }).items) {
      expect(`item_${i.id}` in NOTIFY, i.id).toBe(true);
      expect(`fix_${i.id}` in NOTIFY, i.id).toBe(true);
    }
  });
  it('every error code of the test-mail route has a message', () => {
    const route = read('app/api/admin/notify-test/route.ts');
    for (const code of ['mail-not-configured', 'admin-email-missing', 'send-failed']) {
      expect(route, code).toContain(code);
      expect(`err_${code.replace(/-/g, '_')}` in NOTIFY, code).toBe(true);
    }
  });
  it('the cancellation preview follows the chosen language', () => {
    expect(read('components/admin/cancellation-settings.tsx')).toContain('policyText(lang, p)');
  });
});
