import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Address, StrKey, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { entryName, parseQueuedToken, queuedTokenLedgerKey, queuedTokenOfEntry, tokenLedgerKey } from '@/lib/token-state';
import { EMRG } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const C = StrKey.encodeContract(Buffer.alloc(32, 7));
const T = StrKey.encodeContract(Buffer.alloc(32, 9));
const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const e = (k: string, v: xdr.ScVal) => new xdr.ScMapEntry({ key: sym(k), val: v });
const entry = (val: xdr.ScVal) => xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({
  ext: new xdr.ExtensionPoint(0), contract: new Address(C).toScAddress(), key: sym('k'), durability: xdr.ContractDataDurability.persistent(), val,
}));
const pending = (p: bigint, t: bigint, eta: bigint) => xdr.ScVal.scvMap([e('eta', nativeToScVal(eta, { type: 'u64' })), e('per_deal', nativeToScVal(p, { type: 'i128' })), e('total', nativeToScVal(t, { type: 'i128' }))]);

describe('a waiting change of a token', () => {
  it('the key is QToken(address) in persistent storage, the way the contract builds it', () => {
    const k = queuedTokenLedgerKey(C, T).contractData();
    expect(k.durability().name).toBe('persistent');
    const parts = k.key().vec()!;
    expect(parts.length).toBe(2); expect(parts[0].sym().toString()).toBe('QToken'); expect(Address.fromScVal(parts[1]).toString()).toBe(T);
  });
  it('reads a real entry with exact big numbers and the time', () => {
    expect(queuedTokenOfEntry(entry(pending(BigInt('12345678901234567890'), BigInt('99999999999999999999999'), BigInt(1_900_000_000))))).toEqual({ perDeal: BigInt('12345678901234567890'), total: BigInt('99999999999999999999999'), eta: 1_900_000_000 });
  });
  it('gives nothing when the shape is not the expected one', () => {
    expect(queuedTokenOfEntry(entry(sym('x')))).toBeNull();
    expect(queuedTokenOfEntry(entry(xdr.ScVal.scvMap([e('per_deal', nativeToScVal(BigInt(1), { type: 'i128' }))])))).toBeNull();
    expect(parseQueuedToken(null)).toBeNull(); expect(parseQueuedToken({ per_deal: '1', total: 2, eta: 3 })).toBeNull();
  });
  it('tells the two kinds of token entry apart by their key, and nothing else', () => {
    expect(entryName(tokenLedgerKey(C, T))).toBe('Token');
    expect(entryName(queuedTokenLedgerKey(C, T))).toBe('QToken');
    expect(entryName(xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(C).toScAddress(), key: xdr.ScVal.scvVec([sym('Deal'), xdr.ScVal.scvU64(xdr.Uint64.fromString('1'))]), durability: xdr.ContractDataDurability.persistent() })))).toBeNull();
    expect(entryName(xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(C).toScAddress(), key: sym('Token'), durability: xdr.ContractDataDurability.persistent() })))).toBeNull();
  });
  it('matches the contract: queue_token stores PendingToken under QToken, and cancel_token removes it', () => {
    const s = read('contracts/deal/src/lib.rs');
    expect(s).toContain('pub struct PendingToken {\n    pub per_deal: i128,\n    pub total: i128,\n    pub eta: u64,\n}');
    expect(s).toContain('let k = Key::QToken(token.clone());\n        env.storage().persistent().set(&k, &PendingToken { per_deal, total, eta });');
    expect(s).toContain('pub fn cancel_token(env: Env, token: Address, signers: Vec<Address>) -> Result<(), Error> {\n        check_signers(&env, &signers)?;\n        env.storage().persistent().remove(&Key::QToken(token.clone()));');
  });
});

describe('the screen', () => {
  it('has words for the waiting token change and for cancelling it, in both languages', () => {
    for (const k of ['tq_waiting', 'tq_ready', 'a_cancel_token_queue', 'x_cancel_token_queue_deal']) {
      const w = (EMRG as Record<string, { ar: string; en: string }>)[k];
      expect(w, k).toBeTruthy(); expect(w.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(w.en), k).toBe(false);
    }
    expect(read('components/admin/emergency-panel.tsx')).toContain('shownTok.queued');
    expect(read('app/api/admin/token-state/route.ts')).not.toMatch(/sendTransaction|signTransaction|Keypair/);
  });
});
