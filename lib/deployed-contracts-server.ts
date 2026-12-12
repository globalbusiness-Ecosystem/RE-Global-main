import 'server-only';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { KINDS, STATUSES, type DeployedContract, type Status, type Visibility } from '@/lib/deployed-contracts';

// Firestore: deployed_contracts/{contractId}. It remembers the contracts the owner deployed. It holds no key and sends nothing.
const col = () => adminDb.collection('deployed_contracts');

export type Row = DeployedContract & { addedAt: string; addedBy: string; updatedAt: string; updatedBy: string };

export async function listDeployed(): Promise<Row[]> {
  const snap = await col().orderBy('addedAtMs', 'desc').limit(100).get();
  return snap.docs.map((d) => {
    const x = d.data();
    return {
      contractId: d.id,
      kind: (KINDS as readonly string[]).includes(x.kind) ? x.kind : 'deal',
      network: String(x.network ?? ''),
      visibility: x.visibility === 'public' ? 'public' : 'private',
      status: (STATUSES as readonly string[]).includes(x.status) ? x.status : 'test',
      arbiters: Array.isArray(x.arbiters) ? x.arbiters.map(String) : [],
      threshold: Math.floor(Number(x.threshold)) || 0,
      wasmHash: String(x.wasmHash ?? ''), label: String(x.label ?? ''), note: String(x.note ?? ''),
      addedAt: String(x.addedAt ?? ''), addedBy: String(x.addedBy ?? ''), updatedAt: String(x.updatedAt ?? ''), updatedBy: String(x.updatedBy ?? ''),
    };
  });
}

/** Adds a checked entry. The same contract id is never added twice: it is kept as it is and the caller is told. */
export async function addDeployed(v: DeployedContract, by: string): Promise<boolean> {
  const at = new Date().toISOString();
  return adminDb.runTransaction(async (tx) => {
    const r = col().doc(v.contractId);
    if ((await tx.get(r)).exists) return false;
    tx.set(r, { ...v, addedAt: at, addedAtMs: Timestamp.now().toMillis(), addedBy: by, updatedAt: at, updatedBy: by });
    return true;
  });
}

export async function setDeployedStatus(contractId: string, status: Status, note: string, by: string): Promise<boolean> {
  const at = new Date().toISOString();
  return adminDb.runTransaction(async (tx) => {
    const r = col().doc(contractId);
    if (!(await tx.get(r)).exists) return false;
    tx.update(r, { status, ...(note ? { note } : {}), updatedAt: at, updatedBy: by });
    return true;
  });
}

export async function setDeployedVisibility(contractId: string, visibility: Visibility, by: string): Promise<boolean> {
  const at = new Date().toISOString();
  return adminDb.runTransaction(async (tx) => {
    const r = col().doc(contractId);
    if (!(await tx.get(r)).exists) return false;
    tx.update(r, { visibility, updatedAt: at, updatedBy: by });
    return true;
  });
}

/** Records the wasm hash read from the chain. Returns false when the contract is not listed. */
export async function setDeployedHash(contractId: string, wasmHash: string, by: string): Promise<boolean> {
  const at = new Date().toISOString();
  return adminDb.runTransaction(async (tx) => {
    const r = col().doc(contractId);
    if (!(await tx.get(r)).exists) return false;
    tx.update(r, { wasmHash, updatedAt: at, updatedBy: by });
    return true;
  });
}

/** Records the arbiters and the quorum read from the chain. Returns false when the contract is not listed. */
export async function setDeployedArbiters(contractId: string, arbiters: string[], threshold: number, by: string): Promise<boolean> {
  const at = new Date().toISOString();
  return adminDb.runTransaction(async (tx) => {
    const r = col().doc(contractId);
    if (!(await tx.get(r)).exists) return false;
    tx.update(r, { arbiters, threshold, updatedAt: at, updatedBy: by });
    return true;
  });
}
