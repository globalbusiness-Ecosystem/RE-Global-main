import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { surfaceData } from '../scripts/audit-surface-lib.mjs';
import { AUDIT, auditText } from '@/lib/audit-surface-data';
import { AUDS } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const SOURCES = [
  { name: 'Deal contract', path: 'contracts/deal/src/lib.rs' },
  { name: 'Shares contract', path: 'contracts/shares/src/lib.rs' },
  { name: 'Project register contract', path: 'contracts/project/src/lib.rs' },
].map((c) => ({ ...c, src: read(c.path) }));

describe('the screen shows what the code says', () => {
  it('the data file is exactly what the generator writes from the Rust source (run: node scripts/audit-surface.mjs)', () => {
    expect(read('lib/audit-surface.generated.json')).toBe(JSON.stringify(surfaceData(SOURCES), null, 2) + '\n');
  });
  it('the data the screen imports is that file, for every contract', () => {
    expect(AUDIT.contracts.map((c) => c.name)).toEqual(['Deal contract', 'Shares contract', 'Project register contract']);
    expect(AUDIT.contracts[2].anyone).toEqual(['extend_ttl']);
    expect(AUDIT.contracts[0].anyone).toEqual(['release', 'expire_dispute', 'cancel', 'claim', 'apply_token', 'apply_arbiters']);
    expect(AUDIT.contracts[1].anyone).toEqual(['apply_arbiters']);
    for (const c of AUDIT.contracts) expect(c.codeChange, c.name).toEqual([]);
  });
  it('the lists on the screen agree with the table and with the written document', () => {
    const doc = read('docs/AUDIT-SURFACE.md');
    for (const c of AUDIT.contracts) {
      expect(c.anyone).toEqual(c.entries.filter((e) => e.writes && (e.auth === 'none' || e.auth === 'conditional')).map((e) => e.name));
      expect(c.quorum).toEqual(c.entries.filter((e) => e.auth === 'quorum').map((e) => e.name));
      expect(doc).toContain(`State-changing functions that anyone may call (${c.anyone.length}): ${c.anyone.map((n) => '`' + n + '`').join(', ')}.`);
      expect(doc).toContain(`Functions that need the arbiter quorum (${c.quorum.length}): ${c.quorum.map((n) => '`' + n + '`').join(', ') || 'none'}.`);
    }
  });
  it('the copied text names every function with who may call it', () => {
    for (const c of AUDIT.contracts) {
      const text = auditText(c);
      for (const e of c.entries) expect(text, e.name).toContain(`${e.name} | ${e.auth} | ${e.writes ? 'changes state' : 'read only'}`);
      expect(text).toContain('Can change the contract code: none');
      expect(text.startsWith(`${c.name} (${c.path})`)).toBe(true);
    }
  });
});

describe('the tab', () => {
  it('is in the escrow section, reads nothing from the network and sends nothing', () => {
    expect(read('components/admin/escrow-tab.tsx')).toContain('<AuditSurfacePanel />');
    const p = read('components/admin/audit-surface-panel.tsx');
    expect(p).not.toMatch(/fetch\(|adminApi|method:/);
    expect(p).toContain('navigator.clipboard');
  });
  it('every word exists in both languages and every way of calling has its text', () => {
    for (const [k, w] of Object.entries(AUDS)) { expect(w.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(w.en), k).toBe(false); }
    for (const a of ['caller', 'admin', 'quorum', 'conditional', 'none', 'deploy']) expect((AUDS as Record<string, unknown>)[`w_${a}`], a).toBeTruthy();
    const used = new Set(AUDIT.contracts.flatMap((c) => c.entries.map((e) => e.auth)));
    for (const a of used) expect((AUDS as Record<string, unknown>)[`w_${a}`], a).toBeTruthy();
  });
});
