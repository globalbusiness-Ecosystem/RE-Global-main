import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { formatDate, formatDateTime, formatMoney, formatNumber } from '@/lib/format';

const LANGS = ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh'];
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (n === 'node_modules' || n.startsWith('.')) return [];
  return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
});
const files = ['app', 'components', 'lib'].flatMap(walk).filter((p) => p !== join('lib', 'format.ts'));
const code = (src: string) => src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
const isNative = (s: string) => Array.from(s).some((c) => { const n = c.charCodeAt(0); return (n >= 0x660 && n <= 0x669) || (n >= 0x6f0 && n <= 0x6f9); });

describe('numbers and dates look the same everywhere: one place (lib/format.ts) decides', () => {
  it('no call to toLocaleString, toLocaleDateString or toLocaleTimeString is left without a language (it would follow the visitor’s device, so the same price reads differently)', () => {
    const bare: string[] = [];
    for (const f of files) {
      const m = code(readFileSync(f, 'utf8')).match(/\.toLocale(?:String|DateString|TimeString)\(\s*\)/g);
      if (m) bare.push(`${f} x${m.length}`);
    }
    expect(bare).toEqual([]);
  });
  it('no call asks for the native Arabic or Urdu digits: prices and contract amounts use 0-9 in every language', () => {
    const native: string[] = [];
    for (const f of files) {
      const m = code(readFileSync(f, 'utf8')).match(/\.toLocale\w+\(\s*['"`](?:ar|ur|fa)(?:-[A-Za-z]+)?['"`]/g);
      if (m) native.push(`${f} x${m.length}`);
    }
    expect(native).toEqual([]);
  });
  it('the shared functions give 0-9 digits in all seven languages (numbers, money and dates)', () => {
    for (const l of LANGS) {
      for (const s of [formatNumber(1234567.5, l), formatMoney(1999.5, 'USD', l), formatMoney(1999.5, 'PI', l), formatDate('2026-10-18T12:00:00Z', l, 'UTC'), formatDateTime('2026-10-18T12:00:00Z', l, 'UTC')]) {
        expect(isNative(s), `${l}: ${s}`).toBe(false);
        expect(/[0-9]/.test(s), `${l}: ${s}`).toBe(true);
      }
    }
  });
  it('a number that is not a number reads as a dash, never as NaN', () => {
    for (const l of LANGS) { expect(formatNumber(undefined, l)).toBe('—'); expect(formatNumber('abc', l)).toBe('—'); expect(formatNumber(NaN, l)).toBe('—'); }
  });
});
