import type { xdr } from '@stellar/stellar-sdk';

// The code a contract runs is named by the hash of its wasm file. Reading that hash from the chain (instead of typing it) is what makes
// "the code on the chain is the code the lab tested" a fact and not a claim. Pure: it only reads an entry the caller already fetched.

export const WASM_HASH_RE = /^[0-9a-f]{64}$/;

export const parseWasmHash = (x: unknown): string | null => {
  const s = typeof x === 'string' ? x.trim().toLowerCase() : '';
  return WASM_HASH_RE.test(s) ? s : null;
};

/** The wasm hash a contract instance entry points to, or null when the entry is not a contract instance that runs wasm. */
export function wasmHashOfInstance(data: xdr.LedgerEntryData): string | null {
  if (data.switch().name !== 'contractData') return null;
  const val = data.contractData().val();
  if (val.switch().name !== 'scvContractInstance') return null;
  const exec = val.instance().executable();
  if (exec.switch().name !== 'contractExecutableWasm') return null;
  return Buffer.from(exec.wasmHash()).toString('hex');
}
