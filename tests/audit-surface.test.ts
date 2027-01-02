import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseConstants, parseEntryPoints, parseErrors, parseKeys, surfaceMarkdown } from '../scripts/audit-surface-lib.mjs';

const read = (p: string) => readFileSync(p, 'utf8');
const CONTRACTS = [
  { name: 'Deal contract', path: 'contracts/deal/src/lib.rs' },
  { name: 'Shares contract', path: 'contracts/shares/src/lib.rs' },
  { name: 'Project register contract', path: 'contracts/project/src/lib.rs' },
].map((c) => ({ ...c, src: read(c.path) }));
const [deal, shares, project] = CONTRACTS;

// "name:who:changes" for every entry point, written out by hand. A new function, or a changed way of authorizing one, fails here until a person has looked at it.
const DEAL = [
  '__constructor:deploy:w', 'create:caller:w', 'fund:caller:w', 'approve:caller:w', 'release:none:w', 'refund:caller:w', 'dispute:caller:w', 'resolve:quorum:w', 'expire_dispute:none:w',
  'cancel:conditional:w', 'claim:none:w', 'set_paused:quorum:w', 'set_token_paused:quorum:w', 'lower_caps:quorum:w', 'queue_token:quorum:w', 'cancel_token:quorum:w', 'apply_token:none:w',
  'queue_arbiters:quorum:w', 'cancel_arbiters:quorum:w', 'apply_arbiters:none:w',
  'get:none:r', 'count:none:r', 'locked:none:r', 'owed:none:r', 'token_info:none:r', 'queued_token:none:r', 'arbiters:none:r', 'threshold:none:r', 'paused:none:r', 'queued:none:r',
];
const SHARES = [
  '__constructor:deploy:w', 'name:none:r', 'symbol:none:r', 'decimals:none:r', 'total_supply:none:r', 'balance:none:r', 'params:none:r', 'transfer:caller:w', 'deposit_income:caller:w',
  'claimable:none:r', 'claim:caller:w', 'allow:quorum:w', 'disallow:quorum:w', 'is_allowed:none:r', 'set_paused:quorum:w', 'queue_arbiters:quorum:w', 'cancel_arbiters:quorum:w',
  'apply_arbiters:none:w', 'arbiters:none:r', 'threshold:none:r', 'paused:none:r', 'queued:none:r',
];
const PROJECT = [
  '__constructor:deploy:w', 'register:admin:w', 'update:admin:w', 'set_paused:admin:w', 'set_unit_paused:admin:w', 'reserve:admin:w', 'release:admin:w', 'record_sale:admin:w',
  'void_sale:admin:w', 'transfer:admin:w', 'void_transfer:admin:w', 'propose_admin:admin:w', 'accept_admin:caller:w', 'cancel_admin:admin:w', 'admin:none:r', 'pending_admin:none:r', 'paused:none:r', 'version:none:r',
  'code:none:r', 'unit:none:r', 'status:none:r', 'holding:none:r', 'sale:none:r', 'transfer_of:none:r', 'extend_ttl:none:w',
];
const line = (e: { name: string; auth: string; writes: boolean }) => `${e.name}:${e.auth}:${e.writes ? 'w' : 'r'}`;

describe('the document is the code', () => {
  it('docs/AUDIT-SURFACE.md is exactly what the generator writes from the Rust source (run: node scripts/audit-surface.mjs)', () => {
    expect(read('docs/AUDIT-SURFACE.md')).toBe(surfaceMarkdown(CONTRACTS));
  });
  it('the script has a check mode that never writes', () => {
    const s = read('scripts/audit-surface.mjs');
    expect(s).toContain('--check');
    expect(s.indexOf('--check')).toBeLessThan(s.indexOf('writeFileSync('));
  });
});

