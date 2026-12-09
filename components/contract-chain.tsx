'use client';

import { OnchainChip } from '@/components/onchain-chip';
import { useOnchainGuard, useOnchainInfo } from '@/components/use-onchain-info';
import type { SmartContract } from '@/lib/firebase-database';

// The on-chain line under a contract in "My contracts". A contract tied to its own deal names that contract; otherwise the contract that guards
// its property; otherwise the platform's published one. Public data only.
export function ContractChain({ c, language }: { c: Pick<SmartContract, 'propertyId' | 'onchain'>; language: string }) {
  const own = useOnchainGuard(c.propertyId);
  const general = useOnchainInfo(c.onchain?.contractId);
  const info = c.onchain ? general : own ?? general;
  if (!info) return null;
  return <OnchainChip info={info} contractId={c.onchain?.contractId} dealId={c.onchain?.dealId} language={language} />;
}
