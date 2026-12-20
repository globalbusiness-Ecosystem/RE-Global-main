import 'server-only';

export const HORIZON = 'https://api.testnet.minepi.com';
export type Balance = { code: string; issuer: string; amount: string };
export type Wallet = { read: 'ok' | 'no_account' | 'unreachable'; balances: Balance[] };

/** What a wallet holds on the chain: the native coin and every token it can hold. Read only (Horizon). The network is flaky, so it tries three times. */
export async function readBalances(address: string): Promise<Wallet> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(`${HORIZON}/accounts/${address}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (r.status === 404) return { read: 'no_account', balances: [] };
      if (!r.ok) throw new Error('status ' + r.status);
      const d = (await r.json()) as { balances?: { asset_type?: string; asset_code?: string; asset_issuer?: string; balance?: string }[] };
      return { read: 'ok', balances: (d.balances ?? []).filter((b) => b.asset_type !== 'liquidity_pool_shares').map((b) => ({ code: b.asset_type === 'native' ? 'native' : String(b.asset_code ?? ''), issuer: String(b.asset_issuer ?? ''), amount: String(b.balance ?? '0') })) };
    } catch { if (attempt < 3) await new Promise((x) => setTimeout(x, 600 * attempt)); }
  }
  return { read: 'unreachable', balances: [] };
}
