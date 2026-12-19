import 'server-only';
import { Account, TransactionBuilder, rpc } from '@stellar/stellar-sdk';
import { NETWORKS } from '@/lib/escrow-config';
import { buildTransaction, INCLUSION_FEE } from '@/lib/tx-build-server';
import { contractErrorName, type StepId } from '@/lib/tx-steps';
import { mergeChecked, openRequest } from '@/lib/arbiter-request';
import { makeRequest, rebuildTx } from '../scripts/arbiter-dist.mjs';

export type Prepared =
  | { ok: false; error: 'invalid_input'; errors: { key: string; code: string }[] }
  | { ok: false; error: 'source_not_found' | 'unreachable' | 'no_auth_needed' | 'refused'; message?: string; contractError?: string | null }
  | { ok: true; request: Record<string, unknown>; needed: string[]; validUntilLedger: number };
export type Assembled =
  | { ok: false; error: 'bad_request' | 'bad_signatures' | 'expired' | 'unreachable'; message?: string }
  | { ok: true; status: 'waiting'; signed: string[]; missing: string[] }
  | { ok: true; status: 'refused'; signed: string[]; message: string; contractError: string | null }
  | { ok: true; status: 'ready'; signed: string[]; xdr: string; fee: string; expiresAt: string };

/** Builds the call the same way as the "prepare a step" form, and turns it into a request file for the signers. Read only: no key, nothing is sent. */
export async function prepareRequest(contractId: string, step: StepId, source: string, input: Record<string, string>, ledgers: number): Promise<Prepared> {
  const b = await buildTransaction(contractId, step, source, input);
  if (!b.ok) return b.error === 'invalid_input' ? b : { ok: false, error: b.error };
  if (b.simulation === 'failed') return { ok: false, error: 'refused', message: b.message, contractError: b.contractError };
  if (!b.needsAuth.length) return { ok: false, error: 'no_auth_needed' };
  const tx = TransactionBuilder.fromXDR(b.xdr, NETWORKS['pi-testnet'].passphrase);
  const validUntilLedger = b.latestLedger + ledgers;
  const request = makeRequest({ tx, source, validUntilLedger }) as Record<string, unknown>;
  return { ok: true, request, needed: b.needsAuth, validUntilLedger };
}

/** Merges the signatures into the request, and when everyone has signed returns a FRESH unsigned transaction (new sequence and window, re-simulated with the signed
 *  entries) for the paying wallet to sign and send. Read only: no key is used and nothing is sent. */
export async function assembleRequest(contractId: string, requestObj: unknown, sigs: unknown[], rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<Assembled> {
  const opened = openRequest(requestObj, contractId);
  if (!opened.ok) return { ok: false, error: 'bad_request', message: opened.message };
  const m = mergeChecked(opened.req, sigs);
  if (!m.ok) return { ok: false, error: 'bad_signatures', message: m.message };
  if (m.missing.length) return { ok: true, status: 'waiting', signed: m.signed, missing: m.missing };
  const server = new rpc.Server(rpcUrl);
  let last: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const latest = await server.getLatestLedger();
      if (latest.sequence >= opened.req.validUntilLedger) return { ok: false, error: 'expired', message: 'The signatures have expired: prepare a new request.' };
      const acct: Account = await server.getAccount(opened.req.source);
      const rebuilt = rebuildTx(opened.req, m.auth, acct, INCLUSION_FEE);
      const sim = await server.simulateTransaction(rebuilt);
      if (!rpc.Api.isSimulationSuccess(sim)) {
        const message = rpc.Api.isSimulationError(sim) ? String(sim.error).slice(0, 1500) : 'Simulation did not succeed';
        return { ok: true, status: 'refused', signed: m.signed, message, contractError: contractErrorName(message) };
      }
      const final = rpc.assembleTransaction(rebuilt, sim).build();
      return { ok: true, status: 'ready', signed: m.signed, xdr: final.toXDR(), fee: final.fee, expiresAt: new Date((Math.floor(Date.now() / 1000) + 300) * 1000).toISOString() };
    } catch (e) {
      last = e;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  void last;
  return { ok: false, error: 'unreachable' };
}
