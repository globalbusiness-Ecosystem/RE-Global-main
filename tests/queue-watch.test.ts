import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Address, StrKey, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { settingsOfInstance } from '@/lib/instance-state';
import { diffSets, fmtEta, shortAddr, watchNotes } from '@/lib/queue-watch';
import { EMRG } from '@/lib/admin-panels-i18n';
import { groupOf } from '@/lib/admin-roles';

const read = (p: string) => readFileSync(p, 'utf8');
const C = StrKey.encodeContract(Buffer.alloc(32, 7));
const A = [1, 2, 3, 4].map((n) => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, n)));
const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const key = (name: string) => xdr.ScVal.scvVec([sym(name)]);
const vec = (xs: string[]) => xdr.ScVal.scvVec(xs.map((a) => new Address(a).toScVal()));
const e = (k: string, v: xdr.ScVal) => new xdr.ScMapEntry({ key: sym(k), val: v });
const pending = (arbiters: string[], threshold: number, eta: number) => xdr.ScVal.scvMap([e('arbiters', vec(arbiters)), e('eta', nativeToScVal(BigInt(eta), { type: 'u64' })), e('threshold', nativeToScVal(threshold, { type: 'u32' }))]);
const instance = (entries: [string, xdr.ScVal][]): xdr.LedgerEntryData => xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({
  ext: new xdr.ExtensionPoint(0), contract: new Address(C).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent(),
  val: xdr.ScVal.scvContractInstance(new xdr.ScContractInstance({
    executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.alloc(32, 1)),
    storage: entries.map(([n, v]) => new xdr.ScMapEntry({ key: key(n), val: v })),
  })),
}));
const base: [string, xdr.ScVal][] = [['Arbiters', vec(A.slice(0, 3))], ['Threshold', nativeToScVal(2, { type: 'u32' })], ['Paused', xdr.ScVal.scvBool(false)]];

describe('reading who controls a contract', () => {
  it('reads the arbiters and the quorum, and no waiting change', () => {
    expect(settingsOfInstance(instance(base))).toEqual({ arbiters: A.slice(0, 3), threshold: 2, queued: null });
  });
  it('reads a waiting change with its time', () => {
    const s = settingsOfInstance(instance([...base, ['Queued', pending([A[0], A[1], A[3]], 2, 1_900_000_000)]]));
    expect(s?.queued).toEqual({ arbiters: [A[0], A[1], A[3]], threshold: 2, eta: 1_900_000_000 });
  });
  it('gives nothing when a value is not in the expected shape, so nothing is guessed', () => {
    expect(settingsOfInstance(instance([['Arbiters', xdr.ScVal.scvU32(1)]]))).toBeNull();
    expect(settingsOfInstance(instance([...base, ['Queued', xdr.ScVal.scvU32(1)]]))).toBeNull();
    expect(settingsOfInstance(xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({ ext: new xdr.ExtensionPoint(0), contract: new Address(C).toScAddress(), key: xdr.ScVal.scvVoid(), durability: xdr.ContractDataDurability.persistent(), val: xdr.ScVal.scvU32(1) })))).toBeNull();
  });
});

describe('what the owner is told', () => {
  const live = { arbiters: A.slice(0, 3), threshold: 2, queued: null };
  const reg = { arbiters: A.slice(0, 3), threshold: 2 };
  it('nothing when the registry matches and nothing waits (the order of the arbiters does not matter)', () => {
    expect(watchNotes(live, reg, 10)).toEqual([]);
    expect(watchNotes(live, { arbiters: [A[2], A[0], A[1]], threshold: 2 }, 10)).toEqual([]);
  });
  it('says when the registry no longer matches the network', () => {
    expect(watchNotes(live, { ...reg, threshold: 3 }, 10).map((n) => n.id)).toEqual(['drift']);
    expect(watchNotes(live, { arbiters: A.slice(0, 2), threshold: 2 }, 10).map((n) => n.id)).toEqual(['drift']);
  });
  it('says what a waiting change would do and whether anyone can apply it already', () => {
    const q = { ...live, queued: { arbiters: [A[0], A[1], A[3]], threshold: 3, eta: 1000 } };
    const waiting = watchNotes(q, reg, 999);
    expect(waiting.map((n) => n.id)).toEqual(['queued_waiting', 'adds', 'removes', 'threshold']);
    expect(waiting[1].vars.list).toBe(shortAddr(A[3])); expect(waiting[2].vars.list).toBe(shortAddr(A[2])); expect(waiting[3].vars).toEqual({ a: 2, b: 3 });
    expect(watchNotes(q, reg, 1000)[0].id).toBe('queued_ready');
  });
  it('small helpers', () => {
    expect(diffSets(['a', 'b'], ['b', 'c'])).toEqual({ added: ['c'], removed: ['a'] });
    expect(fmtEta(1_900_000_000)).toBe('2030-03-17 17:46 UTC');
    expect(shortAddr(A[0])).toMatch(/^G.{4}….{4}$/);
  });
});

describe('it matches the contracts', () => {
  it('both keep the waiting change in instance storage as Pending, and the quorum can cancel it before it is applied', () => {
    for (const f of ['contracts/deal/src/lib.rs', 'contracts/shares/src/lib.rs']) {
      const s = read(f);
      expect(s).toContain('pub struct Pending {\n    pub arbiters: Vec<Address>,\n    pub threshold: u32,\n    pub eta: u64,\n}');
      expect(s).toContain('env.storage().instance().set(&Key::Queued,');
      expect(s).toContain('pub fn cancel_arbiters(env: Env, signers: Vec<Address>) -> Result<(), Error> {\n        check_signers(&env, &signers)?;\n        env.storage().instance().remove(&Key::Queued);');
    }
  });
});

describe('the route and the screen', () => {
  it('the route is owner only and reads only', () => {
    expect(groupOf('contract-settings')).toBe('owner');
    const r = read('app/api/admin/contract-settings/route.ts'); const s = read('lib/settings-server.ts');
    expect(r).toContain('isAdminRequest'); expect(r).not.toMatch(/export async function (GET|PUT|DELETE)/);
    expect(r + s).not.toMatch(/sendTransaction|signTransaction|Keypair|simulateTransaction/);
  });
  it('the screen reads it and has words for every answer in both languages', () => {
    expect(read('components/admin/emergency-panel.tsx')).toContain("'/api/admin/contract-settings'");
    for (const k of ['cfg_title', 'cfg_live', 'w_none', 'w_drift', 'w_queued_waiting', 'w_queued_ready', 'w_adds', 'w_removes', 'w_threshold', 'a_cancel_queue', 'x_cancel_queue_deal', 'x_cancel_queue_shares']) {
      const w = (EMRG as Record<string, { ar: string; en: string }>)[k];
      expect(w, k).toBeTruthy(); expect(w.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(w.en), k).toBe(false);
    }
  });
});
