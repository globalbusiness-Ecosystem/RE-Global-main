import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { deployCommands, tokenCommands, parseSigningMode, signedCallCommands, isAccountId, isContractId, NETWORKS, validAlias, validateEscrowConfig, WASM_PATH } from '@/lib/escrow-config';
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
  it('build the deploy with the constructor arguments through pi-deploy, and keep the key out', () => {
    const c = deployCommands(cfg, 'deployer');
    expect(c.join('\n')).toContain('cargo test');
    const d = c[c.length - 1];
    expect(d).toContain(`node scripts/pi-deploy.mjs --wasm ${WASM_PATH}`);
    expect(d).toContain(`--arbiters '${JSON.stringify(cfg.arbiters)}' --threshold 2`);
    expect(d).toContain('stellar keys secret deployer');
    expect(c.join('\n')).not.toMatch(/\bS[A-Z2-7]{55}\b/);
  });
  it('any number of arbiters from 1 to 9 gives a deploy command with that number and threshold', () => {
    for (const n of [1, 2, 5, 9]) {
      const c = { arbiters: Array.from({ length: n }, () => acct()), threshold: n };
      const d = deployCommands(c, 'deployer').pop()!;
      expect(JSON.parse(d.match(/--arbiters '([^']+)'/)![1])).toHaveLength(n);
      expect(d).toContain(`--threshold ${n}`);
    }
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
  it('token commands: queue signed by threshold arbiters, then apply; bad input gives nothing', () => {
    const cfg = { arbiters: [acct(), acct(), acct()], threshold: 2 };
    const id = contract(); const tok = contract();
    const c = tokenCommands(cfg, id, tok, '1000', '5000', 'deployer')!;
    const j = c.join('\n');
    expect(j).toContain('export ARB1=$(stellar keys secret arb1)');
    expect(j).toContain('export ARB2=$(stellar keys secret arb2)');
    expect(j).not.toContain('ARB3');
    const q = c.find((l) => l.includes(' queue_token '))!;
    expect(q).toContain(`${id} queue_token '${JSON.stringify([['address', tok], ['i128', '1000'], ['i128', '5000'], ['vec:address', '@signers']])}'`);
    expect(q).toContain('--signers ARB1,ARB2 --source SRC');
    expect(c[c.length - 1]).toContain('apply_token');
    const nine = tokenCommands({ arbiters: Array.from({ length: 9 }, () => acct()), threshold: 9 }, id, tok, '1', '5', 'deployer', 'pi-testnet', ['a','b','c','d','e','f','g','h','i'])!;
    expect(nine.find((l) => l.includes(' queue_token '))).toContain('--signers ARB1,ARB2,ARB3,ARB4,ARB5,ARB6,ARB7,ARB8,ARB9');
    expect(tokenCommands(cfg, id, tok, '1', '5', 'deployer', 'pi-testnet', ['a b'])).toBeNull();
    expect(tokenCommands(cfg, id, tok, '5000', '1000', 'deployer')).toBeNull();
    expect(tokenCommands(cfg, id, tok, '0', '5', 'deployer')).toBeNull();
    expect(tokenCommands(cfg, id, 'nope', '1', '5', 'deployer')).toBeNull();
    expect(tokenCommands(cfg, id, tok, '1; rm', '5', 'deployer')).toBeNull();
    expect(tokenCommands(cfg, id, tok, '1', '5', 'a b')).toBeNull();
    expect(c.join('\n')).not.toMatch(/\bS[A-Z2-7]{55}\b/);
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

  it('signing mode: default is single; distributed prints the prepare/sign/submit flow with public addresses only', () => {
    expect(parseSigningMode(undefined)).toBe('single');
    expect(parseSigningMode('x')).toBe('single');
    expect(parseSigningMode('distributed')).toBe('distributed');
    const cfg = { arbiters: [acct(), acct(), acct()], threshold: 2 };
    const id = contract(); const tok = contract();
    const d = tokenCommands(cfg, id, tok, '1000', '5000', 'deployer', 'pi-testnet', undefined, 'distributed')!;
    const j = d.join('\n');
    expect(j).toContain('arbiter-sign.mjs prepare');
    expect(j).toContain(`--signers ${cfg.arbiters[0]},${cfg.arbiters[1]}`);
    expect(j).not.toContain(cfg.arbiters[2]);
    expect(j).toContain('--key ARB --out sig-1.json --yes');
    expect(j).toContain('--key ARB --out sig-2.json --yes');
    expect(j).toContain('arbiter-sign.mjs submit request.json sig-*.json --source SRC');
    expect(j).not.toContain('export ARB1=');
    expect(d[d.length - 1]).toContain('apply_token');
    expect(j).not.toMatch(/\bS[A-Z2-7]{55}\b/);
    expect(tokenCommands(cfg, id, tok, '1000', '5000', 'deployer')!.join('\n')).toContain('arbiter-invoke.mjs');
    expect(signedCallCommands(cfg, id, 'Bad Fn', '[]', 'deployer', 'single')).toBeNull();
    expect(signedCallCommands(cfg, id, 'x', '[]', 'a b', 'distributed')).toBeNull();
  });
});
