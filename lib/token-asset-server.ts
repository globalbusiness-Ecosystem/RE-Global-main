import 'server-only';
import { Account, Contract, StrKey, TransactionBuilder, rpc, scValToNative } from '@stellar/stellar-sdk';
import { NETWORKS } from '@/lib/escrow-config';
import { assetOfName, type AssetRef } from '@/lib/deal-wallets';

export type AssetRead = { read: 'ok' | 'unreachable'; asset: AssetRef | 'native' | null };

/** The classic asset behind a Stellar Asset Contract token: it asks the token for its name, a simulation only (nothing is signed or sent, no key is used).
 *  The RPC is flaky, so it tries three times. */
export async function readAssetOf(token: string, rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<AssetRead> {
  const net = NETWORKS['pi-testnet'];
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const source = new Account(StrKey.encodeEd25519PublicKey(Buffer.alloc(32)), '0'); // a placeholder source: the simulation needs one, it never signs
      const tx = new TransactionBuilder(source, { fee: '100', networkPassphrase: net.passphrase }).addOperation(new Contract(token).call('name')).setTimeout(30).build();
      const sim = await new rpc.Server(rpcUrl).simulateTransaction(tx);
      if (rpc.Api.isSimulationSuccess(sim) && sim.result) return { read: 'ok', asset: assetOfName(scValToNative(sim.result.retval)) };
      return { read: 'ok', asset: null };
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return { read: 'unreachable', asset: null };
}
