import { isContractId, NETWORKS, validateEscrowConfig } from '@/lib/escrow-config';

// The list of contracts the owner deployed (on the test network). It only remembers where each contract lives and how it is set up;
// it holds no key and sends nothing. `visibility` says whether users may see the contract (private until the owner publishes it). The deal contract carries its arbiters and threshold, the others do not.

export const KINDS = ['deal', 'escrow', 'shares', 'registry'] as const;
export const STATUSES = ['test', 'candidate', 'retired'] as const;
export const VISIBILITIES = ['private', 'public'] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export type Kind = (typeof KINDS)[number];
export type Status = (typeof STATUSES)[number];

export interface DeployedContract {
  contractId: string; kind: Kind; network: string; status: Status; visibility: Visibility;
  arbiters: string[]; threshold: number; wasmHash: string; label: string; note: string;
}
export type EntryIssue = 'contract_id' | 'kind' | 'network' | 'status' | 'arbiters' | 'wasm_hash';
export type EntryCheck = { ok: true; value: DeployedContract; warnings: ('all_must_sign' | 'weak_threshold' | 'few_arbiters')[] } | { ok: false; issues: EntryIssue[] };

const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, max);

export function validateEntry(x: unknown): EntryCheck {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const issues: EntryIssue[] = [];
  const contractId = typeof o.contractId === 'string' ? o.contractId.trim() : '';
  if (!isContractId(contractId)) issues.push('contract_id');
  const kind = (KINDS as readonly unknown[]).includes(o.kind) ? (o.kind as Kind) : null;
  if (!kind) issues.push('kind');
  const network = typeof o.network === 'string' && o.network in NETWORKS ? o.network : null;
  if (!network) issues.push('network');
  const status = (STATUSES as readonly unknown[]).includes(o.status) ? (o.status as Status) : null;
  if (!status) issues.push('status');
  const visibility: Visibility = o.visibility === 'public' ? 'public' : 'private';
  const wasmHash = typeof o.wasmHash === 'string' ? o.wasmHash.trim().toLowerCase() : '';
  if (wasmHash && !/^[0-9a-f]{64}$/.test(wasmHash)) issues.push('wasm_hash');
  let arbiters: string[] = []; let threshold = 0;
  let warnings: ('all_must_sign' | 'weak_threshold' | 'few_arbiters')[] = [];
  if (kind === 'deal') {
    const c = validateEscrowConfig(o.arbiters, o.threshold);
    if (!c.ok) issues.push('arbiters');
    else {
      arbiters = c.value.arbiters; threshold = c.value.threshold;
      if (threshold === arbiters.length && arbiters.length > 1) warnings.push('all_must_sign');
      if (c.warnings.includes('weak_threshold') && threshold !== arbiters.length) warnings.push('weak_threshold');
      if (c.warnings.includes('few_arbiters')) warnings.push('few_arbiters');
    }
  }
  if (issues.length || !kind || !network || !status) return { ok: false, issues };
  warnings = [...new Set(warnings)];
  return { ok: true, value: { contractId, kind, network, status, visibility, arbiters, threshold, wasmHash, label: clean(o.label, 60), note: clean(o.note, 160) }, warnings };
}
