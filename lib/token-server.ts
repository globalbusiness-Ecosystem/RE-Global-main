import 'server-only';
import { rpc } from '@stellar/stellar-sdk';
import { NETWORKS } from '@/lib/escrow-config';
import { entryName, queuedTokenLedgerKey, queuedTokenOfEntry, tokenInfoOfEntry, tokenLedgerKey, type QueuedToken, type TokenInfo } from '@/lib/token-state';

export type TokenRead = { read: 'ok' | 'unreachable'; listed: boolean; info: TokenInfo | null; queued: QueuedToken | null };

/** The caps and the pause switch of a token the contract lists, and a change of its caps that is waiting out the timelock. Read from the network, read only. The RPC is flaky, so it tries three times. */
export async function readTokenInfo(contractId: string, token: string, rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<TokenRead> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await new rpc.Server(rpcUrl).getLedgerEntries(tokenLedgerKey(contractId, token), queuedTokenLedgerKey(contractId, token));
      let listed = false; let info: TokenInfo | null = null; let queued: QueuedToken | null = null;
      for (const e of res.entries) {
        const name = entryName(e.key);
        if (name === 'Token') { listed = true; info = tokenInfoOfEntry(e.val); }
        else if (name === 'QToken') queued = queuedTokenOfEntry(e.val);
      }
      return { read: 'ok', listed, info, queued };
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return { read: 'unreachable', listed: false, info: null, queued: null };
}
