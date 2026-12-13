import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

// The network refused the first real extension with txInsufficientFee: the inclusion fee must be at least 100000 stroops (0.01 Pi).
// BASE_FEE (100) is below that, so the scripts that send use the same default as the other scripts (200000, INCLUSION_FEE overrides it).
describe('the scripts that extend storage pay an inclusion fee the network accepts', () => {
  const files = ['scripts/ttl-extend.mjs', 'scripts/ttl-extend-all.mjs'].filter((f) => existsSync(f));
  it('has at least the single script', () => { expect(files).toContain('scripts/ttl-extend.mjs'); });
  for (const f of files) {
    it(`${f} does not use BASE_FEE and defaults to 200000`, () => {
      const s = readFileSync(f, 'utf8');
      expect(s).not.toMatch(/\bBASE_FEE\b/);
      expect(s).toContain("process.env.INCLUSION_FEE || '200000'");
      expect(s).toMatch(/fee: FEE,/);
    });
  }
  it('the other scripts use the same default, so the three agree', () => {
    for (const f of ['scripts/arbiter-invoke.mjs', 'scripts/pi-deploy.mjs']) expect(readFileSync(f, 'utf8')).toContain("process.env.INCLUSION_FEE || '200000'");
  });
});
