import 'server-only';
import { Contract, rpc } from '@stellar/stellar-sdk';
import { NETWORKS } from '@/lib/escrow-config';
import { pausedOfInstance } from '@/lib/paused-state';

export type PausedRead = { read: 'ok' | 'not_found' | 'unreachable'; paused: boolean | null };

/** Whether the contract is paused now, read from the network. Read only: it signs nothing and sends nothing. The RPC is flaky, so it tries three times. */
export async function readPaused(contractId: string, rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<PausedRead> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await new rpc.Server(rpcUrl).getLedgerEntries(new Contract(contractId).getFootprint());
      const inst = res.entries[0];
      if (!inst) return { read: 'not_found', paused: null };
      return { read: 'ok', paused: pausedOfInstance(inst.val) };
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return { read: 'unreachable', paused: null };
}
