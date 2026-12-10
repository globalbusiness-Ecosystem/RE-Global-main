import type { DeployedContract } from '@/lib/deployed-contracts';

// A review of the people who can decide a dispute. It reads only the list of contracts (public addresses) and says where the setup is weak.
// Pure: no key, no network. The contract itself enforces the rules; this tells the owner what the rules leave open.

export type FindingId = 'single' | 'few' | 'all_must_sign' | 'minority' | 'shared_signer';
export type Finding = { id: FindingId; contractId?: string; signer?: string; contracts?: string[] };

export function reviewArbiters(rows: DeployedContract[]): Finding[] {
  const live = rows.filter((r) => r.kind === 'deal' && r.status !== 'retired' && r.arbiters.length > 0);
  const out: Finding[] = [];
  for (const r of live) {
    const n = r.arbiters.length; const th = r.threshold;
    if (n === 1) out.push({ id: 'single', contractId: r.contractId });
    else {
      if (n < 3) out.push({ id: 'few', contractId: r.contractId });
      if (th >= n) out.push({ id: 'all_must_sign', contractId: r.contractId });
      if (th * 2 <= n) out.push({ id: 'minority', contractId: r.contractId });
    }
  }
  // the same address deciding disputes on two live contracts: one stolen key then reaches both
  const where = new Map<string, string[]>();
  for (const r of live) for (const a of new Set(r.arbiters)) where.set(a, [...(where.get(a) ?? []), r.contractId]);
  for (const [signer, contracts] of where) if (contracts.length > 1) out.push({ id: 'shared_signer', signer, contracts });
  return out;
}
