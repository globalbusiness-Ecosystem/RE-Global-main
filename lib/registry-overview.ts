import { KINDS, STATUSES, type DeployedContract } from '@/lib/deployed-contracts';

// Pure counts and filters for the list of deployed contracts in the admin. Nothing here reads the network or holds a key.

type Row = Pick<DeployedContract, 'contractId' | 'kind' | 'status' | 'visibility' | 'arbiters' | 'threshold' | 'wasmHash' | 'label' | 'note'>;

export type RegistryStats = { total: number; byStatus: Record<(typeof STATUSES)[number], number>; byKind: Record<(typeof KINDS)[number], number>; visible: number; hidden: number; noHash: number; allMustSign: number };

export function registryStats(rows: Row[]): RegistryStats {
  const byStatus = { test: 0, candidate: 0, retired: 0 };
  const byKind = { deal: 0, escrow: 0, shares: 0, registry: 0 };
  let visible = 0, noHash = 0, allMustSign = 0;
  for (const r of rows) {
    if (r.status in byStatus) byStatus[r.status] += 1;
    if (r.kind in byKind) byKind[r.kind] += 1;
    if (r.visibility === 'public') visible += 1;
    if (!r.wasmHash) noHash += 1;
    // every arbiter must sign: one lost key then locks the money, so the owner sees it at a glance
    if (r.kind === 'deal' && r.arbiters.length > 1 && r.threshold === r.arbiters.length) allMustSign += 1;
  }
  return { total: rows.length, byStatus, byKind, visible, hidden: rows.length - visible, noHash, allMustSign };
}

export type RegistryFilters = { kind: string; status: string; visibility: string; q: string };

export function filterRows<T extends Row>(rows: T[], f: RegistryFilters): T[] {
  const q = f.q.trim().toLowerCase().slice(0, 80);
  return rows.filter((r) =>
    (f.kind === 'all' || r.kind === f.kind) &&
    (f.status === 'all' || r.status === f.status) &&
    (f.visibility === 'all' || r.visibility === f.visibility) &&
    (q === '' || r.contractId.toLowerCase().includes(q) || r.label.toLowerCase().includes(q) || r.note.toLowerCase().includes(q)));
}
