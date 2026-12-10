import { cv } from '@/lib/contract-view-labels';
import { protectionVars, protectionsFor } from '@/lib/protections';
import type { OnchainPublic } from '@/lib/onchain-link';

type Key = Parameters<typeof cv>[0];

// "Your protections": what the contract code guarantees, in the person's language. A plain <details>, so it opens without any script.
// Only what is true for this kind of contract is listed (lib/protections.ts), and every number comes from the contract's own limits.
export function ProtectionList({ info, language }: { info: OnchainPublic; language: string }) {
  const ids = protectionsFor(info.kind, info.required);
  if (ids.length === 0) return null;
  const vars = protectionVars(info.required, info.total);
  return (
    <details className="mt-2" data-testid="protections">
      <summary className="cursor-pointer font-medium">{cv('protectTitle', language)}</summary>
      <ul className="mt-1 list-disc space-y-1 ps-5 opacity-90">
        {ids.map((id) => <li key={id}>{cv(`p_${id}` as Key, language, vars)}</li>)}
      </ul>
    </details>
  );
}
