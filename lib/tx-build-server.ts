import 'server-only';
import { Address, Contract, StrKey, TransactionBuilder, nativeToScVal, rpc, xdr } from '@stellar/stellar-sdk';
import { NETWORKS } from '@/lib/escrow-config';
import { buildStep, contractErrorName, type Arg, type StepId } from '@/lib/tx-steps';

// The inclusion fee offered per operation (the network adds the resource fee after the simulation). Pi Testnet refuses the default: 1,000,000 stroops works.
export const INCLUSION_FEE = '1000000';
export const VALID_SECONDS = 600;

export type Built =
  | { ok: false; error: 'invalid_input'; errors: { key: string; code: string }[] }
  | { ok: false; error: 'source_not_found' | 'unreachable' }
  | { ok: true; fn: string; simulation: 'ok'; xdr: string; fee: string; needsAuth: string[]; sourceSigns: boolean; expiresAt: string; latestLedger: number }
  | { ok: true; fn: string; simulation: 'failed'; message: string; contractError: string | null };

const vecOf = (items: xdr.ScVal[]) => xdr.ScVal.scvVec(items);
const sym = (s: string) => xdr.ScVal.scvSymbol(s);
export function scValOf(a: Arg): xdr.ScVal {
  switch (a.t) {
    case 'address': return new Address(a.v).toScVal();
    case 'u64': return nativeToScVal(BigInt(a.v), { type: 'u64' });
    case 'u32': return nativeToScVal(Number(a.v), { type: 'u32' });
    case 'i128': return nativeToScVal(BigInt(a.v), { type: 'i128' });
    case 'bool': return xdr.ScVal.scvBool(a.v);
    case 'vec_address': return vecOf(a.v.map((x) => new Address(x).toScVal()));
    case 'vec_i128': return vecOf(a.v.map((x) => nativeToScVal(BigInt(x), { type: 'i128' })));
    // a contract struct is a map with symbol keys in alphabetical order
    case 'vec_payee': return vecOf(a.v.map((p) => xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: sym('addr'), val: new Address(p.addr).toScVal() }),
      new xdr.ScMapEntry({ key: sym('bps'), val: nativeToScVal(p.bps, { type: 'u32' }) }),
    ])));
  }
}

/** Builds the transaction of one deal step with `source` as the account that pays and signs, simulates it on the network and returns it UNSIGNED (ready to be signed
 *  elsewhere). Read only: no key is used, nothing is sent. The RPC is flaky, so each network call is tried three times. */
export async function buildTransaction(contractId: string, step: StepId, source: string, input: Record<string, string>, rpcUrl: string = NETWORKS['pi-testnet'].rpc): Promise<Built> {
  const net = NETWORKS['pi-testnet'];
  if (!StrKey.isValidEd25519PublicKey(source)) return { ok: false, error: 'invalid_input', errors: [{ key: 'source', code: 'bad_account' }] };
  const now = Math.floor(Date.now() / 1000);
  const b = buildStep(step, input, now);
  if (!b.ok) return { ok: false, error: 'invalid_input', errors: b.errors };
  const server = new rpc.Server(rpcUrl);
  let last: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      let account;
      try { account = await server.getAccount(source); } catch (e) {
        if (/not found/i.test(String((e as Error)?.message ?? e))) return { ok: false, error: 'source_not_found' };
        throw e;
      }
      const tx = new TransactionBuilder(account, { fee: INCLUSION_FEE, networkPassphrase: net.passphrase })
        .addOperation(new Contract(contractId).call(b.fn, ...b.args.map(scValOf))).setTimeout(VALID_SECONDS).build();
      const sim = await server.simulateTransaction(tx);
      if (!rpc.Api.isSimulationSuccess(sim)) {
        const message = rpc.Api.isSimulationError(sim) ? String(sim.error).slice(0, 1500) : 'Simulation did not succeed';
        return { ok: true, fn: b.fn, simulation: 'failed', message, contractError: contractErrorName(message) };
      }
      const assembled = rpc.assembleTransaction(tx, sim).build();
      const auth = (sim.result?.auth ?? []).flatMap((e) => (e.credentials().switch().name === 'sorobanCredentialsAddress' ? [Address.fromScAddress(e.credentials().address().address()).toString()] : []));
      return {
        ok: true, fn: b.fn, simulation: 'ok', xdr: assembled.toXDR(), fee: assembled.fee, needsAuth: [...new Set(auth)],
        sourceSigns: (sim.result?.auth ?? []).some((e) => e.credentials().switch().name === 'sorobanCredentialsSourceAccount') || !auth.length,
        expiresAt: new Date((now + VALID_SECONDS) * 1000).toISOString(), latestLedger: sim.latestLedger,
      };
    } catch (e) {
      last = e;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  void last;
  return { ok: false, error: 'unreachable' };
}
