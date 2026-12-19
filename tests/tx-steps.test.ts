import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { xdr, Address, scValToNative } from '@stellar/stellar-sdk';
import { buildStep, contractErrorName, STEPS, STEP_IDS, MAX_PAYEES, type StepId } from '@/lib/tx-steps';
import { scValOf } from '@/lib/tx-build-server';
import { TXB } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const BUYER = 'GA5XD4MINYVVLGCNASLDIP2C23BD6UD4J5AOYX2C6JDAMTKYDYICOOQJ';
const PAYEE = 'GCK5NPM2EJIVHGJAO5GOMZEVULHCPCPMVNB3PFTHGD4SJ4TXXHWTRDLA';
const FEE = 'GDVEU3DD4KOFECV66VIHWEZOYX4ZKR3WV27L464SIIPOU2IUI3JCZA57';
const TOKEN = 'CBZCWZGZRX36OQXWL3QCH5XOON5EY5PPWEGMXINESZ37BXRLZK5WVC4D';
const NOW = 1_800_000_000;
const create = { buyer: BUYER, token: TOKEN, payees: `${PAYEE}:10000`, remainder: '0', milestones: '10000000', deadline_days: '30', fee_bps: '100', fee_to: FEE };

describe('the typed arguments of each step', () => {
  it('create: the arguments follow the contract signature (buyer, token, payees, remainder, milestones, deadline, fee_bps, fee_to)', () => {
    const b = buildStep('create', create, NOW);
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    expect(b.fn).toBe('create');
    expect(b.args.map((a) => a.t)).toEqual(['address', 'address', 'vec_payee', 'u32', 'vec_i128', 'u64', 'u32', 'address']);
    expect(b.args[5]).toEqual({ t: 'u64', v: String(NOW + 30 * 86400) });
    expect(b.actors).toEqual([BUYER]);
  });
  it('fund, approve, dispute, release, resolve, set_paused', () => {
    expect(buildStep('fund', { deal: '2' }, NOW)).toEqual({ ok: true, fn: 'fund', args: [{ t: 'u64', v: '2' }], actors: [] });
    expect(buildStep('approve', { deal: '2', milestone: '0', who: PAYEE }, NOW)).toEqual({ ok: true, fn: 'approve', args: [{ t: 'u64', v: '2' }, { t: 'u32', v: '0' }, { t: 'address', v: PAYEE }], actors: [PAYEE] });
    expect(buildStep('release', { deal: '2', milestone: '0' }, NOW).ok).toBe(true);
    const r = buildStep('resolve', { deal: '1', buyer_part: '0', signers: `${PAYEE}\n${FEE}` }, NOW);
    expect(r.ok && r.args[1]).toEqual({ t: 'i128', v: '0' });
    expect(r.ok && r.actors).toEqual([PAYEE, FEE]);
    expect(buildStep('set_paused', { paused: 'true', signers: `${PAYEE},${FEE}` }, NOW).ok).toBe(true);
  });
  it('every step has a name and a hint in both languages, and every field a label', () => {
    for (const s of STEP_IDS) {
      expect(`s_${s}` in TXB, s).toBe(true); expect(`h_${s}` in TXB, s).toBe(true);
      for (const f of STEPS[s].fields) expect(`f_${f.key}` in TXB, f.key).toBe(true);
    }
  });
});

