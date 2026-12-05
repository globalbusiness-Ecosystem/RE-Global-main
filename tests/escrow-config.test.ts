import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { deployCommands, tokenCommands, isAccountId, isContractId, NETWORKS, validAlias, validateEscrowConfig, WASM_PATH } from '@/lib/escrow-config';
import { groupOf, can } from '@/lib/admin-roles';

const read = (p: string) => readFileSync(p, 'utf8');
const acct = () => Keypair.random().publicKey();
const contract = () => StrKey.encodeContract(Buffer.from(Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))));

describe('address checks agree with the Stellar SDK', () => {
  it('accepts real account and contract ids, and tells them apart', () => {
    for (let i = 0; i < 25; i++) {
      const a = acct(); const c = contract();
      expect(isAccountId(a)).toBe(true);
      expect(isContractId(c)).toBe(true);
      expect(isAccountId(c)).toBe(false);
      expect(isContractId(a)).toBe(false);
    }
  });
  it('rejects a changed character, a short id, a secret key and junk', () => {
    const a = acct();
    const flipped = a.slice(0, 20) + (a[20] === 'A' ? 'B' : 'A') + a.slice(21);
    expect(isAccountId(flipped)).toBe(false);
    expect(isAccountId(a.slice(0, 55))).toBe(false);
    expect(isAccountId(Keypair.random().secret())).toBe(false);
    for (const bad of ['', 'G', 'hello', null, undefined, 42, a.toLowerCase()]) expect(isAccountId(bad)).toBe(false);
  });
});

describe('validateEscrowConfig', () => {
  const three = [acct(), acct(), acct()];
  it('accepts 2 of 3 with no warning', () => {
    const r = validateEscrowConfig(three, 2);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.value).toEqual({ arbiters: three, threshold: 2 }); expect(r.warnings).toEqual([]); }
  });
  it('warns, but accepts, a small or weak set', () => {
    const one = validateEscrowConfig([three[0]], 1);
    expect(one.ok && one.warnings).toEqual(['few_arbiters', 'weak_threshold']);
    const weak = validateEscrowConfig(three, 1);
    expect(weak.ok && weak.warnings).toEqual(['weak_threshold']);
    const half = validateEscrowConfig([...three, acct()], 2);
    expect(half.ok && half.warnings).toEqual(['weak_threshold']);
  });
  it('refuses wrong counts, bad or repeated addresses and a threshold out of range', () => {
    const codes = (a: unknown, t: unknown) => { const r = validateEscrowConfig(a, t); return r.ok ? [] : r.issues.map((i) => i.code); };
    expect(codes([], 1)).toContain('arbiters_count');
    expect(codes(Array.from({ length: 10 }, acct), 5)).toContain('arbiters_count');
    expect(codes('x', 1)).toContain('arbiters_count');
    expect(codes([three[0], 'nope'], 1)).toContain('arbiter_invalid');
    expect(codes([three[0], three[0]], 1)).toContain('arbiter_duplicate');
    for (const t of [0, 4, 1.5, NaN, 'abc', null]) expect(codes(three, t)).toContain('threshold_range');
    expect(validateEscrowConfig(three.map((a) => ` ${a} `), '2').ok).toBe(true);
  });
  it('points at the number of the bad address', () => {
    const r = validateEscrowConfig([three[0], 'nope', three[1]], 2);
    expect(!r.ok && r.issues.find((i) => i.code === 'arbiter_invalid')?.index).toBe(2);
  });
});

