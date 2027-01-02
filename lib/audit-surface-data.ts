import raw from '@/lib/audit-surface.generated.json';

// What an outside auditor wants first about each contract, as the admin screen shows it. The numbers come from lib/audit-surface.generated.json, which
// `node scripts/audit-surface.mjs` writes from the Rust source; tests/audit-surface-tab.test.ts fails when that file is older than the code.
// Pure: nothing here reads the network or the database.

export type Auth = 'caller' | 'admin' | 'quorum' | 'conditional' | 'none' | 'deploy';
export type AuditEntry = { name: string; auth: Auth; writes: boolean; doc: string };
export type AuditContract = {
  name: string; path: string; entries: AuditEntry[]; anyone: string[]; quorum: string[]; codeChange: string[];
  constants: { name: string; type: string; value: string; note: string }[]; errors: { name: string; code: number }[]; keys: string[];
};

export const AUDIT: { contracts: AuditContract[] } = raw as unknown as { contracts: AuditContract[] };

const list = (names: readonly string[]) => (names.length ? names.join(', ') : 'none');

/** The map of a contract as plain text, to paste into a message to the auditor. */
export function auditText(c: AuditContract): string {
  const out = [`${c.name} (${c.path})`, ''];
  for (const e of c.entries) out.push(`${e.name} | ${e.auth} | ${e.writes ? 'changes state' : 'read only'}${e.doc ? ' | ' + e.doc : ''}`);
  out.push('', `State-changing and open to anyone: ${list(c.anyone)}`, `Need the arbiter quorum: ${list(c.quorum)}`, `Can change the contract code: ${list(c.codeChange)}`);
  out.push('', 'Constants: ' + c.constants.map((k) => `${k.name}=${k.value}`).join(', '), 'Errors: ' + c.errors.map((e) => `${e.code} ${e.name}`).join(', '), 'Storage keys: ' + c.keys.join(', '));
  return out.join('\n');
}
