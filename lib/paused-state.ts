import type { xdr } from '@stellar/stellar-sdk';

// Is a contract paused right now? The contracts keep the switch in their instance storage under the key Paused (a unit variant of their Key enum, stored as the
// one element list ["Paused"]); no key means never paused (the contracts read it with unwrap_or(false)). Pure: it reads an entry the caller already fetched.

/** true = paused, false = running, null = the entry is not a contract instance (or its settings cannot be read). */
export function pausedOfInstance(data: xdr.LedgerEntryData): boolean | null {
  if (data.switch().name !== 'contractData') return null;
  const val = data.contractData().val();
  if (val.switch().name !== 'scvContractInstance') return null;
  const storage = val.instance().storage();
  if (!storage) return false;
  for (const e of storage) {
    const k = e.key();
    if (k.switch().name !== 'scvVec') continue;
    const parts = k.vec();
    if (!parts || parts.length !== 1 || parts[0].switch().name !== 'scvSymbol' || parts[0].sym().toString() !== 'Paused') continue;
    const v = e.val();
    return v.switch().name === 'scvBool' ? v.b() : null;
  }
  return false;
}
