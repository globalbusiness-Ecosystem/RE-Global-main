import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assetOfName, isOpenState, partiesOfNative, walletsToCheck } from '@/lib/deal-wallets';
import { RECON } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const ISSUER = 'GA5XD4MINYVVLGCNASLDIP2C23BD6UD4J5AOYX2C6JDAMTKYDYICOOQJ';
const P1 = 'GCK5NPM2EJIVHGJAO5GOMZEVULHCPCPMVNB3PFTHGD4SJ4TXXHWTRDLA';
const P2 = 'GCQKX3ZISNVNKZ3BKSCWLTGKC4OZGLR5GNSJ3TNRYCA2VKOUNW5VH2WL';
const FEE = 'GC3KBEONTJ63ZJZI6HK7DFCHZQS3H5JJIBCUA3XCNDDXQSTI6XGPLDNU';
const TOKEN = 'CBZCWZGZRX36OQXWL3QCH5XOON5EY5PPWEGMXINESZ37BXRLZK5WVC4D';

describe('the wallets of a deal as the contract stores it', () => {
  const deal = { token: TOKEN, fee_to: FEE, payees: [{ addr: P1, bps: 6000 }, { addr: P2, bps: 4000 }], price: 1 };
  it('reads the token, the fee address and every payee', () => {
    expect(partiesOfNative(deal)).toEqual({ token: TOKEN, feeTo: FEE, payees: [P1, P2] });
  });
  it('refuses anything that is not a deal', () => {
    for (const x of [null, 'x', {}, { token: TOKEN, fee_to: FEE }, { token: TOKEN, fee_to: FEE, payees: [] }, { fee_to: FEE, payees: [{ addr: P1 }] }]) expect(partiesOfNative(x)).toBeNull();
  });
  it('checks the classic wallets once each, payees first and the fee address last; a contract address needs no trustline', () => {
    expect(walletsToCheck({ token: TOKEN, feeTo: P1, payees: [P1, P2, TOKEN] })).toEqual([P1, P2]);
    expect(walletsToCheck({ token: TOKEN, feeTo: FEE, payees: [P1, P2] })).toEqual([P1, P2, FEE]);
    expect(walletsToCheck({ token: TOKEN, feeTo: TOKEN, payees: [TOKEN] })).toEqual([]);
  });
});

describe('the asset behind the token', () => {
  it('reads CODE:ISSUER from the name of a Stellar asset contract', () => {
    expect(assetOfName(`TREH:${ISSUER}`)).toEqual({ code: 'TREH', issuer: ISSUER });
    expect(assetOfName('native')).toBe('native');
  });
  it('anything else is not an asset it can check', () => {
    for (const x of ['TREH', 'TREH:short', `:${ISSUER}`, `TOOLONGCODE123:${ISSUER}`, 42, null, undefined]) expect(assetOfName(x), String(x)).toBeNull();
  });
});

describe('the deal check only reads', () => {
  it('asking the token for its name is a simulation with a placeholder source: no key, no signing, no sending', () => {
    const s = read('lib/token-asset-server.ts');
    expect(s).toContain("import 'server-only'"); expect(s).toContain('simulateTransaction'); expect(s).toContain('Buffer.alloc(32)');
    expect(s).not.toMatch(/Keypair|secret|\.sign\(|sendTransaction/i);
  });
  it('the route adds the wallets to the answer and still writes and sends nothing', () => {
    const r = read('app/api/admin/deal-reconcile/route.ts');
    for (const x of ['walletsToCheck', 'readAssetOf', 'readWallets', 'wallets']) expect(r, x).toContain(x);
    expect(r).not.toMatch(/\.(set|add|update|delete)\(|secret|sendTransaction/);
  });
  it('a wallet that was not read is never shown as fine, and the screen has every text in both languages', () => {
    const c = read('components/admin/deal-reconcile-panel.tsx');
    expect(c).toContain("state === 'unreadable'"); expect(c).toContain("c.wallets.summary.ok");
    for (const m of c.matchAll(/\bt\('(w_[a-z]+)'/g)) { const v = RECON[m[1] as keyof typeof RECON]; expect(v, m[1]).toBeTruthy(); expect(/\p{Script=Arabic}/u.test(v.en), m[1]).toBe(false); }
  });
  it('the check reads each wallet up to three times before giving up', () => {
    const s = read('lib/wallet-ready-server.ts');
    expect(s).toContain('attempt <= 3'); expect(s).toContain("return 'error'");
  });
});

describe('only a deal that can still pay is checked', () => {
  it('created, funded and disputed are open; every other state is closed', () => {
    for (const x of ['Created', 'Funded', 'Disputed']) expect(isOpenState(x), x).toBe(true);
    for (const x of ['Completed', 'Refunded', 'Resolved', 'Expired', 'Cancelled', '', 'unknown']) expect(isOpenState(x), x).toBe(false);
  });
  it('the route skips a closed deal and the screen says why', () => {
    expect(read('app/api/admin/deal-reconcile/route.ts')).toContain("state: 'closed'");
    const c = read('components/admin/deal-reconcile-panel.tsx');
    expect(c).toContain("state === 'closed'"); expect(c).toContain("t('w_closed')");
  });
});
