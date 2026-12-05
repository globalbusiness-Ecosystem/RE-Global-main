import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { validateShares, sharesDeployCommands, SHARES_WASM_PATH, LIMITS, type SharesInput } from '@/lib/shares-config';

const acct = () => Keypair.random().publicKey();
const contract = () => StrKey.encodeContract(Buffer.from(Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))));
const good = (): SharesInput => ({ name: 'Marina Tower A', symbol: 'MTA', country: 'EG', decimals: '7', totalSupply: '1000000', issuer: acct(), incomeTokens: [contract()], feeBps: '100', feeTo: acct(), mode: 'Allowlist', maxHolderBps: '2000', tradingOpensAt: '0' });
const codes = (x: SharesInput) => { const r = validateShares(x); return r.ok ? [] : r.issues.map((i) => i.code); };
const src = (p: string) => readFileSync(p, 'utf8');

describe('validateShares', () => {
  it('accepts a good property and shapes the parameters like the contract struct', () => {
    const x = good(); const r = validateShares(x);
    expect(r.ok).toBe(true);
    if (r.ok) expect(Object.keys(r.params)).toEqual(['name', 'symbol', 'country', 'decimals', 'total_supply', 'issuer', 'income_tokens', 'fee_bps', 'fee_to', 'mode', 'max_holder_bps', 'trading_opens_at']);
  });
  it('refuses what the constructor refuses', () => {
    expect(codes({ ...good(), totalSupply: '0' })).toContain('supply');
    expect(codes({ ...good(), totalSupply: '1000000000000000001' })).toContain('supply_big');
    expect(codes({ ...good(), decimals: '8' })).toContain('decimals');
    expect(codes({ ...good(), feeBps: '501' })).toContain('fee');
    expect(codes({ ...good(), maxHolderBps: '10001' })).toContain('max_holder');
    expect(codes({ ...good(), incomeTokens: [] })).toContain('tokens_count');
    expect(codes({ ...good(), incomeTokens: Array.from({ length: 6 }, contract) })).toContain('tokens_count');
    const t = contract();
    expect(codes({ ...good(), incomeTokens: [t, t] })).toContain('token_duplicate');
    expect(codes({ ...good(), incomeTokens: [acct()] })).toContain('token_invalid');
    expect(codes({ ...good(), name: '' })).toContain('name');
    expect(codes({ ...good(), symbol: 'A B' })).toContain('symbol');
    expect(codes({ ...good(), country: 'eg' })).toContain('country');
    expect(codes({ ...good(), mode: 'Anyone' })).toContain('mode');
    expect(codes({ ...good(), issuer: 'G' })).toContain('issuer');
    expect(codes({ ...good(), tradingOpensAt: '-1' })).toContain('opens_at');
    expect(codes({ ...good(), totalSupply: '1.5' })).toContain('supply');
  });
  it('keeps quotes and control characters out of anything that reaches a shell', () => {
    for (const bad of ["a'b", 'a"b', 'a\\b', 'a\nb']) expect(codes({ ...good(), name: bad })).toContain('name');
  });
  it('the limits equal the contract constants', () => {
    const s = src('contracts/shares/src/lib.rs');
    expect(s).toContain(`MAX_FEE_BPS: u32 = ${LIMITS.maxFeeBps}`);
    expect(s).toContain(`MAX_INCOME_TOKENS: u32 = ${LIMITS.maxIncomeTokens}`);
    expect(s).toContain(`MAX_DECIMALS: u32 = ${LIMITS.maxDecimals}`);
    expect(s).toContain('MAX_SUPPLY: i128 = 1_000_000_000_000_000_000');
    expect(s).toContain('SCALE: i128 = 1_000_000_000_000');
    expect(src('contracts/shares/Cargo.toml')).toContain('name = "re-shares"');
    expect(SHARES_WASM_PATH.endsWith('re_shares.wasm')).toBe(true);
  });
});

describe('sharesDeployCommands', () => {
  const cfg = { arbiters: [acct(), acct(), acct()], threshold: 2 };
  it('builds the testnet deploy with the settings and the saved arbiters, and no key', () => {
    const r = validateShares(good()); if (!r.ok) throw new Error('bad');
    const c = sharesDeployCommands(r.params, cfg, 'deployer')!;
    expect(c[2]).toContain('contracts/shares/Cargo.toml');
    expect(c[3]).toContain(`--wasm ${SHARES_WASM_PATH}`);
    expect(c[3]).toContain(`--p '${JSON.stringify(r.params)}'`);
    expect(c[3]).toContain(`--arbiters '${JSON.stringify(cfg.arbiters)}' --threshold 2`);
    expect(c.join('\n')).not.toMatch(/\bS[A-Z2-7]{55}\b/);
    expect(sharesDeployCommands(r.params, cfg, 'a b')).toBeNull();
  });
});
