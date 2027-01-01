import 'server-only';
import { adminDb } from '@/lib/firebase-admin';
import { dealRefDocId } from '@/lib/deal-id';

export type BindResult = 'bound' | 'same' | 'locked' | 'taken' | 'not_found';

export type BindingRow = { id: string; propertyTitle: string; type: string; status: string; amount: number; currency: string; contractId: string; dealId: string };

/** The platform contracts with the tie each one carries (if any). Only what the admin screen needs. */
export async function listBindings(): Promise<BindingRow[]> {
  const contracts = adminDb.collection('contracts');
  // The newest contracts (to tie), plus every tied one however old: a missing tie would be reported as a deal nobody owns.
  const [newest, tied] = await Promise.all([
    contracts.orderBy('createdAt', 'desc').limit(200).get(),
    contracts.where('onchain.dealId', '>', '').limit(1000).get(),
  ]);
  const all = new Map([...newest.docs, ...tied.docs].map((d) => [d.id, d]));
  return [...all.values()].map((d) => {
    const x = d.data();
    const o = (x.onchain && typeof x.onchain === 'object' ? x.onchain : {}) as Record<string, unknown>;
    return {
      id: d.id, propertyTitle: String(x.propertyTitle ?? ''), type: String(x.type ?? ''), status: String(x.status ?? ''),
      amount: Number(x.amount) || 0, currency: String(x.currency ?? ''), contractId: String(o.contractId ?? ''), dealId: String(o.dealId ?? ''),
    };
  });
}

/**
 * Ties one platform contract to one deal on the chain, once and for good.
 * - A platform contract that already has a deal number keeps it: the same tie is accepted as it is, any other is refused ('locked').
 * - A deal reference belongs to one platform contract only ('taken' when another one has it).
 * Both records are written in one transaction, so no half tie is ever left behind.
 */
export async function bindDeal(platformId: string, contractId: string, dealId: string, by: string): Promise<BindResult> {
  const at = new Date().toISOString();
  return adminDb.runTransaction(async (tx) => {
    const cRef = adminDb.collection('contracts').doc(platformId);
    const rRef = adminDb.collection('deal_refs').doc(dealRefDocId(contractId, dealId));
    const [c, r] = await Promise.all([tx.get(cRef), tx.get(rRef)]);
    if (!c.exists) return 'not_found';
    const cur = (c.data()?.onchain ?? {}) as Record<string, unknown>;
    if (cur.dealId) {
      if (cur.contractId === contractId && String(cur.dealId) === dealId) return 'same';
      return 'locked';
    }
    if (r.exists && r.data()?.platformContractId !== platformId) return 'taken';
    tx.update(cRef, { onchain: { contractId, dealId } });
    tx.set(rRef, { platformContractId: platformId, contractId, dealId, boundAt: at, boundBy: by });
    return 'bound';
  });
}
