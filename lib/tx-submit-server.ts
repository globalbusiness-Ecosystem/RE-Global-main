import 'server-only';
import { Transaction, TransactionBuilder, rpc } from '@stellar/stellar-sdk';
import { NETWORKS } from '@/lib/escrow-config';
import { MAX_XDR_CHARS, type TxStatus } from '@/lib/tx-inspect';

export type Sent = { status: TxStatus; hash: string; error: string };

/** Sends a transaction that someone ELSE already signed (this code holds no key and signs nothing) and returns the network's first answer. The caller has inspected it. */
export async function sendSigned(xdrText: string, rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<Sent | null> {
  const text = xdrText.trim();
  if (!text || text.length > MAX_XDR_CHARS) return null;
  const tx = TransactionBuilder.fromXDR(text, NETWORKS['pi-testnet'].passphrase);
  if (!(tx instanceof Transaction)) return null;
  try {
    const r = await new rpc.Server(rpcUrl).sendTransaction(tx);
    // DUPLICATE: the network already has this very transaction, so it is waiting (or done), not refused.
    const status: TxStatus = r.status === 'ERROR' || r.status === 'TRY_AGAIN_LATER' ? r.status : 'PENDING';
    let error = '';
    if (r.status === 'ERROR') { try { error = String(r.errorResult?.result().switch().name ?? 'error'); } catch { error = 'error'; } }
    return { status, hash: r.hash, error };
  } catch { return null; }
}

/** What the network says about a sent transaction now (NOT_FOUND while it is still waiting or too old). */
export async function readStatus(hash: string, rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<{ read: 'ok' | 'unreachable'; status: TxStatus; ledger: number | null; error: string }> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await new rpc.Server(rpcUrl).getTransaction(hash);
      if (r.status === 'SUCCESS') return { read: 'ok', status: 'SUCCESS', ledger: r.ledger ?? null, error: '' };
      if (r.status === 'FAILED') {
        let error = 'failed';
        try { error = r.resultXdr.result().switch().name; const inner = r.resultXdr.result().results()?.[0]?.tr()?.invokeHostFunctionResult()?.switch().name; if (inner) error = inner; } catch { /* keep the generic word */ }
        return { read: 'ok', status: 'FAILED', ledger: r.ledger ?? null, error };
      }
      return { read: 'ok', status: 'NOT_FOUND', ledger: null, error: '' };
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return { read: 'unreachable', status: 'NOT_FOUND', ledger: null, error: '' };
}
