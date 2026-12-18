import 'server-only';
import { judge, type Fetched, type Row } from '@/lib/wallet-ready';

const HORIZON = 'https://api.testnet.minepi.com';

/** Reads each account from Horizon (read only, no key). A 404 means the account does not exist; any other failure is "could not read". */
export async function readWallets(addresses: string[], code: string, issuer: string): Promise<Row[]> {
  return Promise.all(addresses.map(async (a) => {
    let got: Fetched = 'error';
    try {
      const res = await fetch(`${HORIZON}/accounts/${a}`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (res.status === 404) got = null;
      else if (res.ok) got = (await res.json()) as Fetched;
    } catch { got = 'error'; }
    return judge(a, code, issuer, got);
  }));
}
