import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

type Step = { do: string; args?: Record<string, unknown>; expect?: string };
type Scenario = { id: string; contract: string; title: string; severity: string; setup?: Record<string, unknown>; steps: Step[] };

const read = (p: string) => readFileSync(p, 'utf8');
const files = readdirSync('contracts/scenarios').filter((f) => f.endsWith('.json')).sort();
const all: Scenario[] = files.flatMap((f) => JSON.parse(read(`contracts/scenarios/${f}`)) as Scenario[]);

const STEPS: Record<string, string[]> = {
  escrow: ['create', 'fund', 'approve', 'release', 'refund', 'dispute', 'resolve', 'pause', 'queue_arbiters', 'apply_arbiters', 'cancel_arbiters', 'time', 'assert_balance', 'assert_state', 'assert_solvent'],
  deal: ['create', 'fund', 'approve', 'release', 'refund', 'dispute', 'resolve', 'expire_dispute', 'cancel', 'pause', 'token_pause', 'lower_caps', 'queue_token', 'apply_token', 'cancel_token', 'queue_arbiters', 'apply_arbiters', 'cancel_arbiters', 'time', 'fuzz', 'assert_balance', 'assert_state', 'assert_milestone', 'assert_locked', 'assert_solvent', 'block', 'unblock', 'claim', 'assert_owed'],
  shares: ['transfer', 'deposit', 'claim', 'allow', 'disallow', 'pause', 'queue_arbiters', 'apply_arbiters', 'cancel_arbiters', 'time', 'fuzz', 'assert_balance', 'assert_claimable', 'assert_token_balance', 'assert_solvent'],
};

describe('security lab scenario catalog', () => {
  it('has well formed scenarios with unique ids', () => {
    expect(all.length).toBeGreaterThanOrEqual(30);
    const ids = new Set<string>();
    for (const s of all) {
      expect(ids.has(s.id), `${s.id} used twice`).toBe(false);
      ids.add(s.id);
      expect(['escrow', 'shares', 'deal']).toContain(s.contract);
      expect(['critical', 'high', 'medium', 'low']).toContain(s.severity);
      expect(s.title.length, s.id).toBeGreaterThan(10);
      expect(s.title.length, s.id).toBeLessThan(200);
      expect(s.steps.length, s.id).toBeGreaterThan(0);
      for (const st of s.steps) {
        expect(STEPS[s.contract], `${s.id}: ${st.do}`).toContain(st.do);
        if (st.expect) expect(st.expect, s.id).toMatch(/^(ok|error|error:[A-Za-z]+)$/);
      }
    }
  });
  it('covers the attacks that matter, per contract', () => {
    const crit = (c: string) => all.filter((s) => s.contract === c && s.severity === 'critical').length;
    expect(crit('escrow')).toBeGreaterThanOrEqual(6);
    expect(crit('shares')).toBeGreaterThanOrEqual(7);
    expect(crit('deal')).toBeGreaterThanOrEqual(10);
    expect(all.filter((s) => s.contract === 'deal').length).toBeGreaterThanOrEqual(25);
    const has = (id: string) => expect(all.some((s) => s.id === id), id).toBe(true);
    for (const id of ['esc-no-signature-no-action', 'esc-no-early-buyer-refund', 'esc-both-must-agree', 'esc-pause-never-traps-money', 'esc-arbiter-threshold',
      'sh-no-signature-no-action', 'sh-claim-never-blocked', 'sh-no-backdated-income', 'sh-fuzz-solvency', 'sh-fuzz-awkward-supply',
      'deal-no-signature-no-action', 'deal-split-100-in-three-exact', 'deal-seven-payees-one-unit', 'deal-resolve-any-split', 'deal-expire-dispute-after-60-days', 'deal-lowering-a-cap-never-stops-a-running-deal',
      'deal-pause-stops-new-but-never-exits', 'deal-arbiters-never-paid', 'deal-fuzz-money-conserved']) has(id);
  });
  it('every contract has a scenario that proves it needs signatures, and one that proves solvency', () => {
    for (const c of ['escrow', 'shares', 'deal']) {
      expect(all.some((s) => s.contract === c && s.setup?.auths === 'none'), `${c}: no unsigned-calls scenario`).toBe(true);
      expect(all.some((s) => s.contract === c && s.steps.some((st) => st.do === 'assert_solvent')), `${c}: no solvency check`).toBe(true);
    }
  });
});

describe('security lab wiring', () => {
  it('the workspace holds the lab and leaves the older registry contract alone', () => {
    const ws = read('contracts/Cargo.toml');
    expect(ws).toContain('"lab"');
    expect(ws).toContain('exclude = ["ownership-registry"]');
  });
  it('the CI runs the lab, tests the wasm files, and ties the report to their hashes', () => {
    const y = read('.github/workflows/contracts.yml');
    expect(y).toContain('cargo test --workspace');
    expect(y).toContain('sha256sum');
    expect(y).toContain('lab-report');
    expect(y).toMatch(/paths:\s*\['contracts\/\*\*'/);
    expect(y).toContain('permissions:\n  contents: read');
  });
  it('the shares contract has a supply limit', () => {
    expect(read('contracts/shares/src/lib.rs')).toContain('pub const MAX_SUPPLY: i128 = 1_000_000_000_000_000_000;');
  });
  it('the doc names the way the lab itself was tested', () => {
    const d = read('docs/CONTRACT-SECURITY-LAB.md');
    expect(d).toContain('mutation testing');
    expect(d).toContain('MAX_SUPPLY');
  });
});
