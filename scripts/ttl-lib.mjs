// Pure helpers of scripts/ttl-extend.mjs, kept apart so tests/ttl.test.ts can check them without a network.
// The entries it can extend: a contract instance (its settings), its wasm code, and one deal.
import { Address, Contract, StrKey, nativeToScVal, xdr } from '@stellar/stellar-sdk';

export const LEDGERS_PER_DAY = 17_280;
export const MAX_DAYS = 365;
export const DEFAULT_DAYS = 90;

/** Reads the command line. Throws a plain message. Nothing is sent unless --send is given. */
export function parseArgs(argv) {
  const get = (n) => { const i = argv.indexOf(n); return i < 0 ? null : argv[i + 1] ?? null; };
  const contract = get('--contract');
  if (!contract || !StrKey.isValidContract(contract)) throw new Error('--contract must be a contract address (C...)');
  const wasm = get('--wasm');
  if (wasm !== null && !/^[0-9a-f]{64}$/.test(wasm)) throw new Error('--wasm must be the 64 character wasm hash (lower case hex)');
  const deal = get('--deal');
  if (deal !== null && !/^[1-9][0-9]{0,19}$/.test(deal)) throw new Error('--deal must be a deal number (a whole number from 1)');
  const daysText = get('--days');
  const days = daysText === null ? DEFAULT_DAYS : Number(daysText);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw new Error(`--days must be a whole number from 1 to ${MAX_DAYS}`);
  return { contract, wasm, deal, days, send: argv.includes('--send') };
}

/** The ledger entries to extend, in a fixed order: the contract instance, then its code, then the deal. */
export function footprintKeys({ contract, wasm, deal }) {
  const keys = [new Contract(contract).getFootprint()];
  if (wasm) keys.push(xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(wasm, 'hex') })));
  if (deal) {
    keys.push(xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
      contract: new Address(contract).toScAddress(),
      key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Deal'), nativeToScVal(BigInt(deal), { type: 'u64' })]),
      durability: xdr.ContractDataDurability.persistent(),
    })));
  }
  return keys;
}

/** How many ledgers from now the entries should live. */
export const ledgersFor = (days) => days * LEDGERS_PER_DAY;
