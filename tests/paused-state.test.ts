import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Address, StrKey, xdr } from '@stellar/stellar-sdk';
import { pausedOfInstance } from '@/lib/paused-state';
import { EMRG } from '@/lib/admin-panels-i18n';
import { groupOf } from '@/lib/admin-roles';

const read = (p: string) => readFileSync(p, 'utf8');
const C = StrKey.encodeContract(Buffer.alloc(32, 7));
const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const keyOf = (name: string) => xdr.ScVal.scvVec([sym(name)]);
const instance = (entries: [xdr.ScVal, xdr.ScVal][] | null): xdr.LedgerEntryData =>
  xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({
    ext: new xdr.ExtensionPoint(0), contract: new Address(C).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(),
    durability: xdr.ContractDataDurability.persistent(),
    val: xdr.ScVal.scvContractInstance(new xdr.ScContractInstance({
      executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.alloc(32, 1)),
      storage: entries ? entries.map(([k, v]) => new xdr.ScMapEntry({ key: k, val: v })) : null,
    })),
  }));

describe('reading the pause switch from a contract instance', () => {
  it('true when the Paused key holds true, false when it holds false', () => {
    expect(pausedOfInstance(instance([[keyOf('Threshold'), xdr.ScVal.scvU32(2)], [keyOf('Paused'), xdr.ScVal.scvBool(true)]]))).toBe(true);
    expect(pausedOfInstance(instance([[keyOf('Paused'), xdr.ScVal.scvBool(false)]]))).toBe(false);
  });
  it('no key (or no storage at all) means running, as the contracts read it', () => {
    expect(pausedOfInstance(instance([[keyOf('Threshold'), xdr.ScVal.scvU32(2)]]))).toBe(false);
    expect(pausedOfInstance(instance(null))).toBe(false);
  });
  it('a look-alike key is not the switch, and a value that is not a boolean is not guessed', () => {
    expect(pausedOfInstance(instance([[keyOf('QPaused'), xdr.ScVal.scvBool(true)]]))).toBe(false);
    expect(pausedOfInstance(instance([[sym('Paused'), xdr.ScVal.scvBool(true)]]))).toBe(false);
    expect(pausedOfInstance(instance([[xdr.ScVal.scvVec([sym('Paused'), xdr.ScVal.scvU32(1)]), xdr.ScVal.scvBool(true)]]))).toBe(false);
    expect(pausedOfInstance(instance([[keyOf('Paused'), xdr.ScVal.scvU32(1)]]))).toBeNull();
  });
  it('gives nothing for an entry that is not a contract instance', () => {
    const other = xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({
      ext: new xdr.ExtensionPoint(0), contract: new Address(C).toScAddress(), key: xdr.ScVal.scvVoid(),
      durability: xdr.ContractDataDurability.persistent(), val: xdr.ScVal.scvU32(1),
    }));
    expect(pausedOfInstance(other)).toBeNull();
  });
});

describe('it matches the contracts', () => {
  it('both contracts keep Paused as a unit variant in instance storage, and read a missing value as running', () => {
    for (const f of ['contracts/deal/src/lib.rs', 'contracts/shares/src/lib.rs']) {
      const s = read(f);
      expect(s).toMatch(/enum Key \{[^}]*\n\s*Paused,/);
      expect(s).toContain('env.storage().instance().set(&Key::Paused, &paused);');
      expect(s).toContain('env.storage().instance().get(&Key::Paused).unwrap_or(false)');
    }
  });
});

describe('the route and the screen', () => {
  it('the route is owner only, reads only, and is in no role group', () => {
    expect(groupOf('contract-paused')).toBe('owner');
    const r = read('app/api/admin/contract-paused/route.ts'); const s = read('lib/paused-server.ts');
    expect(r).toContain('isAdminRequest'); expect(r).not.toMatch(/export async function (GET|PUT|DELETE)/);
    expect(r + s).not.toMatch(/sendTransaction|signTransaction|Keypair|simulateTransaction/);
  });
  it('the screen reads the state and has words for each answer in both languages', () => {
    expect(read('components/admin/emergency-panel.tsx')).toContain("'/api/admin/contract-paused'");
    for (const k of ['state', 'st_paused', 'st_running', 'st_unknown', 'st_not_found', 'st_checking', 'refresh', 'st_already_paused', 'st_already_running']) {
      const w = (EMRG as Record<string, { ar: string; en: string }>)[k];
      expect(w, k).toBeTruthy(); expect(w.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(w.en), k).toBe(false);
    }
  });
});