describe('deploy commands', () => {
  const cfg = { arbiters: [acct(), acct(), acct()], threshold: 2 };
  it('build the testnet deploy with the constructor arguments, and keep the key out', () => {
    const c = deployCommands(cfg, 'deployer');
    expect(c[0]).toContain('--rpc-url https://rpc.testnet.minepi.com');
    expect(c[0]).toContain('"Pi Testnet"');
    expect(c.join('\n')).toContain('cargo test');
    const d = c[c.length - 1];
    expect(d).toContain(`--wasm ${WASM_PATH}`);
    expect(d).toContain('--source deployer');
    expect(d).toContain('--network pi-testnet');
    expect(d).toContain(` -- --arbiters '${JSON.stringify(cfg.arbiters)}' --threshold 2`);
    expect(c.join('\n')).not.toMatch(/\bS[A-Z2-7]{55}\b/);
  });
  it('offers only the test network, and the alias is a plain name', () => {
    expect(Object.keys(NETWORKS)).toEqual(['pi-testnet']);
    expect(validAlias('deployer')).toBe(true);
    for (const bad of ['', 'a b', 'x;rm', '$(id)', 'a'.repeat(33), "it's"]) expect(validAlias(bad)).toBe(false);
  });
  it('the contract crate name matches the wasm path', () => {
    expect(read('contracts/deal/Cargo.toml')).toContain('name = "re-deal"');
    expect(WASM_PATH.endsWith('re_deal.wasm')).toBe(true);
    expect(deployCommands({ arbiters: [acct()], threshold: 1 }, 'd').join('\n')).toContain('contracts/deal/Cargo.toml');
  });
  it('token commands: queue with the arbiters as signers, then apply; bad input gives nothing', () => {
    const cfg = { arbiters: [acct(), acct(), acct()], threshold: 2 };
    const id = contract(); const tok = contract();
    const c = tokenCommands(cfg, id, tok, '1000', '5000', 'deployer')!;
    expect(c[0]).toContain(`--id ${id}`);
    expect(c[0]).toContain(`queue_token --token ${tok} --per_deal 1000 --total 5000`);
    expect(c[0]).toContain(JSON.stringify(cfg.arbiters.slice(0, 2)));
    expect(c[2]).toContain('apply_token');
    expect(tokenCommands(cfg, id, tok, '5000', '1000', 'deployer')).toBeNull();
    expect(tokenCommands(cfg, id, tok, '0', '5', 'deployer')).toBeNull();
    expect(tokenCommands(cfg, id, 'nope', '1', '5', 'deployer')).toBeNull();
    expect(tokenCommands(cfg, id, tok, '1; rm', '5', 'deployer')).toBeNull();
    expect(tokenCommands(cfg, id, tok, '1', '5', 'a b')).toBeNull();
  });
});

describe('admin wiring', () => {
  it('the route is owner only: no role group lists it', () => {
    expect(groupOf('/api/admin/escrow-config')).toBe('owner');
    for (const role of ['compliance', 'reviewer', 'finance', 'content', 'viewer'] as const) {
      expect(can(role, groupOf('/api/admin/escrow-config'), 'GET')).toBe(false);
      expect(can(role, groupOf('/api/admin/escrow-config'), 'POST')).toBe(false);
    }
  });
  it('the route checks the session, validates before saving, logs, and never touches a key', () => {
    const src = read('app/api/admin/escrow-config/route.ts');
    expect(src).toContain('isAdminRequest(req)');
    expect(src).toMatch(/validateEscrowConfig\(body\.arbiters, body\.threshold\)[\s\S]*saveEscrowConfig/);
    expect(src).toMatch(/isContractId\(id\)[\s\S]*saveContractId/);
    expect(src).toContain("logAdmin('escrowconfig.save'");
    expect(src).toContain("logAdmin('escrowconfig.contract'");
    expect(src).toContain('no-store');
    expect(src + read('lib/escrow-config-server.ts')).not.toMatch(/secret|signTransaction|Keypair/i);
  });
  it('saving is a transaction that keeps numbered history', () => {
    const src = read('lib/escrow-config-server.ts');
    expect(src).toContain('runTransaction');
    expect(src).toContain('escrow_config_history');
  });
  it('the panel is registered in the payments bar and the jump list', () => {
    expect(read('components/admin/payments-tab.tsx')).toMatch(/id: 'escrow',\s*icon: '[^']+',\s*label: '/);
    expect(read('lib/admin-nav.ts')).toContain("'escrow'");
  });
});
