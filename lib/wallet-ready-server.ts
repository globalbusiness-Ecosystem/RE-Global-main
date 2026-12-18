import 'server-only';
import { judge, type Fetched, type Row } from '@/lib/wallet-ready';

const HORIZON = 'https://api.testnet.minepi.com';

async function readOne(a: string): Promise<Fetched> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${HORIZON}/accounts/${a}`, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (res.status === 404) return null;
      if (res.ok) return (await res.json()) as Fetched;
    } catch { /* try again */ }
    if (attempt < 3) await new Promise((r) => setTimeout(r, 700 * attempt));
  }
  return 'error';
}

/** Reads each account from Horizon (read only, no key). A 404 means the account does not exist; a failure is tried three times, then "could not read". */
export async function readWallets(addresses: string[], code: string, issuer: string): Promise<Row[]> {
  return Promise.all(addresses.map(async (a) => judge(a, code, issuer, await readOne(a))));
}
