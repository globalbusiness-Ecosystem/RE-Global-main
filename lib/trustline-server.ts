import 'server-only';
import { HORIZON } from '@/lib/trustline';

export type Account = { exists: boolean; sequence: string; trusts: boolean };

/** The account's next-sequence base and whether it already holds the token. `null` when the network cannot be read. */
export async function readAccount(account: string, code: string, issuer: string): Promise<Account | null> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(`${HORIZON}/accounts/${account}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (r.status === 404) return { exists: false, sequence: '', trusts: false };
      if (!r.ok) throw new Error('status ' + r.status);
      const d = (await r.json()) as { sequence?: string; balances?: { asset_code?: string; asset_issuer?: string }[] };
      return { exists: true, sequence: String(d.sequence ?? ''), trusts: (d.balances ?? []).some((b) => b.asset_code === code && b.asset_issuer === issuer) };
    } catch { if (attempt < 3) await new Promise((x) => setTimeout(x, 600 * attempt)); }
  }
  return null;
}

export type Sent = { ok: boolean; hash: string; error: string };
/** Sends a transaction that someone ELSE already signed (this code holds no key and signs nothing). The caller has inspected it. */
export async function sendToHorizon(xdrText: string): Promise<Sent | null> {
  try {
    const r = await fetch(`${HORIZON}/transactions`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ tx: xdrText.trim() }), cache: 'no-store', signal: AbortSignal.timeout(30000) });
    const d = (await r.json().catch(() => ({}))) as { hash?: string; extras?: { result_codes?: { transaction?: string; operations?: string[] } } };
    if (r.ok) return { ok: true, hash: String(d.hash ?? ''), error: '' };
    const c = d.extras?.result_codes;
    return { ok: false, hash: '', error: [c?.transaction, ...(c?.operations ?? [])].filter(Boolean).join(' / ').slice(0, 120) || 'rejected' };
  } catch { return null; }
}
