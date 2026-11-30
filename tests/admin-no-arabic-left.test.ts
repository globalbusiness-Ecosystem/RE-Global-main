import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ADMUI } from '@/lib/admin-panels-i18n';

const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });

// The sub-tab and tab bars keep an Arabic label only as a fallback; the shown label comes from the language files by id.
const FALLBACK = /\bid: '[a-z-]+', icon:/;
const FILES = [...walk('components/admin'), ...walk('app/admin')];

describe('the admin has no Arabic left in code', () => {
  it('only comments and the tab-bar fallbacks contain Arabic letters', () => {
    const leaks: string[] = [];
    for (const f of FILES) {
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (ARABIC.test(line) && !line.trim().startsWith('//') && !FALLBACK.test(line)) leaks.push(`${f}:${i + 1}`);
      });
    }
    expect(leaks).toEqual([]);
  });
  it('the shared texts used by the admin shell exist in both languages', () => {
    for (const [k, v] of Object.entries(ADMUI)) {
      expect(v.ar.length, k).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), `${k} en has Arabic letters`).toBe(false);
    }
    expect((ADMUI.idle_msg.ar.match(/\{\w+\}/g) ?? []).join()).toBe((ADMUI.idle_msg.en.match(/\{\w+\}/g) ?? []).join());
  });
  it('the idle warning follows the language', () => {
    const s = readFileSync('components/admin/idle-guard.tsx', 'utf8');
    expect(s).toContain('useLabels(ADMUI)');
    expect(s).toContain('dir={dirOf(lang)}');
  });
});
