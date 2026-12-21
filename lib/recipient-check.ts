// Before a deal is built: every address that will be paid (the payees and the fee address) must be able to hold the deal's token,
// or the payout would be refused later and the money would sit in the contract (review finding 2). Pure: no network, no key.
import { Asset } from '@stellar/stellar-sdk';
import type { Arg } from '@/lib/tx-steps';

export type Recipient = { role: 'payee' | 'fee_to'; address: string };
export type Missing = { role: Recipient['role']; address: string };
export type WalletView = { read: 'ok' | 'no_account' | 'unreachable'; balances: { code: string; issuer: string }[] };

/** The token and the addresses that get paid, from the typed arguments of `create`
 *  (buyer, token, payees, remainder, milestones, deadline, fee_bps, fee_to). Null when the arguments are not those. */
export function createRecipients(args: Arg[]): { token: string; recipients: Recipient[] } | null {
  const token = args[1];
  const payees = args[2];
  const feeTo = args[7];
  if (!token || token.t !== 'address' || !payees || payees.t !== 'vec_payee' || !feeTo || feeTo.t !== 'address') return null;
  const out: Recipient[] = [];
  for (const p of payees.v) if (!out.some((r) => r.address === p.addr)) out.push({ role: 'payee', address: p.addr });
  if (!out.some((r) => r.address === feeTo.v)) out.push({ role: 'fee_to', address: feeTo.v });
  return { token: token.v, recipients: out };
}

/** Does this wallet hold the token (a trustline for the classic asset behind it, or the native coin)? */
export function holdsToken(balances: { code: string; issuer: string }[], tokenId: string, passphrase: string): boolean {
  for (const b of balances) {
    try {
      const asset = b.code === 'native' ? Asset.native() : new Asset(b.code, b.issuer);
      if (asset.contractId(passphrase) === tokenId) return true;
    } catch { /* a balance line that is not an asset */ }
  }
  return false;
}

/** The recipients that surely cannot receive the token (no account, or no trustline), and those the network did not answer for. */
export function classify(recipients: Recipient[], wallets: WalletView[], tokenId: string, passphrase: string): { missing: Missing[]; unknown: Missing[] } {
  const missing: Missing[] = [];
  const unknown: Missing[] = [];
  recipients.forEach((r, i) => {
    const w = wallets[i];
    if (!w || w.read === 'unreachable') unknown.push({ role: r.role, address: r.address });
    else if (w.read === 'no_account' || !holdsToken(w.balances, tokenId, passphrase)) missing.push({ role: r.role, address: r.address });
  });
  return { missing, unknown };
}
