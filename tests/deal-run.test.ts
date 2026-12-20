import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JRN, WLT } from '@/lib/admin-panels-i18n';
import { SIGNED_TX_EVENT } from '@/lib/tx-prefill';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const code = (p: string) => read(p).split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

describe('the one-touch button', () => {
  const b = code('components/admin/deal-run-button.tsx');
  it('only builds and signs: it holds no key, never sends, and hands the result to the send card', () => {
    expect(b).not.toMatch(/secret|Keypair|\.sign\(|stellar-sdk|node:crypto|tx-submit|sendTransaction|action: 'send'/i);
    expect(b).toContain("'/api/admin/tx-build'");
    expect(b).toContain('signEnvelope');
    expect(b).toContain('SIGNED_TX_EVENT');
    expect(SIGNED_TX_EVENT).toBe('signed-tx-ready');
  });
  it('stops before signing when the simulation fails or other signatures are needed', () => {
    expect(b.indexOf("simulation !== 'ok'")).toBeGreaterThan(-1);
    expect(b.indexOf("simulation !== 'ok'")).toBeLessThan(b.indexOf('signEnvelope(api'));
    expect(b.indexOf('needsAuth')).toBeLessThan(b.indexOf('signEnvelope(api'));
    // a refused simulation has no transaction: it must be reported as a refusal (with the contract's reason), not as a failure to prepare
    expect(b.indexOf("simulation !== 'ok'")).toBeLessThan(b.indexOf('!r.xdr'));
    expect(b).toContain('r.contractError');
  });
  it('is shown only to the wallet that must act (or for steps anyone may do)', () => {
    const j = code('components/admin/deal-journey-card.tsx');
    expect(j).toContain("wallet.status === 'connected'");
    expect(j).toContain("a.role === 'anyone'");
    expect(j).toContain('a.who === wallet.address');
    expect(j).toContain('<DealRunButton');
  });
  it('has every text in both languages', () => {
    for (const k of ['run', 'running', 'runFailed', 'runRefused', 'runNeedsAuth', 'runSigned']) {
      const v = (JRN as Record<string, { ar: string; en: string }>)[k]; expect(v?.ar, k).toBeTruthy(); expect(v?.en, k).toBeTruthy();
    }
    for (const m of b.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in JRN, m[1]).toBe(true);
    for (const m of b.matchAll(/\btw\('([A-Za-z_0-9]+)'/g)) expect(m[1] in WLT, m[1]).toBe(true);
  });
});
