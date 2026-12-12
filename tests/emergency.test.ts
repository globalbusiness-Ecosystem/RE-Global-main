import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { StrKey } from '@stellar/stellar-sdk';
import { ACTIONS, actionsFor, effectKeys, emergencyCommands, needsToken, pickSigners, type Action, type ContractKind } from '@/lib/emergency';
import { parseEntryPoints } from '../scripts/audit-surface-lib.mjs';
import { buildArgs } from '../scripts/arbiter-lib.mjs';
import { EMRG } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const C = StrKey.encodeContract(Buffer.alloc(32, 7));
const T = StrKey.encodeContract(Buffer.alloc(32, 9));
const A1 = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 1));
const A2 = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 2));
const A3 = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 3));
const cfg = { arbiters: [A1, A2, A3], threshold: 2 };
const K4 = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 4));
const base = { cfg, contractId: C, alias: 'deployer', mode: 'distributed' as const };
const eps = (f: string) => Object.fromEntries(parseEntryPoints(read(f)).map((e) => [e.name, e]));
const deal = eps('contracts/deal/src/lib.rs');
const shares = eps('contracts/shares/src/lib.rs');

/** The JSON of the call, taken out of a command line (the single quoted part after the function name). */
const argsOf = (cmds: string[] | null): unknown => {
  const line = (cmds ?? []).find((l) => l.includes('arbiter-sign.mjs prepare') || l.includes('arbiter-invoke.mjs'))!;
  return JSON.parse(/ '(\[.*?\])'/.exec(line)![1]);
};

describe('the functions it calls are in the contracts, and need the quorum', () => {
  it('set_paused, set_token_paused and lower_caps of the deal contract, and set_paused of the shares contract, all need the arbiter quorum', () => {
    for (const n of ['set_paused', 'set_token_paused', 'lower_caps', 'cancel_token']) { expect(deal[n].auth, n).toBe('quorum'); expect(deal[n].checkBeforeWrites, n).toBe(true); }
    expect(shares.set_paused.auth).toBe('quorum'); expect(shares.set_paused.checkBeforeWrites).toBe(true);
    for (const c of [deal, shares]) { expect(c.cancel_arbiters.auth).toBe('quorum'); expect(c.cancel_arbiters.checkBeforeWrites).toBe(true); }
  });
  it('the shares contract has no per token pause and no caps to lower, so those actions are not offered for it', () => {
    expect(shares.set_token_paused).toBeUndefined(); expect(shares.lower_caps).toBeUndefined();
    expect(actionsFor('shares')).toEqual(['pause', 'resume', 'cancel_queue']);
    expect(actionsFor('deal')).toEqual([...ACTIONS]);
  });
  it('what the screen says a pause stops is what the contract comments say', () => {
    expect(deal.set_paused.doc).toContain('Stops new deals and new deposits only.');
    expect(deal.set_paused.doc).toContain('Approve, release, refund, dispute, resolve, expire and cancel always work.');
    expect(deal.set_token_paused.doc).toContain('The same, for one token only.');
    expect(deal.lower_caps.doc).toContain('It can only lower, and it never touches a deal that already exists.');
    expect(shares.set_paused.doc).toContain('Stops transfers and new income only. Claiming always works.');
  });
});

