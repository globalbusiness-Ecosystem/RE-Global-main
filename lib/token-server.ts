import 'server-only';
import { rpc } from '@stellar/stellar-sdk';
import { NETWORKS } from '@/lib/escrow-config';
import { tokenInfoOfEntry, tokenLedgerKey, type TokenInfo } from '@/lib/token-state';

export type TokenRead = { read: 'ok' | 'unreachable'; listed: boolean; info: TokenInfo | null };

/** The caps and the pause switch of a token the contract lists, read from the network. Read only. The RPC is flaky, so it tries three times. */
export async function readTokenInfo(contractId: string, token: string, rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<TokenRead> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await new rpc.Server(rpcUrl).getLedgerEntries(tokenLedgerKey(contractId, token));
      const e = res.entries[0];
      return { read: 'ok', listed: !!e, info: e ? tokenInfoOfEntry(e.val) : null };
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return { read: 'unreachable', listed: false, info: null };
}
