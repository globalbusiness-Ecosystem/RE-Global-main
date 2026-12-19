// The steps of a deal, described as data: which contract function each one calls, what it needs from the person, and how that input is checked and turned into
// the typed arguments the contract expects. Pure: no network, no key, no SDK. The server (lib/tx-build-server.ts) turns the arguments into a transaction to be
// signed elsewhere; the checks here follow the contract's own limits (contracts/deal/src/lib.rs) so a wrong value is caught before the network is asked.
import { isAccountId, isContractId } from '@/lib/escrow-config';

export const MAX_PAYEES = 8;
export const MAX_MILESTONES = 10;
export const MAX_SIGNERS = 9;
export const MAX_FEE_BPS = 500;
export const MIN_DEADLINE_DAYS = 1;
export const MAX_DEADLINE_DAYS = 180;
const U64_MAX = BigInt('18446744073709551615');
const I128_MAX = (BigInt(1) << BigInt(127)) - BigInt(1);

export type StepId = 'create' | 'fund' | 'approve' | 'release' | 'dispute' | 'refund' | 'cancel' | 'expire_dispute' | 'resolve' | 'set_paused';
export type FieldKind = 'account' | 'contract' | 'deal' | 'index' | 'amount' | 'amount0' | 'amounts' | 'payees' | 'accounts' | 'bps' | 'fee' | 'days' | 'bool';
export type FieldDef = { key: string; kind: FieldKind };
export type Arg =
  | { t: 'address' | 'u64' | 'u32' | 'i128'; v: string }
  | { t: 'bool'; v: boolean }
  | { t: 'vec_address' | 'vec_i128'; v: string[] }
  | { t: 'vec_payee'; v: { addr: string; bps: number }[] };

/** `actors` names the fields whose account must authorise the call (the source account signs for itself; other accounts need their own authorisation). */
export const STEPS: Record<StepId, { fn: string; fields: FieldDef[]; actors: string[]; multi?: boolean }> = {
  create: { fn: 'create', actors: ['buyer'], fields: [{ key: 'buyer', kind: 'account' }, { key: 'token', kind: 'contract' }, { key: 'payees', kind: 'payees' }, { key: 'remainder', kind: 'index' }, { key: 'milestones', kind: 'amounts' }, { key: 'deadline_days', kind: 'days' }, { key: 'fee_bps', kind: 'fee' }, { key: 'fee_to', kind: 'account' }] },
  fund: { fn: 'fund', actors: [], fields: [{ key: 'deal', kind: 'deal' }] },
  approve: { fn: 'approve', actors: ['who'], fields: [{ key: 'deal', kind: 'deal' }, { key: 'milestone', kind: 'index' }, { key: 'who', kind: 'account' }] },
  release: { fn: 'release', actors: [], fields: [{ key: 'deal', kind: 'deal' }, { key: 'milestone', kind: 'index' }] },
  dispute: { fn: 'dispute', actors: ['who'], fields: [{ key: 'deal', kind: 'deal' }, { key: 'who', kind: 'account' }] },
  refund: { fn: 'refund', actors: ['who'], fields: [{ key: 'deal', kind: 'deal' }, { key: 'who', kind: 'account' }] },
  cancel: { fn: 'cancel', actors: [], fields: [{ key: 'deal', kind: 'deal' }] },
  expire_dispute: { fn: 'expire_dispute', actors: [], fields: [{ key: 'deal', kind: 'deal' }] },
  resolve: { fn: 'resolve', actors: ['signers'], multi: true, fields: [{ key: 'deal', kind: 'deal' }, { key: 'buyer_part', kind: 'amount0' }, { key: 'signers', kind: 'accounts' }] },
  set_paused: { fn: 'set_paused', actors: ['signers'], multi: true, fields: [{ key: 'paused', kind: 'bool' }, { key: 'signers', kind: 'accounts' }] },
};
export const STEP_IDS = Object.keys(STEPS) as StepId[];
export const isStepId = (x: unknown): x is StepId => typeof x === 'string' && Object.prototype.hasOwnProperty.call(STEPS, x);

export type StepError = { key: string; code: 'required' | 'bad_account' | 'bad_contract' | 'bad_number' | 'bad_amount' | 'too_many' | 'bad_payee' | 'bad_bps_sum' | 'range' | 'bad_choice' | 'duplicate' };
export type StepBuild = { ok: true; fn: string; args: Arg[]; actors: string[] } | { ok: false; errors: StepError[] };

const lines = (s: string): string[] => s.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
const digits = (s: string, max: bigint, min = BigInt(0)): bigint | null => { if (!/^(0|[1-9][0-9]{0,38})$/.test(s)) return null; const n = BigInt(s); return n >= min && n <= max ? n : null; };