describe('who can call what', () => {
  it('the deal contract has exactly the entry points and the authorization written above', () => { expect(parseEntryPoints(deal.src).map(line)).toEqual(DEAL); });
  it('the shares contract has exactly the entry points and the authorization written above', () => { expect(parseEntryPoints(shares.src).map(line)).toEqual(SHARES); });
  it('the project register writes only for its admin, except the second step of a handover and keeping a record alive', () => { expect(parseEntryPoints(project.src).map(line)).toEqual(PROJECT); });
  it('every function that needs the arbiter quorum checks it before it changes anything', () => {
    for (const c of CONTRACTS) for (const e of parseEntryPoints(c.src).filter((x) => x.auth === 'quorum')) expect(e.checkBeforeWrites, `${c.name}: ${e.name}`).toBe(true);
  });
  it('a state change that anyone can trigger waits for a condition the contract checks: the list is short and known', () => {
    const open = (c: { src: string }) => parseEntryPoints(c.src).filter((e) => e.writes && (e.auth === 'none' || e.auth === 'conditional')).map((e) => e.name);
    expect(open(deal)).toEqual(['release', 'expire_dispute', 'cancel', 'claim', 'apply_token', 'apply_arbiters']);
    expect(open(shares)).toEqual(['apply_arbiters']);
  });
  it('nothing in any of the contracts can change the contract code', () => {
    for (const c of CONTRACTS) {
      expect(c.src, c.name).not.toContain('update_current_contract_wasm');
      expect(parseEntryPoints(c.src).map((e) => e.name).filter((n) => /upgrade|wasm/.test(n)), c.name).toEqual([]);
    }
  });
});

describe('the reader of the Rust source', () => {
  const SNIP = [
    'impl X {',
    '    /// Anyone may poke.',
    '    /// Second line.',
    '    pub fn poke(env: Env) -> Result<(), Error> {',
    '        save(&env, 1, &d);',
    '        Ok(())',
    '    }',
    '    pub fn view(env: Env) -> u32 { params(&env).n }',
    '    pub fn gated(env: Env, signers: Vec<Address>) -> Result<(), Error> {',
    '        env.storage().instance().set(&K, &1);',
    '        check_signers(&env, &signers)?;',
    '        Ok(())',
    '    }',
    '    pub fn maybe(env: Env, who: Address) -> Result<(), Error> {',
    '        if late {',
    '            who.require_auth();',
    '        }',
    '        save(&env);',
    '        Ok(())',
    '    }',
    '    pub fn own(env: Env, who: Address) -> Result<(), Error> {',
    '        who.require_auth();',
    '        env.storage().persistent().remove(&K);',
    '        Ok(())',
    '    }',
    '}',
  ].join('\n');
  it('tells who may call, whether it changes state and what the comment says', () => {
    const e = parseEntryPoints(SNIP);
    expect(e.map(line)).toEqual(['poke:none:w', 'view:none:r', 'gated:quorum:w', 'maybe:conditional:w', 'own:caller:w']);
    expect(e[0].doc).toBe('Anyone may poke. Second line.');
    expect(e[2].checkBeforeWrites).toBe(false);
  });
  it('ignores functions that are not entry points of the impl', () => {
    expect(parseEntryPoints('pub fn fee_of(a: i128) -> i128 { a }\nfn helper() {}\n')).toEqual([]);
  });
  it('reads constants, errors and storage keys', () => {
    expect(parseConstants('pub const A: u32 = 5;\nconst B: u64 = 2 * A; // two\npub const C: u32 = 1;\n/// next\n').map((k) => [k.name, k.value, k.note])).toEqual([['A', '5', ''], ['B', '2 * A', 'two'], ['C', '1', '']]);
    expect(parseErrors('pub enum Error {\n    One = 1,\n    Two = 2,\n}')).toEqual([{ name: 'One', code: 1 }, { name: 'Two', code: 2 }]);
    expect(parseKeys('\nenum Key {\n    Count,\n    Deal(u64),\n    Paid(Address, Address),\n}')).toEqual(['Count', 'Deal(u64)', 'Paid(Address, Address)']);
  });
  it('reads the real contracts: the constants the screens rely on are there', () => {
    const k = Object.fromEntries(parseConstants(deal.src).map((x) => [x.name, x.value]));
    expect(k.MAX_FEE_BPS).toBe('500'); expect(k.MAX_PAYEES).toBe('8'); expect(k.TIMELOCK_SECS).toBe('48 * 60 * 60');
    expect(parseErrors(deal.src).length).toBeGreaterThan(15);
    expect(parseKeys(deal.src)).toContain('Deal(u64)');
  });
});
