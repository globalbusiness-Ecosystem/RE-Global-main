import 'server-only';
import { Contract, rpc, xdr } from '@stellar/stellar-sdk';
import { NETWORKS } from '@/lib/escrow-config';
import { wasmHashOfInstance } from '@/lib/wasm-hash';
import type { Ttl } from '@/lib/ttl';

export type TtlRead = { read: 'ok' | 'not_found' | 'unreachable'; instance: Ttl | null; code: Ttl | null; wasmHash: string | null };

/**
 * How long the contract's own entries will live: its instance (settings) and its code. Read only: it signs nothing and sends nothing.
 * 'not_found' means the instance is not in the live state: it was archived (its time ran out) or never existed. The RPC is flaky, so it tries three times.
 */
export async function readTtl(contractId: string, rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<TtlRead> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const server = new rpc.Server(rpcUrl);
      const res = await server.getLedgerEntries(new Contract(contractId).getFootprint());
      const inst = res.entries[0];
      if (!inst || typeof inst.liveUntilLedgerSeq !== 'number') return { read: 'not_found', instance: null, code: null, wasmHash: null };
      const instance: Ttl = { liveUntil: inst.liveUntilLedgerSeq, latest: res.latestLedger };
      const wasmHash = wasmHashOfInstance(inst.val);
      let code: Ttl | null = null;
      if (wasmHash) {
        const cr = await server.getLedgerEntries(xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(wasmHash, 'hex') })));
        const c = cr.entries[0];
        if (c && typeof c.liveUntilLedgerSeq === 'number') code = { liveUntil: c.liveUntilLedgerSeq, latest: cr.latestLedger };
      }
      return { read: 'ok', instance, code, wasmHash };
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return { read: 'unreachable', instance: null, code: null, wasmHash: null };
}
