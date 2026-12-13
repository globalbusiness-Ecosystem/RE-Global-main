import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { GOLIVE } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const y = read('.github/workflows/contracts.yml');
const W = GOLIVE as Record<string, { ar: string; en: string }>;

describe('the lab can be started by hand and refreshes itself, so the screen can get its report', () => {
  it('runs on a push that touches the contracts, by hand (Run workflow) and once a week', () => {
    expect(y).toMatch(/\n  workflow_dispatch:\n/);
    expect(y).toMatch(/\n  schedule:\n\s+- cron: '[0-9*\/ ,-]+'\n/);
    expect(y).toMatch(/paths:\s*\['contracts\/\*\*'/);
  });
  it('sends the report from main on all three ways of running, and never from a pull request', () => {
    const step = y.slice(y.indexOf('- name: Send the report'));
    const cond = step.split('\n').find((l) => l.trim().startsWith('if:')) ?? '';
    for (const e of ["'push'", "'workflow_dispatch'", "'schedule'"]) expect(cond, e).toContain(e);
    expect(cond).toContain("github.ref == 'refs/heads/main'");
    expect(cond).not.toContain('pull_request');
    expect(y).not.toContain('pull_request_target');
  });
  it('still reads only, and the secrets are used only in the sending step', () => {
    expect(y).toContain('permissions:\n  contents: read');
    expect((y.match(/secrets\.LAB_REPORT_SECRET/g) ?? []).length).toBe(1);
    expect((y.match(/secrets\.LAB_REPORT_URL/g) ?? []).length).toBe(1);
  });
  it('the hint on the screen and the docs tell the owner how: the Run workflow button', () => {
    expect(W.h_report_received.ar).toContain('Run workflow'); expect(W.h_report_received.en).toContain('Run workflow');
    expect(read('docs/GO-LIVE-CHECKLIST.md')).toContain('Run workflow');
    expect(read('docs/CONTRACT-SECURITY-LAB.md')).toContain('workflow_dispatch');
  });
});
