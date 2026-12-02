import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const rs = readFileSync('contracts/escrow/src/lib.rs', 'utf8');
const doc = readFileSync('docs/CONTRACT-ESCROW.md', 'utf8');

describe('escrow contract (Rust source guard)', () => {
  it('keeps the hard limits from the design', () => {
    expect(rs).toContain('pub const MAX_FEE_BPS: u32 = 500;');
    expect(rs).toContain('pub const MAX_DEADLINE_SECS: u64 = 180 * 24 * 60 * 60;');
    expect(rs).toContain('pub const TIMELOCK_SECS: u64 = 48 * 60 * 60;');
  });
  it('is immutable: no upgrade path and no way to send money elsewhere', () => {
    expect(rs).not.toContain('update_current_contract_wasm');
    expect(rs).not.toMatch(/fn\s+upgrade/);
    const transfers = rs.match(/\.transfer\(([^)]*)\)/g) ?? [];
    expect(transfers.length).toBe(4);
    for (const t of transfers) expect(t).toMatch(/&d\.(seller|fee_to|buyer)|&d\.buyer, &env\.current_contract_address\(\)/);
  });
  it('pause never gates the exits', () => {
    const body = (name: string) => rs.slice(rs.indexOf(`pub fn ${name}(`), rs.indexOf('pub fn ', rs.indexOf(`pub fn ${name}(`) + 8));
    for (const f of ['release', 'refund', 'dispute', 'resolve', 'approve_release']) expect(body(f), f).not.toContain('is_paused');
    for (const f of ['create', 'fund']) expect(body(f), f).toContain('is_paused');
  });
  it('has the test module and the design says the contract exists', () => {
    expect(rs).toContain('mod test;');
    expect(doc).toContain('Phase 325');
  });
});
