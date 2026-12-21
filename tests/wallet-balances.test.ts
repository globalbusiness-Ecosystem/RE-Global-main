import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Keypair } from '@stellar/stellar-sdk';
import { ADDRESS, MAX_ADDRESSES, knownFrom, parseAddresses, shortAddress, sortHolds } from '@/lib/wallet-balances';
import { WBL } from '@/lib/admin-panels-i18n';
import { pathKey, pathRisk } from '@/lib/audit-paths';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const A = Keypair.random().publicKey();
const B = Keypair.random().publicKey();

describe('the addresses', () => {
  it('keeps valid ones without repeats and refuses anything else', () => {
    expect(parseAddresses([A, B, A])).toEqual([A, B]);
    expect(parseAddresses([` ${A} `])).toEqual([A]);
    expect(parseAddresses([])).toBeNull();
    expect(parseAddresses('x')).toBeNull();
    expect(parseAddresses([A, 'GBAD'])).toBeNull();
    expect(parseAddresses([A, 5])).toBeNull();
    expect(parseAddresses(Array.from({ length: MAX_ADDRESSES + 1 }, () => Keypair.random().publicKey()))).toBeNull();
    expect(ADDRESS.test(A)).toBe(true);
    expect(shortAddress(A)).toBe(`${A.slice(0, 6)}…${A.slice(-4)}`);
  });
  it('puts the native coin first, then the tokens by name', () => {
    const h = [{ code: 'ZED', issuer: A, amount: '1' }, { code: 'native', issuer: '', amount: '2' }, { code: 'ABC', issuer: A, amount: '3' }];
    expect(sortHolds(h).map((x) => x.code)).toEqual(['native', 'ABC', 'ZED']);
  });
  it('knows the arbiters of the contracts, one entry per address with the contracts it judges', () => {
    const k = knownFrom([{ label: 'one', contractId: 'CX', arbiters: [A, B] }, { label: '', contractId: 'CAXT2LKOPSM3XJMSIQVABVHRQ4HTPRQH342IJWF44MD4WWNXZGYOVMK5', arbiters: [A, 'junk'] }]);
    expect(k.map((x) => x.address)).toEqual([A, B]);
    expect(k[0].contracts).toEqual(['one', 'CAXT2L…VMK5']);
    expect(k[1].contracts).toEqual(['one']);
  });
});

describe('the route and the screen', () => {
  it('is owner only, reads only and holds no key', () => {
    const r = read('app/api/admin/wallet-balances/route.ts');
    expect((r.match(/isAdminRequest\(req\)/g) ?? []).length).toBe(2);
    for (const f of [r, read('lib/wallet-balances.ts'), read('components/admin/wallet-balances-panel.tsx')]) expect(f).not.toMatch(/secret|Keypair|\.sign\(|signTransaction|sendTransaction|sendSigned|logAdmin/i);
    expect(read('components/admin/wallet-balances-panel.tsx')).not.toMatch(/stellar-sdk|node:crypto|method:\s*'(PUT|DELETE)'/);
  });
  it('is a tab of the escrow section and named in the activity log', () => {
    expect(read('components/admin/escrow-tab.tsx')).toContain('<WalletBalancesPanel onUnauthorized={u} />');
    expect(pathKey('/api/admin/wallet-balances')).toBe('wallet-balances');
    expect(pathRisk('/api/admin/wallet-balances')).toBe('info');
  });
  it('has every text in both languages', () => {
    const c = read('components/admin/wallet-balances-panel.tsx');
    for (const m of c.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in WBL, m[1]).toBe(true);
    for (const [k, v] of Object.entries(WBL)) { expect(v.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(v.en), k).toBe(false); }
    expect(WBL.tooMany.ar).toContain('{n}'); expect(WBL.tooMany.en).toContain('{n}');
  });
});
