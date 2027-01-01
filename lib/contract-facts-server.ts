import 'server-only';
import { readWasmHash } from '@/lib/chain-wasm-server';
import { readSettings } from '@/lib/settings-server';
import { validateEscrowConfig } from '@/lib/escrow-config';
import type { Kind } from '@/lib/deployed-contracts';

// The facts about a deployed contract that nobody types: which code it runs and, for a deal contract, who its arbiters are.
export type ChainFacts =
  | { ok: true; wasmHash: string; arbiters: string[]; threshold: number; waiting: boolean }
  | { ok: false; status: number; error: string };

const fail = (status: number, error: string): ChainFacts => ({ ok: false, status, error });
const NO_ANSWER = 'The network did not answer, try again';
const NOT_FOUND = 'The contract was not found on the network';

export async function readContractFacts(contractId: string, kind: Kind): Promise<ChainFacts> {
  const code = await readWasmHash(contractId);
  if (!code.ok) return code.reason === 'unreachable' ? fail(502, NO_ANSWER) : fail(422, code.reason === 'not_found' ? NOT_FOUND : 'This contract does not run a wasm file');
  if (kind !== 'deal') return { ok: true, wasmHash: code.hash, arbiters: [], threshold: 0, waiting: false };
  const live = await readSettings(contractId);
  if (live.read === 'unreachable') return fail(502, NO_ANSWER);
  if (live.read === 'not_found') return fail(422, NOT_FOUND);
  const s = live.settings;
  if (!s || s.arbiters === null || s.threshold === null) return fail(422, 'The network shows no arbiters and quorum on this contract: is it a deal contract?');
  const c = validateEscrowConfig(s.arbiters, s.threshold);
  if (!c.ok) return fail(422, 'The arbiter settings on the network are not valid');
  return { ok: true, wasmHash: code.hash, arbiters: c.value.arbiters, threshold: c.value.threshold, waiting: s.queued !== null };
}
