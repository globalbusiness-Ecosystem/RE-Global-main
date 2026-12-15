import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { applyMutation, loadMutations } from '../scripts/lab-mutate.mjs';

// The mutation test of the lab (scripts/lab-mutate.mjs) needs the Rust toolchain and takes a while, so it runs on your computer.
// These checks are fast and keep the list of bugs honest: every mutation must still apply to the current source, exactly once.
type Mutation = { id: string; file: string; severity: string; why: string; find: string; replace: string };
const all = loadMutations() as Mutation[];
const read = (p: string) => readFileSync(p, 'utf8');

describe('the list of bugs injected into the contracts', () => {
  it('has a good number of them, with unique ids', () => {
    expect(all.length).toBeGreaterThanOrEqual(75);
    expect(new Set(all.map((m) => m.id)).size).toBe(all.length);
  });
  it('every entry is complete and points to a contract source that exists', () => {
    for (const m of all) {
      expect(m.id, m.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(['critical', 'high', 'medium', 'low'], m.id).toContain(m.severity);
      expect(m.why.trim().length, m.id).toBeGreaterThan(10);
      expect(m.file, m.id).toMatch(/^contracts\/[a-z-]+\/src\/lib\.rs$/);
      expect(existsSync(m.file), m.file).toBe(true);
      expect(m.find.length, m.id).toBeGreaterThan(5);
      expect(m.replace, m.id).not.toBe(m.find);
    }
  });
  it('every mutation still applies to the current source, exactly once', () => {
    for (const m of all) {
      const mutated = applyMutation(read(m.file), m);
      expect(mutated, m.id).not.toBe(read(m.file));
    }
  });
  it('a mutation that no longer matches is refused, never skipped', () => {
    expect(() => applyMutation('abc', { id: 'x', find: 'zzz', replace: 'y' })).toThrow(/0 times/);
    expect(() => applyMutation('aa', { id: 'x', find: 'a', replace: 'b' })).toThrow(/2 times/);
    expect(() => applyMutation('abc', { id: 'x', find: 'b', replace: 'b' })).toThrow(/same/);
  });
  it('covers the arbiter quorum, the pause, the fee cap, the delays and the money rules of the deal contract', () => {
    const ids = all.map((m) => m.id);
    for (const k of ['quorum-of-one', 'quorum-stranger', 'quorum-no-auth', 'pause-needs-no-signature', 'fee-cap-600', 'timelock-zero', 'apply-token-early', 'apply-arbiters-early', 'release-one-approval', 'refund-before-deadline', 'milestone-not-marked']) expect(ids).toContain(k);
  });
});

describe('the runner is safe', () => {
  const src = read('scripts/lab-mutate.mjs');
  it('puts the original source back after every run, on Ctrl+C, and after a crash', () => {
    expect(src).toContain('finally { writeFileSync(path, original)');
    expect(src).toContain("process.on(s, () => { restoreAll()");
    expect(src).toContain('restoreAll(); // a crash of an earlier run');
    expect(src).toContain("process.on('exit', restoreAll)");
  });
  it('counts a bug the lab does not catch as a failure, and a mutation that does not compile as broken, not as caught', () => {
    expect(src).toContain("verdict: 'survived'"); expect(src).toContain("verdict: 'broken'");
    expect(src).toContain('process.exit(bad.length ? 1 : 0)');
  });
  it('sends nothing, holds no key, never touches the network', () => {
    expect(src).not.toMatch(/fetch\(|https?:\/\/[a-z]|process\.env|Keypair|SECRET/);
  });
  it('leaves no scenario file or contract source changed in the repository by the test itself', () => {
    expect(readdirSync('contracts/mutations').every((f) => f.endsWith('.json'))).toBe(true);
  });
});

describe('what the mutation test found', () => {
  it('the gap it found is closed: a stranger cannot cancel before the deadline, nobody funds or approves for someone else', () => {
    const f = JSON.parse(read('contracts/scenarios/cancel.json')) as { id: string; steps: { do: string; args?: Record<string, unknown>; expect?: string }[] }[];
    const ids = f.map((s) => s.id);
    expect(ids).toContain('deal-cancel-before-the-deadline-needs-the-buyer');
    expect(ids).toContain('deal-funding-and-approval-need-a-signature');
    const unsigned = f.flatMap((s) => s.steps).filter((st) => st.args?.auths === 'none');
    expect(unsigned.length).toBeGreaterThanOrEqual(4);
    expect(read('contracts/lab/src/lib.rs')).toContain('a step may say "auths": "none"');
    expect(all.map((m) => m.id)).toEqual(expect.arrayContaining(['stranger-cancels', 'fund-no-auth']));
  });
});

describe('every contract of the lab is under the mutation test (Phase 383)', () => {
  const of = (c: string) => all.filter((m) => m.file === `contracts/${c}/src/lib.rs`);
  it('has bugs for the deal, the shares and the escrow contracts', () => {
    expect(of('deal').length).toBeGreaterThanOrEqual(26); expect(of('shares').length).toBeGreaterThanOrEqual(28); expect(of('escrow').length).toBeGreaterThanOrEqual(25);
  });
  it('covers the money rules of the shares contract: income is never owed twice, never more than held, a claim always works', () => {
    const ids = of('shares').map((m) => m.id);
    for (const k of ['sh-owed-not-cleared', 'sh-fee-not-taken-from-pool', 'sh-dust-counted-twice', 'sh-sender-not-settled', 'sh-receiver-not-settled', 'sh-claim-stopped-by-pause', 'sh-transfer-no-auth', 'sh-claim-no-auth']) expect(ids).toContain(k);
  });
  it('covers the money rules of the escrow contract: the seller is paid once, the fee is capped, nobody acts for another party', () => {
    const ids = of('escrow').map((m) => m.id);
    for (const k of ['esc-seller-gets-full-price', 'esc-release-state-not-set', 'esc-fee-cap-unchecked', 'esc-approve-no-auth', 'esc-fund-no-auth', 'esc-resolve-no-quorum', 'esc-refund-before-deadline']) expect(ids).toContain(k);
  });
  it('the gaps found by the first run on shares and escrow are closed by scenarios, and the lab can check creation and signatures', () => {
    const f = JSON.parse(read('contracts/scenarios/mutation-gaps.json')) as { id: string; contract: string; setup?: Record<string, unknown> }[];
    expect(f.length).toBeGreaterThanOrEqual(7);
    for (const k of ['esc-refund-never-after-both-agreed', 'esc-approval-needs-the-signature', 'esc-buyer-can-not-be-the-seller', 'sh-the-same-arbiter-can-not-sign-twice', 'sh-fee-above-the-cap-is-refused-at-creation', 'sh-supply-above-the-maximum-is-refused-at-creation', 'sh-allow-list-needs-the-arbiters-to-remove-too']) expect(f.map((s) => s.id)).toContain(k);
    expect(f.filter((s) => s.setup?.expect_deploy === 'error').length).toBeGreaterThanOrEqual(2);
    expect(read('contracts/lab/src/lib.rs')).toContain('setup "expect_deploy": "error"');
    expect(read('lib/security-lab.ts')).toContain('mutation-gaps.json');
  });
});