describe('the commands', () => {
  const pause = emergencyCommands({ ...base, action: 'pause', kind: 'deal' });
  it('a pause calls set_paused with true and the signers, a resume with false', () => {
    expect(argsOf(pause)).toEqual([['bool', true], ['vec:address', '@signers']]);
    expect(argsOf(emergencyCommands({ ...base, action: 'resume', kind: 'shares' }))).toEqual([['bool', false], ['vec:address', '@signers']]);
    expect(pause!.join('\n')).toContain(`prepare ${C} set_paused`);
    expect(pause!.join('\n')).toContain(`--signers ${A1},${A2} `);
  });
  it('a token pause and a cap change carry the token, the numbers as text, and the signers', () => {
    expect(argsOf(emergencyCommands({ ...base, action: 'pause_token', kind: 'deal', token: T }))).toEqual([['address', T], ['bool', true], ['vec:address', '@signers']]);
    expect(argsOf(emergencyCommands({ ...base, action: 'resume_token', kind: 'deal', token: T }))).toEqual([['address', T], ['bool', false], ['vec:address', '@signers']]);
    expect(argsOf(emergencyCommands({ ...base, action: 'lower_caps', kind: 'deal', token: T, perDeal: '100', total: '1000' }))).toEqual([['address', T], ['i128', '100'], ['i128', '1000'], ['vec:address', '@signers']]);
  });
  it('the arguments are ones the signing script accepts, in the order of the contract', () => {
    for (const [action, spec] of [['pause', 2], ['pause_token', 3], ['lower_caps', 4], ['cancel_queue', 1], ['cancel_token_queue', 2]] as const) {
      const cmds = emergencyCommands({ ...base, action, kind: 'deal', token: T, perDeal: '5', total: '50' });
      const args = buildArgs(argsOf(cmds), [A1, A2]);
      expect(args.length, action).toBe(spec);
    }
  });
  it('cancelling a waiting arbiter change calls cancel_arbiters with the signers only, for both contracts', () => {
    for (const kind of ['deal', 'shares'] as const) {
      const cmds = emergencyCommands({ ...base, action: 'cancel_queue', kind });
      expect(argsOf(cmds)).toEqual([['vec:address', '@signers']]);
      expect(cmds!.join('\n')).toContain(`prepare ${C} cancel_arbiters`);
    }
  });
  it('cancelling a waiting token change calls cancel_token with the token and the signers, and needs a token', () => {
    const cmds = emergencyCommands({ ...base, action: 'cancel_token_queue', kind: 'deal', token: T });
    expect(argsOf(cmds)).toEqual([['address', T], ['vec:address', '@signers']]);
    expect(cmds!.join('\n')).toContain(`prepare ${C} cancel_token`);
    expect(emergencyCommands({ ...base, action: 'cancel_token_queue', kind: 'deal' })).toBeNull();
    expect(emergencyCommands({ ...base, action: 'cancel_token_queue', kind: 'shares', token: T })).toBeNull();
  });
  it('the signers can be chosen: exactly the quorum, members of the contract, in the order of its list', () => {
    expect(pickSigners([A1, A2, A3], 2, [A3, A1])).toEqual([A1, A3]);
    for (const bad of [[A1], [A1, A2, A3], [A1, A1], [A1, 'G' + 'X'], []]) expect(pickSigners([A1, A2, A3], 2, bad), bad.join()).toBeNull();
    const cmds = emergencyCommands({ ...base, action: 'pause', kind: 'deal', signers: [A3, A2] })!.join('\n');
    expect(cmds).toContain(`--signers ${A2},${A3} `); expect(cmds).not.toContain(A1);
    expect(argsOf(emergencyCommands({ ...base, action: 'pause', kind: 'deal', signers: [A1, A3] }))).toEqual([['bool', true], ['vec:address', '@signers']]);
    expect(emergencyCommands({ ...base, action: 'pause', kind: 'deal', signers: [A1] })).toBeNull();
    expect(emergencyCommands({ ...base, action: 'pause', kind: 'deal', signers: [A1, K4] })).toBeNull();
  });
  it('in the single mode it uses the invoke script with the signers variables', () => {
    const cmds = emergencyCommands({ ...base, mode: 'single', action: 'pause', kind: 'deal' })!.join('\n');
    expect(cmds).toContain(`node scripts/arbiter-invoke.mjs ${C} set_paused`);
    expect(cmds).toContain('--signers ARB1,ARB2');
  });
  it('refuses what could carry a command or what the contract would not take', () => {
    const bad = (o: Record<string, unknown>) => expect(emergencyCommands({ ...base, action: 'pause', kind: 'deal', ...o } as never)).toBeNull();
    bad({ contractId: C + '; rm' }); bad({ alias: 'x; rm' });
    expect(emergencyCommands({ ...base, action: 'pause_token', kind: 'shares', token: T })).toBeNull();
    expect(emergencyCommands({ ...base, action: 'lower_caps', kind: 'shares', token: T, perDeal: '1', total: '2' })).toBeNull();
    expect(emergencyCommands({ ...base, action: 'pause_token', kind: 'deal' })).toBeNull();
    expect(emergencyCommands({ ...base, action: 'pause_token', kind: 'deal', token: 'nope' })).toBeNull();
    for (const [p, t] of [['0', '10'], ['10', '5'], ['1.5', '10'], ['-1', '10'], ['', '10'], ['5', '']]) expect(emergencyCommands({ ...base, action: 'lower_caps', kind: 'deal', token: T, perDeal: p, total: t }), `${p}/${t}`).toBeNull();
  });
  it('which actions need a token', () => {
    expect(ACTIONS.filter(needsToken)).toEqual(['pause_token', 'resume_token', 'lower_caps', 'cancel_token_queue']);
  });
});

describe('the screen', () => {
  it('every action and effect has its words in both languages', () => {
    for (const [k, w] of Object.entries(EMRG)) { expect(w.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(w.en), k).toBe(false); }
    for (const kind of ['deal', 'shares'] as ContractKind[]) for (const a of actionsFor(kind)) {
      const fx = effectKeys(a as Action, kind);
      expect((EMRG as Record<string, unknown>)[fx.does], `${a}/${kind}`).toBeTruthy();
      if (fx.keeps) expect((EMRG as Record<string, unknown>)[fx.keeps], `${a}/${kind} keeps`).toBeTruthy();
      expect((EMRG as Record<string, unknown>)[`a_${a}`], a).toBeTruthy();
    }
    for (const r of ['single', 'few', 'all_must_sign', 'minority']) expect((EMRG as Record<string, unknown>)[`r_${r}`], r).toBeTruthy();
  });
  it('is a tab of the escrow section, builds text only and never sends', () => {
    expect(read('components/admin/escrow-tab.tsx')).toContain('<EmergencyPanel onUnauthorized={u} />');
    const p = read('components/admin/emergency-panel.tsx');
    expect(p).toContain("'/api/admin/deployed-contracts'"); expect(p.match(/method:/g)?.length).toBe(3); expect(p).toContain("'/api/admin/contract-settings', { method: 'POST'"); expect(p).toContain("'/api/admin/token-state', { method: 'POST'"); expect(p).toContain("'/api/admin/contract-paused', { method: 'POST'"); expect(p).not.toMatch(/sendTransaction|signTransaction|Keypair/);
  });
});
