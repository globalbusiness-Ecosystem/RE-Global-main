import 'server-only';
import { rpc } from '@stellar/stellar-sdk';
import { dealLedgerKey } from '@/lib/deal-id';
import { NETWORKS } from '@/lib/escrow-config';

export type DealRead = 'found' | 'not_found' | 'unreachable';

/** Asks the chain whether the deal contract holds a deal with this number. Read only: it signs nothing and sends nothing. The RPC is flaky, so it tries three times. */
export async function dealOnChain(contractId: string, dealId: string, rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<DealRead> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await new rpc.Server(rpcUrl).getLedgerEntries(dealLedgerKey(contractId, dealId));
      return res.entries.length > 0 ? 'found' : 'not_found';
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return 'unreachable';
}
