import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const rs = readFileSync('contracts/deal/src/lib.rs', 'utf8');
const doc = readFileSync('docs/CONTRACT-DEAL-V2.md', 'utf8');
const body = (name: string) => rs.slice(rs.indexOf(`pub fn ${name}(`), rs.indexOf('pub fn ', rs.indexOf(`pub fn ${name}(`) + 8));

describe('deal contract v2 (Rust source guard)', () => {
  it('keeps the hard limits from the design', () => {
    for (const c of [
      'pub const MAX_FEE_BPS: u32 = 500;', 'pub const MAX_DEADLINE_SECS: u64 = 180 * 24 * 60 * 60;', 'pub const MIN_DEADLINE_SECS: u64 = 60;',
      'pub const TIMELOCK_SECS: u64 = 48 * 60 * 60;', 'pub const DISPUTE_EXPIRY_SECS: u64 = 60 * 24 * 60 * 60;',
      'pub const MAX_PAYEES: u32 = 8;', 'pub const MAX_MILESTONES: u32 = 10;', 'pub const MAX_ARBITERS: u32 = 9;',
    ]) expect(rs, c).toContain(c);
  });
  it('is immutable: no upgrade path', () => {
    expect(rs).not.toContain('update_current_contract_wasm');
    expect(rs).not.toMatch(/fn\s+upgrade/);
  });
  it('can send money only to the buyer, the payees and the fee address fixed in the deal', () => {
    // money goes out through `send` (to a payee, the fee address or the buyer) or through `claim` (to the one it was owed to); `fund` is the way in
    const sends = rs.match(/send\(env, &d\.token, [^;]*;/g) ?? [];
    expect(sends.length).toBe(4);
    for (const t of sends) expect(t).toMatch(/&p\.addr|&d\.payees\.get\(d\.remainder\)\.unwrap\(\)\.addr|&d\.fee_to|&d\.buyer/);
    const transfers = rs.match(/\.(try_)?transfer\(([^;{]*)/g) ?? [];
    expect(transfers.length).toBe(3);
    expect(body('fund')).toContain('.transfer(&d.buyer, env.current_contract_address()');
    expect(body('claim')).toContain('.transfer(&env.current_contract_address(), &who, &amount)');
    expect(body('claim')).toContain('Key::Owed(token.clone(), who.clone())');
    // the arbiters decide only amounts: their functions never transfer by themselves
    for (const f of ['resolve', 'expire_dispute']) {
      expect(body(f), f).not.toContain('.transfer(');
      expect(body(f), f).toContain('pay_buyer(');
      expect(body(f), f).toContain('pay_payees(');
    }
  });
  it('a pause or a token pause gates only new deals and deposits, never an exit', () => {
    for (const f of ['approve', 'release', 'refund', 'dispute', 'resolve', 'expire_dispute', 'cancel']) {
      expect(body(f), f).not.toContain('is_paused');
      expect(body(f), f).not.toContain('.paused');
    }
    expect(body('create')).toContain('is_paused');
    expect(body('fund')).toContain('is_paused');
  });
  it('a cap is checked once, at creation, and can only be lowered at once', () => {
    expect(body('create')).toContain('OverCap');
    expect(body('fund')).not.toContain('per_deal');
    expect(body('fund')).not.toContain('.total');
    expect(body('lower_caps')).toContain('per_deal > info.per_deal || total > info.total');
    expect(body('queue_token')).toContain('TIMELOCK_SECS');
    expect(body('queue_arbiters')).toContain('TIMELOCK_SECS');
  });
  it('a dispute can be decided by anyone after 60 days, only to the buyer and the payees', () => {
    expect(body('expire_dispute')).toContain('DISPUTE_EXPIRY_SECS');
    expect(body('expire_dispute')).not.toContain('check_signers');
    expect(body('resolve')).toContain('check_signers');
    expect(body('resolve')).toContain('buyer_part > frozen');
  });
  it('the design document says the contract exists and records the owner decisions', () => {
    expect(doc).toContain('Phase 332');
    expect(doc).toContain('half and half');
    expect(rs).toContain('mod test;');
  });
});
