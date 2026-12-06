import { cv } from '@/lib/contract-view-labels';
import { verifyChainPath, type OnchainPublic } from '@/lib/onchain-link';

// A small line under a contract in "My contracts": the smart contract behind it, how many signatures release the money, and the link to its public page.
export function OnchainChip({ info, contractId, dealId, language }: { info: OnchainPublic; contractId?: string; dealId?: string; language: string }) {
  return (
    <div className="rounded-md border border-amber-500/20 bg-amber-500/5 px-2.5 py-2 text-[11px]">
      <p className="font-semibold text-amber-300">🔗 {cv('chainTitle', language)}</p>
      <p className="mt-0.5 text-foreground/80">{cv('chainSigners', language, { k: info.required, n: info.total })}</p>
      <p className="mt-0.5 text-muted-foreground">{cv('chainTest', language)}</p>
      <a href={verifyChainPath(contractId ?? info.contractId, dealId)} className="mt-1 inline-block text-accent underline">{cv('chainOpen', language)}</a>
    </div>
  );
}
