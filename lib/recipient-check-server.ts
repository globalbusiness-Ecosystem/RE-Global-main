import 'server-only';
import { NETWORKS } from '@/lib/escrow-config';
import { readBalances, type Wallet } from '@/lib/balances-server';
import { buildStep } from '@/lib/tx-steps';
import { classify, createRecipients, type Missing } from '@/lib/recipient-check';

/** Read only (Horizon). For a `create` step: which payees or fee address cannot hold the token. Empty when the input is not a valid create (the builder reports that). */
export async function missingRecipients(input: Record<string, string>, read: (a: string) => Promise<Wallet> = readBalances): Promise<Missing[]> {
  const b = buildStep('create', input, Math.floor(Date.now() / 1000));
  if (!b.ok) return [];
  const c = createRecipients(b.args);
  if (!c) return [];
  const wallets = await Promise.all(c.recipients.map((r) => read(r.address).catch((): Wallet => ({ read: 'unreachable', balances: [] }))));
  return classify(c.recipients, wallets, c.token, NETWORKS['pi-testnet'].passphrase).missing;
}
