import 'server-only';
import { rpc, scValToNative } from '@stellar/stellar-sdk';
import { dealLedgerKey } from '@/lib/deal-id';
import { NETWORKS } from '@/lib/escrow-config';
import { readSettings } from '@/lib/settings-server';
import { readTtl } from '@/lib/ttl-server';
import { readTokenInfo } from '@/lib/token-server';
import type { Row } from '@/lib/deployed-contracts-server';
import { dealRecord, totalsOf, MAX_DEALS, RECORD_VERSION, type ContractRecord, type DealRecord, type TokenRecord } from '@/lib/contract-record';

/** Reads deals 1..MAX_DEALS of a deal contract in one call (they are numbered in order). Read only; the RPC is flaky, so it tries three times. */
async function readDeals(contractId: string, rpcUrl: string): Promise<{ read: 'ok' | 'unreachable'; deals: DealRecord[] }> {
  const keys = Array.from({ length: MAX_DEALS }, (_, i) => dealLedgerKey(contractId, String(i + 1)));
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await new rpc.Server(rpcUrl).getLedgerEntries(...keys);
      const deals: DealRecord[] = [];
      for (const e of res.entries) {
        if (e.val.switch().name !== 'contractData') continue;
        const d = e.val.contractData();
        const k = scValToNative(d.key()) as unknown;
        const id = Array.isArray(k) && k.length === 2 ? String(k[1]) : '';
        const rec = id ? dealRecord(id, scValToNative(d.val())) : null;
        if (rec) deals.push(rec);
      }
      return { read: 'ok', deals: deals.sort((a, b) => Number(a.id) - Number(b.id)) };
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return { read: 'unreachable', deals: [] };
}

/** Builds the record of one listed contract from the registry and the network. Read only: it signs nothing and sends nothing. */
export async function buildRecord(row: Row, rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<ContractRecord> {
  const isDeal = row.kind === 'deal';
  const [settings, ttl, dealsRead] = await Promise.all([readSettings(row.contractId, rpcUrl), readTtl(row.contractId, rpcUrl), isDeal ? readDeals(row.contractId, rpcUrl) : Promise.resolve(null)]);
  const deals = dealsRead?.deals ?? [];
  const tokens: TokenRecord[] = [];
  for (const token of [...new Set(deals.map((d) => d.token).filter(Boolean))].slice(0, 5)) {
    const t = await readTokenInfo(row.contractId, token, rpcUrl);
    tokens.push({ token, read: t.read, listed: t.listed, perDeal: t.info ? t.info.perDeal.toString() : null, total: t.info ? t.info.total.toString() : null, paused: t.info ? t.info.paused : null });
  }
  const s = settings.settings;
  return {
    version: RECORD_VERSION, savedAt: new Date().toISOString(), network: row.network,
    contract: { contractId: row.contractId, kind: row.kind, status: row.status, visibility: row.visibility, label: row.label, note: row.note, wasmHash: row.wasmHash, arbiters: row.arbiters, threshold: row.threshold },
    chain: {
      read: settings.read, arbiters: s?.arbiters ?? null, threshold: s?.threshold ?? null, waitingChange: !!s?.queued, wasmHash: ttl.wasmHash,
      instanceLiveUntil: ttl.instance?.liveUntil ?? null, codeLiveUntil: ttl.code?.liveUntil ?? null, latestLedger: ttl.instance?.latest ?? null,
    },
    tokens, deals, dealsRead: dealsRead ? dealsRead.read : 'not_applicable', dealsTruncated: deals.length >= MAX_DEALS, totals: totalsOf(deals),
  };
}
