import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Address, xdr } from '@stellar/stellar-sdk';
import { DEPC } from '@/lib/admin-panels-i18n';
import { parseWasmHash, wasmHashOfInstance } from '@/lib/wasm-hash';

const read = (p: string) => readFileSync(p, 'utf8');
const CID = 'CCRENVNPQNRC434NRALED3KWIXFQ3XQXUPVCIGQQ2FB6VWGR4YE4YAJX';

const instanceEntry = (exec: xdr.ContractExecutable): xdr.LedgerEntryData =>
  xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({
    ext: new xdr.ExtensionPoint(0),
    contract: new Address(CID).toScAddress(),
    key: xdr.ScVal.scvLedgerKeyContractInstance(),
    durability: xdr.ContractDataDurability.persistent(),
    val: xdr.ScVal.scvContractInstance(new xdr.ScContractInstance({ executable: exec, storage: null })),
  }));

describe('reading the wasm hash of a contract instance', () => {
  it('gives the 64-character hash the instance points to', () => {
    const h = wasmHashOfInstance(instanceEntry(xdr.ContractExecutable.contractExecutableWasm(Buffer.alloc(32, 0xab))));
    expect(h).toBe('ab'.repeat(32));
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });
  it('gives nothing for a built-in asset contract or for an entry that is not a contract', () => {
    expect(wasmHashOfInstance(instanceEntry(xdr.ContractExecutable.contractExecutableStellarAsset()))).toBeNull();
    const other = xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({
      ext: new xdr.ExtensionPoint(0), contract: new Address(CID).toScAddress(), key: xdr.ScVal.scvVoid(),
      durability: xdr.ContractDataDurability.persistent(), val: xdr.ScVal.scvU32(1),
    }));
    expect(wasmHashOfInstance(other)).toBeNull();
  });
});

describe('parseWasmHash', () => {
  it('accepts 64 hex characters in any case and trims', () => {
    expect(parseWasmHash(' ' + 'AB'.repeat(32) + ' ')).toBe('ab'.repeat(32));
  });
  it('refuses anything else', () => {
    for (const bad of ['', 'ab', 'zz'.repeat(32), 'ab'.repeat(33), null, 5, {}]) expect(parseWasmHash(bad), String(bad)).toBeNull();
  });
});

describe('the admin button', () => {
  it('the route reads the hash from the chain, answers each failure differently, and logs the old and the new hash', () => {
    const r = read('app/api/admin/deployed-contracts/route.ts');
    expect(r).toContain("body.action === 'hash'"); expect(r).toContain('readWasmHash(id)');
    for (const reason of ['unreachable', 'not_found', 'not_wasm']) expect(r, reason).toContain(reason);
    expect(r).toContain("logAdmin('deployedcontracts.hash'"); expect(r).toContain('from: row.wasmHash');
  });
  it('the chain reader only reads: it retries, signs nothing, sends nothing', () => {
    const s = read('lib/chain-wasm-server.ts');
    expect(s).toContain('getLedgerEntries'); expect(s).toContain('attempt <= 3');
    expect(s).not.toMatch(/Keypair|signTransaction|sendTransaction|secret/i);
  });
  it('every listed contract has the button, and the words exist in both languages', () => {
    expect(read('components/admin/deployed-contracts-panel.tsx')).toContain("post({ action: 'hash', contractId: r.contractId }");
    for (const k of ['readHash', 'hashSaved', 'noHash'] as const) { expect(DEPC[k].ar.length, k).toBeGreaterThan(3); expect(/[\u0600-\u06FF]/.test(DEPC[k].en), k).toBe(false); }
  });
});
