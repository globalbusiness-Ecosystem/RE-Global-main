import 'server-only';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { parseSigningMode, validateEscrowConfig, type EscrowConfig, type SigningMode } from '@/lib/escrow-config';

// The owner's escrow contract settings (Firestore settings/escrowConfig) and the contract id once it is deployed.
// Nothing here moves money or holds a key: it only remembers what the owner approved and where the contract lives.

const ref = () => adminDb.collection('settings').doc('escrowConfig');
const historyRef = () => adminDb.collection('escrow_config_history');

export interface EscrowState { config: EscrowConfig | null; revision: number; contractId: string | null; contractRevision: number; network: string | null; signingMode: SigningMode }

export async function getEscrowState(): Promise<EscrowState> {
  const snap = await ref().get();
  if (!snap.exists) return { config: null, revision: 0, contractId: null, contractRevision: 0, network: null, signingMode: 'single' };
  const x = snap.data() ?? {};
  const c = validateEscrowConfig(x.arbiters, x.threshold);
  return {
    config: c.ok ? c.value : null,
    revision: Math.floor(Number(x.revision)) || 0,
    contractId: typeof x.contractId === 'string' ? x.contractId : null,
    contractRevision: Math.floor(Number(x.contractRevision)) || 0,
    network: typeof x.network === 'string' ? x.network : null,
    signingMode: parseSigningMode(x.signingMode),
  };
}

export async function escrowHistory(): Promise<{ revision: number; kind: string; at: string; by: string; note: string }[]> {
  const snap = await historyRef().orderBy('seq', 'desc').limit(20).get();
  return snap.docs.map((d) => {
    const x = d.data();
    return { revision: Number(x.revision) || 0, kind: String(x.kind ?? ''), at: String(x.at ?? ''), by: String(x.by ?? ''), note: String(x.note ?? '') };
  });
}

/** Saves settings that already passed validateEscrowConfig as the next revision. */
export async function saveEscrowConfig(cfg: EscrowConfig, note: string, by: string): Promise<number> {
  const at = new Date().toISOString();
  return adminDb.runTransaction(async (tx) => {
    const s = await tx.get(ref());
    const seq = (s.exists ? Math.floor(Number(s.data()?.seq)) || 0 : 0) + 1;
    const revision = (s.exists ? Math.floor(Number(s.data()?.revision)) || 0 : 0) + 1;
    tx.set(ref(), { seq, revision, arbiters: cfg.arbiters, threshold: cfg.threshold, updatedAt: Timestamp.now() }, { merge: true });
    tx.set(historyRef().doc(String(seq).padStart(6, '0')), { seq, revision, kind: 'config', arbiters: cfg.arbiters, threshold: cfg.threshold, at, by, note });
    return revision;
  });
}

/** Records the contract id the owner got from the deploy, tied to the settings revision it was deployed from. */
export async function saveContractId(contractId: string, network: string, by: string): Promise<number> {
  const at = new Date().toISOString();
  return adminDb.runTransaction(async (tx) => {
    const s = await tx.get(ref());
    if (!s.exists) throw new Error('no settings saved');
    const seq = (Math.floor(Number(s.data()?.seq)) || 0) + 1;
    const revision = Math.floor(Number(s.data()?.revision)) || 0;
    tx.set(ref(), { seq, contractId, contractRevision: revision, network, contractAt: Timestamp.now() }, { merge: true });
    tx.set(historyRef().doc(String(seq).padStart(6, '0')), { seq, revision, kind: 'contract', contractId, network, at, by, note: contractId });
    return revision;
  });
}

/** Remembers how the owner wants the arbiters to sign: all keys on this machine, or each arbiter on his own device. It changes the commands shown, nothing on the chain. */
export async function saveSigningMode(mode: SigningMode, by: string): Promise<void> {
  const at = new Date().toISOString();
  await adminDb.runTransaction(async (tx) => {
    const s = await tx.get(ref());
    const seq = (s.exists ? Math.floor(Number(s.data()?.seq)) || 0 : 0) + 1;
    const revision = s.exists ? Math.floor(Number(s.data()?.revision)) || 0 : 0;
    tx.set(ref(), { seq, signingMode: mode }, { merge: true });
    tx.set(historyRef().doc(String(seq).padStart(6, '0')), { seq, revision, kind: 'mode', at, by, note: mode });
  });
}
