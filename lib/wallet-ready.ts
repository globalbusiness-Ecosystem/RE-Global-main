// Can a wallet receive a token? A deal pays its payees and the fee address with one transfer each, and a classic wallet can only receive an asset
// it holds a trustline for. One wallet without it makes every split to it fail (release, resolve, and the 60 day expiry), so it is checked BEFORE a deal
// is made. Pure: it judges what Horizon said and builds the command the wallet's owner runs; it never touches the network or a key.

export const ADDRESS = /^G[A-Z2-7]{55}$/;
export const ASSET_CODE = /^[A-Za-z0-9]{1,12}$/;
export const MAX_ADDRESSES = 10;

export type Verdict = 'ok' | 'issuer' | 'no_account' | 'no_trustline' | 'not_authorized' | 'unreadable';
export type Balance = { asset_type?: string; asset_code?: string; asset_issuer?: string; balance?: string; is_authorized?: boolean };
/** What Horizon said: the account, null when it does not exist (404), 'error' when it could not be read. */
export type Fetched = { balances?: Balance[] } | null | 'error';
export type Row = { address: string; verdict: Verdict; balance: string; pi: string };

/** The issuer can always receive its own asset (it is burnt), so it never blocks. Everything else but 'ok' does. */
export const blocks = (v: Verdict): boolean => v !== 'ok' && v !== 'issuer';

export function judge(address: string, code: string, issuer: string, acct: Fetched): Row {
  const row = (verdict: Verdict, balance = '', pi = ''): Row => ({ address, verdict, balance, pi });
  if (acct === 'error') return row('unreadable');
  if (acct === null) return row(address === issuer ? 'issuer' : 'no_account');
  const list = Array.isArray(acct.balances) ? acct.balances : [];
  const pi = list.find((b) => b.asset_type === 'native')?.balance ?? '';
  if (address === issuer) return row('issuer', '', pi);
  const line = list.find((b) => b.asset_code === code && b.asset_issuer === issuer);
  if (!line) return row('no_trustline', '', pi);
  if (line.is_authorized === false) return row('not_authorized', line.balance ?? '', pi);
  return row('ok', line.balance ?? '0', pi);
}

export type Summary = { total: number; blocking: number; unread: number; ok: boolean };
/** ok only when every wallet could be read and none blocks. A wallet that could not be read is never counted as fine. */
export function summarize(rows: Row[]): Summary {
  const unread = rows.filter((r) => r.verdict === 'unreadable').length;
  const blocking = rows.filter((r) => r.verdict !== 'unreadable' && blocks(r.verdict)).length;
  return { total: rows.length, blocking, unread, ok: rows.length > 0 && blocking === 0 && unread === 0 };
}

/** The addresses typed in a box (one per line, spaces or commas also split), without repeats; bad ones are returned apart so the screen can say so. */
export function parseAddresses(text: string): { good: string[]; bad: string[] } {
  const seen = new Set<string>(); const good: string[] = []; const bad: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const a = raw.trim();
    if (!a || seen.has(a)) continue;
    seen.add(a);
    (ADDRESS.test(a) ? good : bad).push(a);
  }
  return { good: good.slice(0, MAX_ADDRESSES), bad: [...bad, ...good.slice(MAX_ADDRESSES)].slice(0, 20) };
}

/** The command the OWNER of the wallet runs with their own key to open the trustline. Nothing here holds or asks for a key. */
export function fixCommand(code: string, issuer: string): string {
  return `stellar tx new change-trust --source-account <wallet-identity> --line ${code}:${issuer} --fee 1000000 --rpc-url https://rpc.testnet.minepi.com --network-passphrase "Pi Testnet"`;
}

/** A wallet that will sign (approve, refund) needs Pi for the fee: under 1 Pi is worth a warning. */
export const lowPi = (pi: string): boolean => pi !== '' && Number(pi) < 1;
