import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const wf = readFileSync(join(process.cwd(), '.github/workflows/mutation.yml'), 'utf8');

describe('the monthly mutation test workflow', () => {
  it('runs by hand and every month', () => {
    expect(wf).toContain('workflow_dispatch');
    expect(wf).toMatch(/cron: '\d+ \d+ 1 \* \*'/);
  });
  it('covers the deal, shares and escrow contracts side by side', () => {
    for (const n of ['deal', 'shares', 'escrow']) expect(wf).toContain(`name: ${n}`);
    expect(wf).toContain("'^sh-'");
    expect(wf).toContain("'^esc-'");
    expect(wf).toContain('fail-fast: false');
  });
  it('fails when a bug is not caught and keeps the log', () => {
    expect(wf).toContain('exit ${PIPESTATUS[0]}');
    expect(wf).toContain('upload-artifact');
  });
  it('holds no key, no secret and no write permission, and sends nothing', () => {
    expect(wf).toContain('contents: read');
    expect(wf).not.toMatch(/secrets\./);
    expect(wf).not.toMatch(/curl|--send|stellar/);
  });
  it('the three groups together are every mutation of the lab', () => {
    const ids = ['deal', 'shares', 'escrow'].flatMap((c) => (JSON.parse(readFileSync(join(process.cwd(), `contracts/mutations/${c}.json`), 'utf8')) as { id: string }[]).map((m) => m.id));
    const sh = ids.filter((i) => i.startsWith('sh-')).length;
    const esc = ids.filter((i) => i.startsWith('esc-')).length;
    expect(sh).toBeGreaterThanOrEqual(28);
    expect(esc).toBeGreaterThanOrEqual(25);
    expect(ids.length - sh - esc).toBeGreaterThanOrEqual(26);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
