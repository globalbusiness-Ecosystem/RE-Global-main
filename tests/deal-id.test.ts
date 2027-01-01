import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEALB } from '@/lib/admin-panels-i18n';
import { dealLedgerKey, dealRef, dealRefDocId, parseDealId, parseDealRef, shortDealRef } from '@/lib/deal-id';

const read = (p: string) => readFileSync(p, 'utf8');
const C = 'CCRENVNPQNRC434NRALED3KWIXFQ3XQXUPVCIGQQ2FB6VWGR4YE4YAJX';

describe('the deal number', () => {
  it('accepts digits from 1 up to the largest u64, as text or as a safe integer', () => {
    expect(parseDealId('1')).toBe('1'); expect(parseDealId(' 42 ')).toBe('42'); expect(parseDealId(7)).toBe('7');
    expect(parseDealId('18446744073709551615')).toBe('18446744073709551615');
  });
  it('refuses zero, leading zeros, signs, decimals, text, empty and anything above u64', () => {
    for (const x of ['0', '007', '-1', '+1', '1.5', '1e3', 'abc', '', ' ', '18446744073709551616', '99999999999999999999', null, undefined, {}, 0, -3, 1.5, NaN]) expect(parseDealId(x), String(x)).toBeNull();
  });
});

describe('the deal reference', () => {
  it('is the contract and the number, and reads back the same', () => {
    expect(dealRef(C, '12')).toBe(`${C}:12`);
    expect(parseDealRef(dealRef(C, '12'))).toEqual({ contractId: C, dealId: '12' });
    expect(shortDealRef(C, '12')).toBe('D-YAJX-12');
    expect(dealRefDocId(C, '12')).toBe(`${C}_12`);
  });
  it('refuses a malformed reference', () => {
    for (const x of ['', C, `${C}:`, `${C}:0`, `${C}:1:2`, 'GABC:1', `${C}:x`, 5, null]) expect(parseDealRef(x), String(x)).toBeNull();
  });
});

describe('the key the chain keeps a deal under', () => {
  it('is Key::Deal(id): a vector of the symbol Deal and the u64 id, persistent', () => {
    const k = dealLedgerKey(C, '5').contractData();
    expect(k.durability().name).toBe('persistent');
    const v = k.key().vec()!;
    expect(v).toHaveLength(2);
    expect(v[0].sym().toString()).toBe('Deal');
    expect(v[1].u64().toString()).toBe('5');
  });
  it('carries the largest id without losing a digit', () => {
    expect(dealLedgerKey(C, '18446744073709551615').contractData().key().vec()![1].u64().toString()).toBe('18446744073709551615');
  });
});

describe('the tie is checked, written once, and unique', () => {
  it('the route is owner only in effect: no role group, checks the chain read only, and logs the tie', () => {
    const r = read('app/api/admin/deal-binding/route.ts');
    expect(r).toContain('isAdminRequest'); expect(r).toContain('readDealNative(contractId, dealId)'); expect(r).toContain('checkBinding(');
    expect(r.indexOf('check.problems.length) return')).toBeLessThan(r.indexOf('await bindDeal(')); expect(r).toContain("entry.kind !== 'deal'");
    for (const e of ['unreachable', 'not_found', 'locked', 'taken']) expect(r, e).toContain(e);
    expect(r).toContain("logAdmin('dealbinding.bind'");
    expect(r).not.toMatch(/Keypair|signTransaction|sendTransaction|secret/i);
  });
  it('the server writes both records in one transaction and never overwrites a tie', () => {
    const s = read('lib/deal-binding-server.ts');
    expect(s).toContain('runTransaction'); expect(s).toContain("'deal_refs'");
    expect(s).toContain("return 'locked'"); expect(s).toContain("return 'taken'");
    expect(s.match(/tx\.(update|set)\(/g)).toHaveLength(2);
  });
  it('the chain reader only reads and retries', () => {
    const s = read('lib/chain-deal-server.ts');
    expect(s).toContain('getLedgerEntries'); expect(s).toContain('attempt <= 3');
    expect(s).not.toMatch(/Keypair|signTransaction|sendTransaction|secret/i);
  });
});

describe('the admin screen', () => {
  it('is a tab of the escrow section and asks before it ties', () => {
    expect(read('components/admin/escrow-tab.tsx')).toContain('<DealBindingPanel onUnauthorized={u} />');
    const p = read('components/admin/deal-binding-panel.tsx');
    expect(p).toContain('window.confirm'); expect(p).toContain("'/api/admin/deal-binding'");
  });
  it('every word exists in both languages', () => {
    for (const [k, w] of Object.entries(DEALB)) { expect(w.ar.length, k).toBeGreaterThan(1); expect(/[\u0600-\u06FF]/.test(w.en), k).toBe(false); }
  });
});
