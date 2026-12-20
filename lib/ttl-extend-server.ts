import 'server-only';
import { rpc } from '@stellar/stellar-sdk';
import { NETWORKS } from '@/lib/escrow-config';
import { readBalances } from '@/lib/balances-server';
import { unpricedExtend, VALID_SECONDS } from '@/lib/ttl-extend';

export type Built = { ok: true; xdr: string; hash: string; resourceFee: string; expiresAt: string } | { ok: false; reason: 'no_account' | 'unreachable' | 'refused' };

/** Asks the network what the request would cost and returns it ready for the wallet to sign. It signs nothing and sends nothing. */
export async function buildExtend(payer: string, contractId: string, wasmHash: string | null, days: number, nowSec: number): Promise<Built> {
  const w = await readBalances(payer);
  if (w.read === 'no_account') return { ok: false, reason: 'no_account' };
  if (w.read !== 'ok') return { ok: false, reason: 'unreachable' };
  const server = new rpc.Server(NETWORKS['pi-testnet'].rpc);
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const acct = await server.getAccount(payer);
      const tx = unpricedExtend(payer, acct.sequenceNumber(), contractId, wasmHash, days, nowSec);
      const sim = await server.simulateTransaction(tx);
      if (rpc.Api.isSimulationError(sim)) return { ok: false, reason: 'refused' };
      const built = rpc.assembleTransaction(tx, sim).build();
      return { ok: true, xdr: built.toXDR(), hash: built.hash().toString('hex'), resourceFee: String(sim.minResourceFee), expiresAt: new Date((nowSec + VALID_SECONDS) * 1000).toISOString() };
    } catch { if (attempt < 3) await new Promise((x) => setTimeout(x, 800 * attempt)); }
  }
  return { ok: false, reason: 'unreachable' };
}
