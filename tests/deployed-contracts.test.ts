import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { KINDS, STATUSES, validateEntry } from '@/lib/deployed-contracts';
import { DEPC } from '@/lib/admin-panels-i18n';
import { can, groupOf } from '@/lib/admin-roles';

const read = (p: string) => readFileSync(p, 'utf8');
const acct = () => Keypair.random().publicKey();
const contract = () => StrKey.encodeContract(Buffer.from(Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))));
const base = () => ({ contractId: contract(), kind: 'deal', network: 'pi-testnet', status: 'test', arbiters: [acct(), acct(), acct()], threshold: 2, wasmHash: '', label: '', note: '' });

describe('validateEntry', () => {
  it('accepts a deal contract with its arbiters, and keeps what was given', () => {
    const b = base();
    const c = validateEntry({ ...b, label: 'Test 2 of 3', wasmHash: 'A'.repeat(64) });
    expect(c.ok).toBe(true);
    if (c.ok) { expect(c.value.threshold).toBe(2); expect(c.value.arbiters).toEqual(b.arbiters); expect(c.value.wasmHash).toBe('a'.repeat(64)); expect(c.warnings).toEqual([]); }
  });
  it('the contracts of this test run are valid addresses', () => {
    for (const id of ['CDT5SVJ2WRVIJUBRCEDQFS4BREVTQWVRJXIUD7A3AOE5IBQYQQ2HLOAU', 'CAMRDOSQ4GVGNZNJ3ORT3FUAUOCVV5SYB6IP5GP5MBKNS5J3KLH73U52', 'CCRENVNPQNRC434NRALED3KWIXFQ3XQXUPVCIGQQ2FB6VWGR4YE4YAJX']) {
      expect(validateEntry({ ...base(), contractId: id }).ok, id).toBe(true);
    }
  });
  it('warns when every arbiter must sign, and when the threshold is not a majority', () => {
    const w = (arbiters: string[], threshold: number) => { const c = validateEntry({ ...base(), arbiters, threshold }); return c.ok ? c.warnings : null; };
    expect(w([acct(), acct(), acct()], 3)).toContain('all_must_sign');
    expect(w([acct(), acct(), acct()], 1)).toContain('weak_threshold');
    expect(w([acct()], 1)).toEqual(['few_arbiters']);
  });
  it('refuses a bad address, type, network, status, hash or arbiter set', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ contractId: 'nope' }, 'contract_id'], [{ contractId: acct() }, 'contract_id'], [{ kind: 'x' }, 'kind'], [{ network: 'public' }, 'network'],
      [{ status: 'live' }, 'status'], [{ wasmHash: 'abc' }, 'wasm_hash'], [{ arbiters: [] }, 'arbiters'], [{ threshold: 4 }, 'arbiters'],
    ];
    for (const [patch, issue] of cases) {
      const c = validateEntry({ ...base(), ...patch });
      expect(c.ok, issue).toBe(false);
      if (!c.ok) expect(c.issues).toContain(issue);
    }
    expect(validateEntry(null).ok).toBe(false);
  });
  it('only the deal contract carries arbiters, and the text fields are cleaned and cut', () => {
    const c = validateEntry({ ...base(), kind: 'shares', arbiters: ['junk'], label: 'a\u0000b\nc'.padEnd(200, 'x'), note: 'n'.repeat(500) });
    expect(c.ok).toBe(true);
    if (c.ok) { expect(c.value.arbiters).toEqual([]); expect(c.value.threshold).toBe(0); expect(c.value.label).not.toMatch(/[\x00-\x1f]/); expect(c.value.label.length).toBeLessThanOrEqual(60); expect(c.value.note.length).toBe(160); }
  });
  it('a contract is hidden from users unless the owner says public', () => {
    const v = (x: unknown) => { const c = validateEntry({ ...base(), visibility: x }); return c.ok ? c.value.visibility : null; };
    expect(v(undefined)).toBe('private'); expect(v('public')).toBe('public'); expect(v('PUBLIC')).toBe('private'); expect(v(true)).toBe('private'); expect(v('private')).toBe('private');
  });
  it('lists the kinds and statuses the panel offers', () => {
    expect([...KINDS]).toEqual(['deal', 'escrow', 'shares', 'registry']);
    expect([...STATUSES]).toEqual(['test', 'candidate', 'retired']);
  });
});

describe('the texts', () => {
  it('every key has Arabic and English, and every kind, status, issue and warning has a text', () => {
    for (const [k, v] of Object.entries(DEPC)) { expect(v.ar.length, k).toBeGreaterThan(0); expect(v.en.length, k).toBeGreaterThan(0); }
    for (const k of KINDS) expect(DEPC).toHaveProperty(`kind_${k}`);
    for (const s of STATUSES) expect(DEPC).toHaveProperty(`status_${s}`);
    for (const i of ['contract_id', 'kind', 'network', 'status', 'arbiters', 'wasm_hash']) expect(DEPC).toHaveProperty(`issue_${i}`);
    for (const k of ['visibility_public', 'visibility_private', 'publish', 'unpublish']) expect(DEPC).toHaveProperty(k);
    for (const w of ['all_must_sign', 'weak_threshold', 'few_arbiters']) expect(DEPC).toHaveProperty(`warn_${w}`);
  });
});

describe('admin wiring', () => {
  it('the route is owner only', () => {
    expect(groupOf('/api/admin/deployed-contracts')).toBe('owner');
    for (const role of ['compliance', 'reviewer', 'finance', 'content', 'viewer'] as const) {
      expect(can(role, groupOf('/api/admin/deployed-contracts'), 'GET')).toBe(false);
      expect(can(role, groupOf('/api/admin/deployed-contracts'), 'POST')).toBe(false);
    }
  });
  it('the route checks the session, validates before saving, logs, and never touches a key', () => {
    const src = read('app/api/admin/deployed-contracts/route.ts');
    expect(src).toContain('isAdminRequest(req)');
    expect(src).toMatch(/requestIssues\(e\)[\s\S]*readContractFacts\([\s\S]*validateEntry\([\s\S]*addDeployed/);
    expect(src).toMatch(/isContractId\(id\)[\s\S]*setDeployedStatus/);
    expect(src).toContain("logAdmin('deployedcontracts.add'");
    expect(src).toContain("logAdmin('deployedcontracts.status'");
    expect(src).toContain("logAdmin('deployedcontracts.visibility'");
    expect(src).toMatch(/body\.visibility !== 'public' && body\.visibility !== 'private'[\s\S]*setDeployedVisibility/);
    expect(src).toContain('no-store');
    expect(src + read('lib/deployed-contracts-server.ts') + read('lib/deployed-contracts.ts')).not.toMatch(/secret|signTransaction|Keypair/i);
  });
  it('adding never overwrites: a contract already listed is refused, inside a transaction', () => {
    const s = read('lib/deployed-contracts-server.ts');
    expect(s).toContain('runTransaction');
    expect(s).toMatch(/exists\) return false/);
    expect(read('app/api/admin/deployed-contracts/route.ts')).toContain('409');
  });
  it('the panel is shown in the escrow tab', () => {
    expect(read('components/admin/escrow-tab.tsx')).toContain('<DeployedContractsPanel onUnauthorized={u} ');
  });
});
