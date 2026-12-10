// Wallet restriction and the deal admission check. Pure: no server imports, so the admin screen and the tests use the very same rules.
// The deal contract is open to every wallet and can not be changed, so a restriction can only live in the app: the app refuses to help with a deal
// that has a blocked wallet. It is the team's own list. It does not replace the official sanctions lists a verification company checks.

export const WALLET_RE = /^[GC][A-Z2-7]{55}$/;
export const MAX_ENTRIES = 2000;
export const MAX_PAYEES = 8; // the deal contract takes 1 to 8 payees (contracts/deal/src/lib.rs)
export const MAX_PARTIES = MAX_PAYEES + 1;

export type BlockEntry = { address: string; reason: string; by: string; at: string };

/** A wallet or contract address in its canonical form (trimmed, upper case), or null when it is not shaped like one. */
export function normalizeAddress(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toUpperCase();
  return WALLET_RE.test(s) ? s : null;
}

export const cleanReason = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 200) : '');

/** What was stored, made safe: valid addresses only, no duplicates, newest data kept as written, capped in size. */
export function cleanEntries(raw: unknown): BlockEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: BlockEntry[] = [];
  for (const x of raw) {
    const o = (x ?? {}) as Record<string, unknown>;
    const address = normalizeAddress(o.address);
    if (!address || seen.has(address)) continue;
    seen.add(address);
    out.push({ address, reason: cleanReason(o.reason), by: typeof o.by === 'string' ? o.by.slice(0, 80) : '', at: typeof o.at === 'string' ? o.at.slice(0, 40) : '' });
    if (out.length >= MAX_ENTRIES) break;
  }
  return out;
}

export type Party = { role: 'buyer' | 'payee'; address: string };

/** The buyer box and the payee lines (one address per line, commas and spaces also split) as a list of parties. Blank pieces are dropped. */
export function partiesFrom(buyer: string, payeesText: string): Party[] {
  const parties: Party[] = [];
  if (buyer.trim()) parties.push({ role: 'buyer', address: buyer.trim() });
  for (const piece of payeesText.split(/[\s,;]+/)) if (piece) parties.push({ role: 'payee', address: piece });
  return parties;
}

export const GATE_REASONS = ['list_unavailable', 'no_buyer', 'no_payees', 'too_many', 'bad_address', 'same_person', 'duplicate_payee', 'blocked'] as const;
export type GateReason = (typeof GATE_REASONS)[number];
export type Admission = { ok: true } | { ok: false; reasons: GateReason[]; blocked: string[] };

/**
 * May a deal with these parties go ahead? Mirrors what the deal contract refuses (a buyer among the payees, a payee twice, more than 8 payees)
 * and adds the team's blocklist. When the blocklist could not be read (list = null) the answer is no: money never waits on a guess.
 */
export function admit(parties: readonly { role: unknown; address: unknown }[], list: readonly { address: string }[] | null): Admission {
  const found = new Set<GateReason>();
  if (list === null) found.add('list_unavailable');
  const buyers = parties.filter((p) => p.role === 'buyer');
  const payees = parties.filter((p) => p.role === 'payee');
  if (buyers.length !== 1) found.add('no_buyer');
  if (payees.length === 0) found.add('no_payees');
  if (payees.length > MAX_PAYEES) found.add('too_many');
  const listed = new Set((list ?? []).map((e) => e.address));
  const blocked: string[] = [];
  const seen = new Set<string>();
  for (const p of parties) {
    const a = normalizeAddress(p.address);
    if (!a) { found.add('bad_address'); continue; }
    if (listed.has(a) && !blocked.includes(a)) blocked.push(a);
    if (seen.has(a)) found.add(p.role === 'buyer' || buyers.some((b) => normalizeAddress(b.address) === a) ? 'same_person' : 'duplicate_payee');
    seen.add(a);
  }
  if (blocked.length) found.add('blocked');
  const reasons = GATE_REASONS.filter((r) => found.has(r));
  return reasons.length ? { ok: false, reasons, blocked } : { ok: true };
}
