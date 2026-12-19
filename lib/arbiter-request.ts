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

/** Every top-level JSON value in a pasted text: one array of files, one file, or several files one after the other. Null when the text is not JSON. */
export function parseJsonValues(text: string): unknown[] | null {
  const t = text.trim();
  if (!t) return [];
  try { const v = JSON.parse(t); return Array.isArray(v) ? v : [v]; } catch { /* several objects in a row */ }
  const out: unknown[] = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') { if (depth === 0) start = i; depth++; }
    else if (c === '}') { depth--; if (depth < 0) return null; if (depth === 0) { try { out.push(JSON.parse(t.slice(start, i + 1))); } catch { return null; } } }
    else if (depth === 0 && !/\s/.test(c) && c !== ',') return null;
  }
  return depth === 0 ? out : null;
}

/** The commands an arbiter runs on his own computer: he reads what he approves, then signs with the secret held in HIS environment variable. */
export function arbiterCommands(address: string, n: number): { show: string; sign: string; file: string } {
  const file = `sig-${address.slice(0, 4)}${address.slice(-4)}.json`;
  return {
    file,
    show: 'node scripts/arbiter-sign.mjs show request.json',
    sign: `ARB${n}=$(stellar keys secret <IDENTITY>) node scripts/arbiter-sign.mjs sign request.json --key ARB${n} --out ${file} --yes`,
  };
}
