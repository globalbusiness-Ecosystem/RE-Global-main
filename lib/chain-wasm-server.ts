import 'server-only';
import { Contract, rpc } from '@stellar/stellar-sdk';
import { wasmHashOfInstance } from '@/lib/wasm-hash';
import { NETWORKS } from '@/lib/escrow-config';

export type WasmRead = { ok: true; hash: string } | { ok: false; reason: 'not_found' | 'not_wasm' | 'unreachable' };

/** Reads which wasm a deployed contract runs, straight from the chain. Read only: it signs nothing and sends nothing. The RPC is flaky, so it tries three times. */
export async function readWasmHash(contractId: string, rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<WasmRead> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await new rpc.Server(rpcUrl).getLedgerEntries(new Contract(contractId).getFootprint());
      const entry = res.entries[0];
      if (!entry) return { ok: false, reason: 'not_found' };
      const hash = wasmHashOfInstance(entry.val);
      return hash ? { ok: true, hash } : { ok: false, reason: 'not_wasm' };
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return { ok: false, reason: 'unreachable' };
}
