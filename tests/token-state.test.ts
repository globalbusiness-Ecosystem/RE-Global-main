import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Address, StrKey, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { capsCheck, parseTokenInfo, tokenInfoOfEntry, tokenLedgerKey } from '@/lib/token-state';
import { EMRG } from '@/lib/admin-panels-i18n';
import { groupOf } from '@/lib/admin-roles';

const read = (p: string) => readFileSync(p, 'utf8');
const C = StrKey.encodeContract(Buffer.alloc(32, 7));
const T = StrKey.encodeContract(Buffer.alloc(32, 9));
const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const e = (k: string, v: xdr.ScVal) => new xdr.ScMapEntry({ key: sym(k), val: v });
const i128 = (n: bigint) => nativeToScVal(n, { type: 'i128' });
const infoVal = (perDeal: bigint, total: bigint, paused: boolean) => xdr.ScVal.scvMap([e('paused', xdr.ScVal.scvBool(paused)), e('per_deal', i128(perDeal)), e('total', i128(total))]);
const entry = (val: xdr.ScVal) => xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({
  ext: new xdr.ExtensionPoint(0), contract: new Address(C).toScAddress(), key: sym('k'), durability: xdr.ContractDataDurability.persistent(), val,
}));

describe('the key and the entry', () => {
  it('the key is Token(address) in persistent storage of the contract, the way the contract builds it', () => {
    const k = tokenLedgerKey(C, T).contractData();
    expect(k.durability().name).toBe('persistent');
    expect(Address.fromScAddress(k.contract()).toString()).toBe(C);
    const parts = k.key().vec()!;
    expect(parts.length).toBe(2); expect(parts[0].sym().toString()).toBe('Token'); expect(Address.fromScVal(parts[1]).toString()).toBe(T);
  });
  it('reads a real entry (a map of symbols, big numbers kept exact)', () => {
    expect(tokenInfoOfEntry(entry(infoVal(BigInt('123456789012345678901234'), BigInt('999999999999999999999999999'), true)))).toEqual({ perDeal: BigInt('123456789012345678901234'), total: BigInt('999999999999999999999999999'), paused: true });
    expect(tokenInfoOfEntry(entry(infoVal(BigInt(5), BigInt(50), false)))?.paused).toBe(false);
  });
  it('gives nothing when the shape is not the expected one', () => {
    expect(tokenInfoOfEntry(entry(sym('x')))).toBeNull();
    expect(tokenInfoOfEntry(entry(xdr.ScVal.scvMap([e('per_deal', i128(BigInt(1))), e('total', i128(BigInt(2)))])))).toBeNull();
    expect(parseTokenInfo(null)).toBeNull(); expect(parseTokenInfo({ per_deal: '1', total: 2, paused: false })).toBeNull();
  });
});

describe('what lower_caps would do', () => {
  const info = { perDeal: BigInt(100), total: BigInt(1000), paused: false };
  it('accepts a lower or equal cap, says when nothing changes, and refuses a raise', () => {
    expect(capsCheck(info, '50', '1000')).toBe('ok'); expect(capsCheck(info, '100', '500')).toBe('ok');
    expect(capsCheck(info, '100', '1000')).toBe('same');
    expect(capsCheck(info, '101', '1000')).toBe('raises'); expect(capsCheck(info, '100', '1001')).toBe('raises');
  });
  it('a total under the per deal cap is refused, and unfinished numbers say nothing', () => {
    expect(capsCheck(info, '60', '50')).toBe('bad_numbers');
    for (const [p, t] of [['', '5'], ['5', ''], ['0', '5'], ['1.5', '5'], ['-1', '5']]) expect(capsCheck(info, p, t), `${p}/${t}`).toBeNull();
  });
  it('is the same rule as the contract', () => {
    expect(read('contracts/deal/src/lib.rs')).toContain('if per_deal <= 0 || total < per_deal || per_deal > info.per_deal || total > info.total {');
    expect(read('contracts/deal/src/lib.rs')).toContain('pub struct TokenInfo {\n    pub per_deal: i128,\n    pub total: i128,\n    pub paused: bool,\n}');
    expect(read('contracts/deal/src/lib.rs')).toContain('let k = Key::Token(token.clone());');
  });
});

describe('the route and the screen', () => {
  it('the route is owner only and reads only', () => {
    expect(groupOf('token-state')).toBe('owner');
    const r = read('app/api/admin/token-state/route.ts'); const s = read('lib/token-server.ts');
    expect(r).toContain('isAdminRequest'); expect(r).not.toMatch(/export async function (GET|PUT|DELETE)/);
    expect(r + s).not.toMatch(/sendTransaction|signTransaction|Keypair|simulateTransaction/);
  });
  it('the screen reads it and has words for every answer in both languages', () => {
    expect(read('components/admin/emergency-panel.tsx')).toContain("'/api/admin/token-state'");
    for (const k of ['tk_title', 'tk_caps', 'tk_not_listed', 'tk_already_paused', 'tk_already_running', 'cc_ok', 'cc_same', 'cc_raises', 'cc_bad_numbers']) {
      const w = (EMRG as Record<string, { ar: string; en: string }>)[k];
      expect(w, k).toBeTruthy(); expect(w.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(w.en), k).toBe(false);
    }
  });
});
