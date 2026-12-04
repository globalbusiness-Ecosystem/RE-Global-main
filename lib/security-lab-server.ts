import 'server-only';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { auditCovers, catalog, parseReport, verdict, type AuditRecord, type LabReport } from '@/lib/security-lab';

// What the lab last proved (Firestore settings/securityLab) and the external audit the owner recorded. The server never runs a
// scenario: the report comes from the CI (signed), and a report is only kept if it has exactly the expected shape.

const ref = () => adminDb.collection('settings').doc('securityLab');
const historyRef = () => adminDb.collection('security_lab_history');

export interface LabState { report: LabReport | null; receivedAt: string | null; audit: AuditRecord | null }

export async function getLabState(): Promise<LabState> {
  const snap = await ref().get();
  if (!snap.exists) return { report: null, receivedAt: null, audit: null };
  const x = snap.data() ?? {};
  let report: LabReport | null = null;
  try { report = typeof x.report === 'string' ? parseReport(JSON.parse(x.report)) : null; } catch { report = null; }
  const a = x.audit;
  const audit: AuditRecord | null = a && typeof a === 'object' && a.wasm
    ? { auditor: String(a.auditor ?? ''), reference: String(a.reference ?? ''), auditedAt: String(a.auditedAt ?? ''), wasm: { escrow: String(a.wasm.escrow ?? ''), shares: String(a.wasm.shares ?? ''), deal: String(a.wasm.deal ?? '') }, by: String(a.by ?? ''), note: String(a.note ?? '') }
    : null;
  return { report, receivedAt: typeof x.receivedAt === 'string' ? x.receivedAt : null, audit };
}

export async function labHistory(): Promise<{ at: string; kind: string; detail: string }[]> {
  const snap = await historyRef().orderBy('seq', 'desc').limit(20).get();
  return snap.docs.map((d) => { const x = d.data(); return { at: String(x.at ?? ''), kind: String(x.kind ?? ''), detail: String(x.detail ?? '') }; });
}

async function write(patch: Record<string, unknown>, kind: string, detail: string): Promise<void> {
  const at = new Date().toISOString();
  await adminDb.runTransaction(async (tx) => {
    const s = await tx.get(ref());
    const seq = (s.exists ? Math.floor(Number(s.data()?.seq)) || 0 : 0) + 1;
    tx.set(ref(), { ...patch, seq, updatedAt: Timestamp.now() }, { merge: true });
    tx.set(historyRef().doc(String(seq).padStart(6, '0')), { seq, kind, detail, at });
  });
}

/** Keeps a report the CI sent (already verified and parsed). */
export async function saveReport(r: LabReport): Promise<void> {
  await write({ report: JSON.stringify(r), receivedAt: new Date().toISOString() }, 'report', `${r.passed} passed, ${r.failed} failed, ${r.commit.slice(0, 8)}`);
}

export async function saveAudit(a: AuditRecord): Promise<void> {
  await write({ audit: a }, 'audit', `${a.auditor} · ${a.reference}`);
}

/** The two yes/no answers the readiness list needs. A read error counts as "no": the list must never say yes by accident. */
export async function labFlags(): Promise<{ labOk: boolean; auditOk: boolean }> {
  try {
    const s = await getLabState();
    return { labOk: verdict(catalog(), s.report).state === 'passing', auditOk: auditCovers(s.audit, s.report) };
  } catch {
    return { labOk: false, auditOk: false };
  }
}
