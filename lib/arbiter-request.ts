// The pure side of collecting arbiter signatures from the admin screen. It reuses the checks of scripts/arbiter-dist.mjs (the distributed signing the arbiters
// already use from their own computers): a REQUEST holds the prepared call and no secret; a SIGNATURE file holds only that arbiter's own signed entries.
// No network, no key: every signature is checked cryptographically against its own address and this exact call.
import { describeRequest, mergeSignatures, readRequest } from '../scripts/arbiter-dist.mjs';
import { STEPS } from '@/lib/tx-steps';

export const MAX_REQUEST_CHARS = 60000;
export const MAX_SIGNATURE_FILES = 9;
export const DEFAULT_LEDGERS = 2880; // about four hours at 5 seconds a ledger
export const MIN_LEDGERS = 60;
export const MAX_LEDGERS = 100000;

export type RequestInfo = { contractId: string; fn: string; args: string[]; source: string; needed: string[]; validUntilLedger: number; id: string };
export type Opened = { ok: true; info: RequestInfo; req: ReturnType<typeof readRequest> } | { ok: false; message: string };
export type Merged = { ok: true; signed: string[]; missing: string[]; auth: unknown[] } | { ok: false; message: string };

const ALLOWED_FNS = new Set(Object.values(STEPS).map((s) => s.fn));

/** Reads a request file and checks it is for THIS contract and a deal step the platform knows. The call shown comes from the transaction itself, not from a label. */
export function openRequest(obj: unknown, contractId: string): Opened {
  try {
    const req = readRequest(obj);
    const info = describeRequest(req) as RequestInfo;
    if (info.contractId !== contractId) return { ok: false, message: 'The request is for another contract.' };
    if (!ALLOWED_FNS.has(info.fn)) return { ok: false, message: 'The request calls a function that is not one of the deal steps allowed here.' };
    return { ok: true, info, req };
  } catch (e) { return { ok: false, message: e instanceof Error ? e.message : 'Not a valid request' }; }
}

/** Puts the signatures in the request and says who signed and who is missing. Each signature is verified; one bad file refuses the whole set. */
export function mergeChecked(req: ReturnType<typeof readRequest>, sigs: unknown[]): Merged {
  if (sigs.length > MAX_SIGNATURE_FILES) return { ok: false, message: 'Too many signature files.' };
  try {
    const m = mergeSignatures(req, sigs);
    return { ok: true, signed: m.signed as string[], missing: m.missing as string[], auth: m.auth as unknown[] };
  } catch (e) { return { ok: false, message: e instanceof Error ? e.message : 'Not valid signatures' }; }
}

export { parseJsonValues, arbiterCommands } from '@/lib/arbiter-input';
