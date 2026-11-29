import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { SEC } from '@/lib/admin-panels-i18n';
import { BACKUP_COLLECTIONS } from '@/lib/backup';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
const FILES = ['csp-panel', 'client-errors-panel', 'admin-passkeys-panel', 'user-passkey-reset', 'revoke-sessions', 'backup-panel'].map((n) => `components/admin/${n}.tsx`);

describe('the security and backup panels: Arabic and English', () => {
  it('both languages filled, English without Arabic letters, same {placeholders}', () => {
    for (const [k, v] of Object.entries(SEC)) {
      expect(v.ar.length, k).toBeGreaterThan(0);
      expect(v.en.length, k).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), `${k} en has Arabic letters`).toBe(false);
      expect(placeholders(v.en), `${k} placeholders`).toBe(placeholders(v.ar));
    }
  });
  it('each panel reads the language, has no Arabic in code, and asks only for texts that exist', () => {
    for (const file of FILES) {
      const s = read(file);
      expect(s, file).toContain('useLabels(SEC)');
      expect(ARABIC.test(s.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')), `${file} still has Arabic`).toBe(false);
      for (const m of s.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in SEC, `${file} asks for "${m[1]}"`).toBe(true);
    }
  });
  it('every backup collection, error kind and passkey failure has a name, and the Arabic matches the server list', () => {
    for (const [k, label] of Object.entries(BACKUP_COLLECTIONS)) {
      expect(`col_${k}` in SEC, k).toBe(true);
      expect((SEC as Record<string, { ar: string }>)[`col_${k}`].ar, k).toBe(label);
    }
    for (const k of ['kind_render', 'kind_script', 'kind_promise', 'pk_cancelled', 'pk_duplicate', 'pk_limit', 'pk_origin', 'pk_generic']) expect(k in SEC, k).toBe(true);
  });
});