/** Checks what the person typed for a step and turns it into the contract's typed arguments. `nowSec` is the clock the caller reads (for the deadline). */
export function buildStep(step: StepId, input: Record<string, string>, nowSec: number): StepBuild {
  const def = STEPS[step];
  const errors: StepError[] = [];
  const args: Arg[] = [];
  const actors: string[] = [];
  const fail = (key: string, code: StepError['code']) => { errors.push({ key, code }); };
  for (const f of def.fields) {
    const raw = typeof input[f.key] === 'string' ? input[f.key].trim() : '';
    if (!raw) { fail(f.key, 'required'); continue; }
    switch (f.kind) {
      case 'account': if (!isAccountId(raw)) { fail(f.key, 'bad_account'); break; } args.push({ t: 'address', v: raw }); if (def.actors.includes(f.key)) actors.push(raw); break;
      case 'contract': if (!isContractId(raw)) { fail(f.key, 'bad_contract'); break; } args.push({ t: 'address', v: raw }); break;
      case 'deal': { const n = digits(raw, U64_MAX, BigInt(1)); if (n === null) fail(f.key, 'bad_number'); else args.push({ t: 'u64', v: n.toString() }); break; }
      case 'index': { const n = digits(raw, BigInt(MAX_MILESTONES * 100)); if (n === null) fail(f.key, 'bad_number'); else args.push({ t: 'u32', v: n.toString() }); break; }
      case 'amount': case 'amount0': { const n = digits(raw, I128_MAX, f.kind === 'amount' ? BigInt(1) : BigInt(0)); if (n === null) fail(f.key, 'bad_amount'); else args.push({ t: 'i128', v: n.toString() }); break; }
      case 'fee': { const n = digits(raw, BigInt(MAX_FEE_BPS)); if (n === null) fail(f.key, 'range'); else args.push({ t: 'u32', v: n.toString() }); break; }
      case 'bps': { const n = digits(raw, BigInt(10000)); if (n === null) fail(f.key, 'range'); else args.push({ t: 'u32', v: n.toString() }); break; }
      case 'days': {
        const n = digits(raw, BigInt(MAX_DEADLINE_DAYS), BigInt(MIN_DEADLINE_DAYS));
        if (n === null) fail(f.key, 'range'); else args.push({ t: 'u64', v: String(nowSec + Number(n) * 86400) });
        break;
      }
      case 'bool': if (raw !== 'true' && raw !== 'false') fail(f.key, 'bad_choice'); else args.push({ t: 'bool', v: raw === 'true' }); break;
      case 'amounts': {
        const l = lines(raw);
        if (l.length > MAX_MILESTONES) { fail(f.key, 'too_many'); break; }
        const v = l.map((x) => digits(x, I128_MAX, BigInt(1)));
        if (v.some((x) => x === null)) { fail(f.key, 'bad_amount'); break; }
        args.push({ t: 'vec_i128', v: v.map((x) => (x as bigint).toString()) });
        break;
      }
      case 'accounts': {
        const l = lines(raw);
        if (l.length > MAX_SIGNERS) { fail(f.key, 'too_many'); break; }
        if (l.some((x) => !isAccountId(x))) { fail(f.key, 'bad_account'); break; }
        if (new Set(l).size !== l.length) { fail(f.key, 'duplicate'); break; }
        args.push({ t: 'vec_address', v: l });
        if (def.actors.includes(f.key)) actors.push(...l);
        break;
      }
      case 'payees': {
        const l = lines(raw);
        if (l.length > MAX_PAYEES) { fail(f.key, 'too_many'); break; }
        const p = l.map((x) => { const [addr, bps, extra] = x.split(':').map((y) => y.trim()); const b = digits(bps ?? '', BigInt(10000), BigInt(1)); return extra === undefined && isAccountId(addr) && b !== null ? { addr, bps: Number(b) } : null; });
        if (p.some((x) => x === null)) { fail(f.key, 'bad_payee'); break; }
        const ok = p as { addr: string; bps: number }[];
        if (new Set(ok.map((x) => x.addr)).size !== ok.length) { fail(f.key, 'duplicate'); break; }
        if (ok.reduce((s, x) => s + x.bps, 0) !== 10000) { fail(f.key, 'bad_bps_sum'); break; }
        args.push({ t: 'vec_payee', v: ok });
        break;
      }
    }
  }
  // the lead payee receives the remainder only if it is one of the payees: the index must be inside the list
  if (step === 'create' && !errors.length) {
    const payees = args.find((a) => a.t === 'vec_payee');
    const rem = args.find((a, i) => def.fields[i]?.key === 'remainder');
    if (payees && payees.t === 'vec_payee' && rem && rem.t === 'u32' && Number(rem.v) >= payees.v.length) fail('remainder', 'range');
    const buyer = args[0];
    if (buyer && buyer.t === 'address' && payees && payees.t === 'vec_payee' && payees.v.some((p) => p.addr === buyer.v)) fail('payees', 'bad_payee');
  }
  return errors.length ? { ok: false, errors } : { ok: true, fn: def.fn, args, actors: [...new Set(actors)] };
}

const ERROR_NAMES: Record<number, string> = {
  1: 'BadAmount', 2: 'FeeTooHigh', 3: 'BadDeadline', 4: 'SamePerson', 5: 'Paused', 6: 'NotFound', 7: 'WrongState', 8: 'NotParty', 9: 'TooLate', 10: 'TooEarly',
  11: 'NotAgreed', 12: 'BadSigners', 13: 'BadConfig', 14: 'NothingQueued', 15: 'Overflow', 16: 'BadPayees', 17: 'BadMilestones', 18: 'TokenNotAllowed', 19: 'OverCap',
};
/** The contract's error behind a failed simulation, by name, or null when the text holds none. #13 is also what the token reports for a wallet without a trustline. */
export function contractErrorName(message: string): string | null {
  const m = /Error\(Contract, #(\d{1,3})\)/.exec(message);
  return m ? ERROR_NAMES[Number(m[1])] ?? `#${m[1]}` : null;
}
