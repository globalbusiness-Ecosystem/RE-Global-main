import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const rs = readFileSync('contracts/shares/src/lib.rs', 'utf8');
const doc = readFileSync('docs/CONTRACT-SHARES.md', 'utf8');
const ws = readFileSync('contracts/Cargo.toml', 'utf8');
const body = (name: string) => rs.slice(rs.indexOf(`pub fn ${name}(`), rs.indexOf('pub fn ', rs.indexOf(`pub fn ${name}(`) + 8));

describe('shares contract (Rust source guard)', () => {
  it('is part of the contracts workspace and keeps the hard limits', () => {
    expect(ws).toContain('"shares"');
    expect(rs).toContain('pub const MAX_FEE_BPS: u32 = 500;');
    expect(rs).toContain('pub const TIMELOCK_SECS: u64 = 48 * 60 * 60;');
    expect(rs).toContain('pub const MAX_INCOME_TOKENS: u32 = 5;');
    expect(rs).toContain('pub const MAX_DECIMALS: u32 = 7;');
  });
  it('is immutable: no upgrade, mint or burn', () => {
    expect(rs).not.toContain('update_current_contract_wasm');
    for (const f of ['upgrade', 'mint', 'burn']) expect(rs).not.toMatch(new RegExp(`fn\\s+${f}`));
  });
  it('money leaves only through claim (to the holder) and the fee at deposit', () => {
    const transfers = rs.match(/\.transfer\([^;]*;/g) ?? [];
    expect(transfers.length).toBe(3);
    for (const t of transfers) expect(t).toMatch(/&from, &me, &amount|&me, &p\.fee_to, &fee|&env\.current_contract_address\(\), &who, &owed/);
  });
  it('claim is never gated by the pause or the allowlist; transfer and deposit are paused', () => {
    expect(body('claim')).not.toContain('is_paused');
    expect(body('claim')).not.toContain('Allowed');
    expect(body('transfer')).toContain('is_paused');
    expect(body('deposit_income')).toContain('is_paused');
  });
  it('the arbiters control only the list, the pause and their own set', () => {
    for (const f of ['allow', 'disallow', 'set_paused', 'queue_arbiters', 'cancel_arbiters']) expect(body(f), f).toContain('check_signers');
    for (const f of ['allow', 'disallow', 'set_paused']) expect(body(f), f).not.toContain('Bal(');
  });
  it('a holder is settled before any balance change', () => {
    const t = body('transfer');
    expect(t.indexOf('settle(&env, &from')).toBeGreaterThan(-1);
    expect(t.indexOf('settle(&env, &from')).toBeLessThan(t.indexOf('set_i128(&env, &Key::Bal(from'));
    expect(t.indexOf('settle(&env, &to')).toBeLessThan(t.indexOf('set_i128(&env, &Key::Bal(to'));
  });
  it('the design says the contract exists and what is flexible', () => {
    expect(rs).toContain('mod test;');
    expect(doc).toContain('Phase 328');
    for (const k of ['income_tokens', 'mode', 'max_holder_bps', 'trading_opens_at', 'country']) expect(doc).toContain('`' + k + '`');
  });
});
