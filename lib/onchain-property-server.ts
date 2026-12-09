import 'server-only';
import { adminDb } from '@/lib/firebase-admin';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { getLabState } from '@/lib/security-lab-server';
import { catalog } from '@/lib/security-lab';
import { contractChecks, pageState } from '@/lib/contract-lab';
import { guardFor, PROPERTY_ID_RE } from '@/lib/property-guard';
import type { OnchainPublic } from '@/lib/onchain-link';

/** The public view of the contract that guards one property, or null when there is none to show (see lib/property-guard.ts). */
export async function guardForProperty(propertyId: string): Promise<OnchainPublic | null> {
  if (!PROPERTY_ID_RE.test(propertyId)) return null;
  const [link, prop] = await Promise.all([
    adminDb.collection('property_chain').doc(propertyId).get(),
    adminDb.collection('properties').doc(propertyId).get(),
  ]);
  const contractId = link.data()?.contractId;
  if (typeof contractId !== 'string' || !prop.exists) return null;
  const entry = (await listDeployed()).find((x) => x.contractId === contractId) ?? null;
  if (!entry) return null;
  const lab = await getLabState();
  const state = pageState(contractChecks(entry, lab.report, lab.audit, catalog()));
  return guardFor({ propertyType: String(prop.data()?.type ?? ''), entry, lab: state });
}
