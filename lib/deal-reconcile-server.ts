import 'server-only';
import { rpc, scValToNative } from '@stellar/stellar-sdk';
import { adminDb } from '@/lib/firebase-admin';
import { dealLedgerKey } from '@/lib/deal-id';
import { NETWORKS } from '@/lib/escrow-config';
import { listBindings } from '@/lib/deal-binding-server';
import { snapshotOfEntry, type Ref, type Snapshot, type Tie } from '@/lib/deal-snapshot';
import { partiesOfNative, type Parties } from '@/lib/deal-wallets';

export type TieRow = Tie & { propertyTitle: string; status: string };
export type RefRow = Ref & { id: string };
export type ChainRead = { read: 'found' | 'not_found' | 'unreachable'; snapshot: Snapshot | null; parties?: Parties | null };

/** Every platform contract that carries a deal number, and the whole register of deal references. Our own database only: no network. */
export async function loadTies(): Promise<{ ties: TieRow[]; refs: RefRow[] }> {
  const [rows, snap] = await Promise.all([listBindings(), adminDb.collection('deal_refs').limit(1000).get()]);
  const ties = rows.filter((r) => r.dealId && r.contractId).map((r) => ({ platformId: r.id, contractId: r.contractId, dealId: r.dealId, propertyTitle: r.propertyTitle, status: r.status }));
  const refs = snap.docs.map((d) => { const x = d.data(); return { id: d.id, platformContractId: String(x.platformContractId ?? ''), contractId: String(x.contractId ?? ''), dealId: String(x.dealId ?? '') }; });
  return { ties, refs };
}

/** The token and paid wallets of a deal entry, or null when the entry is not a deal. */
function partiesOf(data: Parameters<typeof snapshotOfEntry>[0]): Parties | null {
  try { return data.switch().name === 'contractData' ? partiesOfNative(scValToNative(data.contractData().val())) : null; } catch { return null; }
}

/** Reads one deal from the chain. Read only: it signs nothing and sends nothing. The RPC is flaky, so it tries three times. */
export async function readDeal(contractId: string, dealId: string, rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<ChainRead> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await new rpc.Server(rpcUrl).getLedgerEntries(dealLedgerKey(contractId, dealId));
      const entry = res.entries[0];
      return entry ? { read: 'found', snapshot: snapshotOfEntry(entry.val), parties: partiesOf(entry.val) } : { read: 'not_found', snapshot: null };
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return { read: 'unreachable', snapshot: null };
}
