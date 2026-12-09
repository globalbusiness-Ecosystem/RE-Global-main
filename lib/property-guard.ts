import type { DeployedContract } from '@/lib/deployed-contracts';
import { toPublic, type OnchainPublic } from '@/lib/onchain-link';
import { expectedKind, type LabState } from '@/lib/property-path';

// When may a person see "this property is guarded by a smart contract"? Only when the property is tied to a contract of the right kind,
// the lab says that contract is ready, and the owner chose to show it (not hidden, not retired). Pure: the rest of the road (owner, price,
// offer) does not matter to the person looking, only that the promise is true. Never includes an arbiter address.

export const PROPERTY_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export function guardFor(i: { propertyType: string; entry: DeployedContract | null; lab: LabState | null }): OnchainPublic | null {
  const e = i.entry;
  if (!e || e.kind !== expectedKind(i.propertyType) || i.lab !== 'ready') return null;
  return toPublic(e);
}
