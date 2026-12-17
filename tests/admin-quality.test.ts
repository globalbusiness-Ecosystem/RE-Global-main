import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// A ratchet for the whole admin (calls through the admin's own dialog, fb.confirm, are not counted): these numbers may only go down.
// When a screen moves to the admin's own dialog (useFeedback) lower the limit here; a new screen that brings back a browser box
// or an unsafe link fails this test.
const root = process.cwd();
const files = [
  ...readdirSync(join(root, 'components/admin')).filter((f) => f.endsWith('.tsx')).map((f) => `components/admin/${f}`),
  'app/admin/page.tsx', 'app/admin/security/page.tsx',
];
const code = (f: string) => readFileSync(join(root, f), 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
const count = (re: RegExp, skip: string[] = []) => files.filter((f) => !skip.includes(f)).reduce((n, f) => n + (code(f).match(re)?.length ?? 0), 0);
const SKIP = ['components/admin/admin-feedback.tsx']; // its fallback to the browser's own boxes is on purpose

describe('admin quality ratchet', () => {
  it('browser boxes (alert / confirm / prompt) only go down', () => {
    expect(count(/(?<![\w.])(?:window\.)?alert\(/g, SKIP)).toBeLessThanOrEqual(11);
    expect(count(/(?<![\w.])(?:window\.)?confirm\(/g, SKIP)).toBeLessThanOrEqual(21);
    expect(count(/(?<![\w.])(?:window\.)?prompt\(/g, SKIP)).toBeLessThanOrEqual(4);
  });
  it('every link that opens a new tab says noopener or noreferrer', () => {
    for (const f of files) for (const m of code(f).matchAll(/target="_blank"([^>]*)>/g)) expect(/noopener|noreferrer/.test(m[1]), f).toBe(true);
  });
  it('no image without alt text, no clickable div or span', () => {
    expect(count(/<img\b(?![^>]*\balt=)[^>]*>/g)).toBe(0);
    expect(count(/<(div|span)\b[^>]*\bonClick=/g)).toBe(0);
  });
  it('loose "any" types only go down', () => {
    expect(count(/:\s*any\b|<any>|as any/g)).toBeLessThanOrEqual(50);
  });
  it('no admin screen reads a secret or signs a chain transaction in the browser', () => {
    expect(count(/PI_ISSUER_SECRET|DEPLOYER_SECRET|secretKey|Keypair\.fromSecret/g)).toBe(0);
  });
});
