import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { blocks, fixCommand, judge, lowPi, parseAddresses, summarize, type Fetched } from '@/lib/wallet-ready';
import { WALR } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const ISSUER = 'GA5XD4MINYVVLGCNASLDIP2C23BD6UD4J5AOYX2C6JDAMTKYDYICOOQJ';
const A = 'GCQKX3ZISNVNKZ3BKSCWLTGKC4OZGLR5GNSJ3TNRYCA2VKOUNW5VH2WL';
const B = 'GCK5NPM2EJIVHGJAO5GOMZEVULHCPCPMVNB3PFTHGD4SJ4TXXHWTRDLA';
const acct = (balances: object[]): Fetched => ({ balances } as Fetched);
const native = { asset_type: 'native', balance: '12.5000000' };
const treh = { asset_type: 'credit_alphanum4', asset_code: 'TREH', asset_issuer: ISSUER, balance: '1.1880000' };

describe('can a wallet receive the token', () => {
  it('a wallet with the trustline is ready, and its balance and Pi are read', () => {
    expect(judge(B, 'TREH', ISSUER, acct([native, treh]))).toEqual({ address: B, verdict: 'ok', balance: '1.1880000', pi: '12.5000000' });
  });
  it('a wallet without the line (the case that broke the dispute) blocks', () => {
    const r = judge(A, 'TREH', ISSUER, acct([native, { asset_type: 'credit_alphanum4', asset_code: 'OTHER', asset_issuer: ISSUER, balance: '0' }]));
    expect(r.verdict).toBe('no_trustline'); expect(blocks(r.verdict)).toBe(true);
  });
  it('the same code from another issuer is NOT the token', () => {
    expect(judge(A, 'TREH', ISSUER, acct([{ ...treh, asset_issuer: B }])).verdict).toBe('no_trustline');
  });
  it('an unauthorized line, a missing account and an unreadable answer all block or warn, never pass', () => {
    expect(judge(A, 'TREH', ISSUER, acct([{ ...treh, is_authorized: false }])).verdict).toBe('not_authorized');
    expect(judge(A, 'TREH', ISSUER, null).verdict).toBe('no_account');
    expect(judge(A, 'TREH', ISSUER, 'error').verdict).toBe('unreadable');
  });
  it('the issuer itself never blocks (a payment to it is burnt)', () => {
    expect(judge(ISSUER, 'TREH', ISSUER, acct([native])).verdict).toBe('issuer'); expect(blocks('issuer')).toBe(false);
  });
});

describe('the summary', () => {
  const r = (v: 'ok' | 'issuer' | 'no_trustline' | 'unreadable') => ({ address: A, verdict: v, balance: '', pi: '' });
  it('is ok only when every wallet was read and none blocks', () => {
    expect(summarize([r('ok'), r('issuer')])).toEqual({ total: 2, blocking: 0, unread: 0, ok: true });
    expect(summarize([r('ok'), r('no_trustline')])).toMatchObject({ blocking: 1, ok: false });
    expect(summarize([r('ok'), r('unreadable')])).toMatchObject({ unread: 1, ok: false });
    expect(summarize([]).ok).toBe(false);
  });
});

describe('the helpers', () => {
  it('splits typed addresses, drops repeats, and returns the bad ones apart', () => {
    const p = parseAddresses(` ${A}\n${B}, ${A}; not-an-address `);
    expect(p.good).toEqual([A, B]); expect(p.bad).toEqual(['not-an-address']);
  });
  it('more than ten addresses are cut and reported', () => {
    const many = Array.from({ length: 12 }, (_, i) => 'G' + 'A'.repeat(54) + String.fromCharCode(65 + i)).join('\n');
    const p = parseAddresses(many);
    expect(p.good.length).toBe(10); expect(p.bad.length).toBe(2);
  });
  it('builds a command the owner runs with their own key, with no secret in it', () => {
    const c = fixCommand('TREH', ISSUER);
    expect(c).toContain(`--line TREH:${ISSUER}`); expect(c).toContain('<wallet-identity>'); expect(c).not.toMatch(/\bS[A-Z2-7]{55}\b/);
  });
  it('warns on little Pi', () => { expect(lowPi('0.5')).toBe(true); expect(lowPi('12')).toBe(false); expect(lowPi('')).toBe(false); });
});

describe('the route and the screen only read', () => {
  it('the route is guarded, validated, bounded and reads only', () => {
    const r = read('app/api/admin/wallet-readiness/route.ts');
    for (const s of ['isAdminRequest', 'ADDRESS.test', 'ASSET_CODE.test', 'MAX_ADDRESSES']) expect(r, s).toContain(s);
    expect(r).not.toMatch(/\.(set|add|update|delete)\(|secret|signTransaction|\.sign\(/i);
    const sv = read('lib/wallet-ready-server.ts');
    expect(sv).toContain("import 'server-only'"); expect(sv).toContain('AbortSignal.timeout'); expect(sv).not.toMatch(/method: '(POST|PUT)'|secret|signTransaction|\.sign\(/i);
  });
  it('the screen sends nothing to the chain and every text it uses exists in both languages', () => {
    const c = read('components/admin/wallet-ready-panel.tsx');
    expect(c).not.toMatch(/stellar-sdk|secret|signTransaction/i);
    for (const m of c.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in WALR, m[1]).toBe(true);
    for (const v of ['ok', 'issuer', 'no_account', 'no_trustline', 'not_authorized', 'unreadable']) { expect(`v_${v}` in WALR, v).toBe(true); }
    for (const v of ['issuer', 'no_account', 'no_trustline', 'not_authorized', 'unreadable']) { expect(`h_${v}` in WALR, v).toBe(true); }
    for (const [k, v] of Object.entries(WALR)) { expect(v.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(v.en), k).toBe(false); }
  });
  it('the escrow section has the tab, in the "path" group', () => {
    const t = read('components/admin/escrow-tab.tsx');
    expect(t).toContain("id: 'wallets'"); expect(t).toContain('WalletReadyPanel');
  });
});
