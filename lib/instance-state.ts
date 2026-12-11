import { scValToNative, xdr } from '@stellar/stellar-sdk';

// What a contract keeps in its instance storage that decides who controls it: the arbiter list, the quorum, and a change of both that is waiting out the timelock
// (Key::Queued, the struct Pending { arbiters, threshold, eta }). Both contracts keep them the same way. Pure: it reads an entry the caller already fetched.

export type Queued = { arbiters: string[]; threshold: number; eta: number };
export type Settings = { arbiters: string[] | null; threshold: number | null; queued: Queued | null };

const nameOf = (k: xdr.ScVal): string | null => {
  if (k.switch().name !== 'scvVec') return null;
  const p = k.vec();
  return p && p.length === 1 && p[0].switch().name === 'scvSymbol' ? p[0].sym().toString() : null;
};
const addresses = (v: unknown): string[] | null => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : null);
const small = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : typeof v === 'bigint' && v >= BigInt(0) && v < BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : null);

/** The arbiters, the quorum and the waiting change of a contract instance entry, or null when the entry is not a contract instance or its values are not in the expected shape. */
export function settingsOfInstance(data: xdr.LedgerEntryData): Settings | null {
  try {
    if (data.switch().name !== 'contractData') return null;
    const val = data.contractData().val();
    if (val.switch().name !== 'scvContractInstance') return null;
    const out: Settings = { arbiters: null, threshold: null, queued: null };
    for (const e of val.instance().storage() ?? []) {
      const name = nameOf(e.key());
      if (name === 'Arbiters') { out.arbiters = addresses(scValToNative(e.val())); if (!out.arbiters) return null; }
      else if (name === 'Threshold') { out.threshold = small(scValToNative(e.val())); if (out.threshold === null) return null; }
      else if (name === 'Queued') {
        const o = scValToNative(e.val()) as Record<string, unknown> | null;
        const arbiters = addresses(o?.arbiters); const threshold = small(o?.threshold); const eta = small(o?.eta);
        if (!arbiters || threshold === null || eta === null) return null;
        out.queued = { arbiters, threshold, eta };
      }
    }
    return out;
  } catch { return null; }
}
