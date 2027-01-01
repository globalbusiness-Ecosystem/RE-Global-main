import 'server-only';
import { rpc, scValToNative } from '@stellar/stellar-sdk';
import { dealLedgerKey } from '@/lib/deal-id';
import { NETWORKS } from '@/lib/escrow-config';
import { viewDeal, type DealView } from '@/lib/chain-deal-view';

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

/** The deal exactly as the chain stores it, with the buyer. Read only, same three tries. */
export async function readDealNative(contractId: string, dealId: string, rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<{ read: 'found'; native: unknown } | { read: 'not_found' | 'unreachable' }> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await new rpc.Server(rpcUrl).getLedgerEntries(dealLedgerKey(contractId, dealId));
      if (res.entries.length === 0) return { read: 'not_found' };
      return { read: 'found', native: scValToNative(res.entries[0].val.contractData().val()) };
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return { read: 'unreachable' };
}

export type DealDetail = { read: 'found'; deal: DealView } | { read: 'not_found' | 'unreachable' | 'unreadable' };

/** Reads one deal from the chain for the public page. Read only: it signs nothing and sends nothing. Same three tries as dealOnChain. */
export async function readDeal(contractId: string, dealId: string, rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<DealDetail> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await new rpc.Server(rpcUrl).getLedgerEntries(dealLedgerKey(contractId, dealId));
      if (res.entries.length === 0) return { read: 'not_found' };
      const deal = viewDeal(scValToNative(res.entries[0].val.contractData().val()));
      return deal ? { read: 'found', deal } : { read: 'unreadable' };
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return { read: 'unreachable' };
}
