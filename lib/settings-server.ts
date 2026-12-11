import 'server-only';
import { Contract, rpc } from '@stellar/stellar-sdk';
import { NETWORKS } from '@/lib/escrow-config';
import { settingsOfInstance, type Settings } from '@/lib/instance-state';

export type SettingsRead = { read: 'ok' | 'not_found' | 'unreadable' | 'unreachable'; settings: Settings | null };

/** The arbiters, the quorum and any waiting change of a contract, read from the network. Read only. The RPC is flaky, so it tries three times. */
export async function readSettings(contractId: string, rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<SettingsRead> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await new rpc.Server(rpcUrl).getLedgerEntries(new Contract(contractId).getFootprint());
      const inst = res.entries[0];
      if (!inst) return { read: 'not_found', settings: null };
      const settings = settingsOfInstance(inst.val);
      return settings ? { read: 'ok', settings } : { read: 'unreadable', settings: null };
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return { read: 'unreachable', settings: null };
}