describe('what is refused before the network is asked', () => {
  const code = (step: StepId, input: Record<string, string>, key: string) => { const b = buildStep(step, input, NOW); return b.ok ? 'ok' : b.errors.find((e) => e.key === key)?.code; };
  it('empty, wrong addresses, wrong numbers', () => {
    expect(code('fund', {}, 'deal')).toBe('required');
    expect(code('fund', { deal: '0' }, 'deal')).toBe('bad_number');
    expect(code('fund', { deal: '1e3' }, 'deal')).toBe('bad_number');
    expect(code('fund', { deal: '18446744073709551616' }, 'deal')).toBe('bad_number');
    expect(code('approve', { deal: '1', milestone: '0', who: TOKEN }, 'who')).toBe('bad_account');
    expect(code('create', { ...create, token: BUYER }, 'token')).toBe('bad_contract');
  });
  it('amounts must be positive whole numbers; the buyer part may be 0', () => {
    expect(code('create', { ...create, milestones: '0' }, 'milestones')).toBe('bad_amount');
    expect(code('create', { ...create, milestones: '1.5' }, 'milestones')).toBe('bad_amount');
    expect(code('create', { ...create, milestones: '-3' }, 'milestones')).toBe('bad_amount');
    expect(code('resolve', { deal: '1', buyer_part: '-1', signers: PAYEE }, 'buyer_part')).toBe('bad_amount');
  });
  it('payees: shares must add to 10000, no repeats, the buyer cannot be a payee, the remainder index must exist', () => {
    expect(code('create', { ...create, payees: `${PAYEE}:5000` }, 'payees')).toBe('bad_bps_sum');
    expect(code('create', { ...create, payees: `${PAYEE}:5000\n${PAYEE}:5000` }, 'payees')).toBe('duplicate');
    expect(code('create', { ...create, payees: `${BUYER}:10000` }, 'payees')).toBe('bad_payee');
    expect(code('create', { ...create, payees: `${PAYEE}:abc` }, 'payees')).toBe('bad_payee');
    expect(code('create', { ...create, remainder: '1' }, 'remainder')).toBe('range');
    const many = Array.from({ length: MAX_PAYEES + 1 }, () => `${PAYEE}:1`).join('\n');
    expect(code('create', { ...create, payees: many }, 'payees')).toBe('too_many');
  });
  it('fee at most 5%, deadline 1 to 180 days, a choice for pause, no repeated arbiters', () => {
    expect(code('create', { ...create, fee_bps: '501' }, 'fee_bps')).toBe('range');
    expect(code('create', { ...create, deadline_days: '0' }, 'deadline_days')).toBe('range');
    expect(code('create', { ...create, deadline_days: '181' }, 'deadline_days')).toBe('range');
    expect(code('set_paused', { paused: 'maybe', signers: PAYEE }, 'paused')).toBe('bad_choice');
    expect(code('resolve', { deal: '1', buyer_part: '0', signers: `${PAYEE}\n${PAYEE}` }, 'signers')).toBe('duplicate');
  });
});

describe('the values the contract receives', () => {
  it('a payee is a struct: a map with the keys addr and bps in that order; amounts are 128-bit', () => {
    const v = scValOf({ t: 'vec_payee', v: [{ addr: PAYEE, bps: 10000 }] });
    const first = v.vec()![0];
    expect(first.switch().name).toBe('scvMap');
    expect(first.map()!.map((e) => e.key().sym().toString())).toEqual(['addr', 'bps']);
    expect(scValToNative(first)).toEqual({ addr: PAYEE, bps: 10000 });
    expect(scValOf({ t: 'i128', v: '10000000' }).switch().name).toBe('scvI128');
    expect(scValToNative(scValOf({ t: 'i128', v: '10000000' }))).toBe(BigInt(10000000));
    expect(scValOf({ t: 'u64', v: '7' }).switch().name).toBe('scvU64');
    expect(scValOf({ t: 'address', v: PAYEE }).address().toString()).toBe(new Address(PAYEE).toScAddress().toString());
    expect(xdr.ScVal.fromXDR(scValOf({ t: 'bool', v: true }).toXDR()).b()).toBe(true);
  });
});

describe('failures read in plain words', () => {
  it('names the contract error, and #13 keeps its second meaning', () => {
    expect(contractErrorName('HostError: Error(Contract, #12)')).toBe('BadSigners');
    expect(contractErrorName('Error(Contract, #13)')).toBe('BadConfig');
    expect(contractErrorName('Error(Contract, #99)')).toBe('#99');
    expect(contractErrorName('something else')).toBeNull();
    for (const n of ['BadSigners', 'BadConfig', 'OverCap', 'WrongState']) expect(`c_${n}` in TXB, n).toBe(true);
  });
});

describe('it builds and simulates only, and never holds a key or sends', () => {
  it('server, route and card hold no key and never send', () => {
    for (const f of ['lib/tx-build-server.ts', 'lib/tx-steps.ts', 'app/api/admin/tx-build/route.ts', 'components/admin/tx-build-card.tsx']) {
      expect(read(f), f).not.toMatch(/Keypair|secret|sendTransaction|signTransaction|\.sign\(|fromSecret/i);
    }
    const s = read('lib/tx-build-server.ts');
    expect(s).toContain('simulateTransaction'); expect(s).toContain('assembleTransaction');
    expect(read('app/api/admin/tx-build/route.ts')).toContain('isAdminRequest');
    expect(read('app/api/admin/tx-build/route.ts')).toContain('Not a listed deal contract');
  });
  it('every text the card uses exists, and the escrow contract page shows the card', () => {
    const c = read('components/admin/tx-build-card.tsx');
    for (const m of c.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in TXB, m[1]).toBe(true);
    for (const [k, v] of Object.entries(TXB)) { expect(v.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(v.en), k).toBe(false); }
    expect(read('components/admin/lab-contract-pages.tsx')).toContain('<TxBuildCard contractId={contractId}');
  });
});
