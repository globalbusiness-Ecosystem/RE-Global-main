import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { GROUP_LIST, ROLES, STAFF_ROLES, can, groupOf, permissionMatrix } from '@/lib/admin-roles';
import { reviewArbiters } from '@/lib/arbiter-review';
import { PERMS } from '@/lib/admin-panels-i18n';
import type { DeployedContract } from '@/lib/deployed-contracts';

const read = (p: string) => readFileSync(p, 'utf8');
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : p.endsWith('route.ts') ? [p] : []; });
const G = (n: number) => 'G' + String(n).repeat(55);
const deal = (id: string, arbiters: string[], threshold: number, o: Partial<DeployedContract> = {}): DeployedContract =>
  ({ contractId: id, kind: 'deal', network: 'pi-testnet', status: 'test', visibility: 'public', arbiters, threshold, wasmHash: '', label: '', note: '', ...o });

describe('the permission matrix', () => {
  it('is exactly what the guard decides, for every role and area', () => {
    const m = permissionMatrix();
    expect(m).toHaveLength(ROLES.length * GROUP_LIST.length);
    for (const x of m) {
      expect(x.access === 'write', `${x.role}/${x.group}`).toBe(can(x.role, x.group, 'POST'));
      expect(x.access !== 'none', `${x.role}/${x.group}`).toBe(can(x.role, x.group, 'GET'));
    }
  });
  it('the owner can change everything, a viewer nothing, and no staff role reaches the owner-only area', () => {
    const m = permissionMatrix();
    for (const g of GROUP_LIST) expect(m.find((x) => x.role === 'owner' && x.group === g)!.access).toBe('write');
    for (const g of GROUP_LIST) expect(m.find((x) => x.role === 'viewer' && x.group === g)!.access).not.toBe('write');
    for (const r of STAFF_ROLES) expect(m.find((x) => x.role === r && x.group === 'owner')!.access).toBe('none');
  });
});

describe('every admin route is guarded, and the guarantee routes are owner only', () => {
  it('each exported handler of each route under app/api/admin checks the admin session', () => {
    const files = walk('app/api/admin');
    expect(files.length).toBeGreaterThan(50);
    const open: string[] = [];
    for (const f of files) {
      const s = read(f);
      const hs = [...s.matchAll(/export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b/g)];
      hs.forEach((m, i) => {
        const body = s.slice(m.index!, i + 1 < hs.length ? hs[i + 1].index! : s.length);
        if (!/isAdminRequest|adminWho/.test(body)) open.push(`${f} ${m[1]}`);
      });
    }
    expect(open).toEqual([]);
  });
  it('the routes that touch the chain, the money plan, security and the admins themselves can never be given to a staff role', () => {
    const locked = ['reconciliation', 'escrow-config', 'deployed-contracts', 'deal-binding', 'wallet-blocklist', 'deal-reconcile', 'ttl', 'contract-paused', 'token-state', 'contract-settings', 'emergency-drill', 'property-path', 'security-lab', 'money-plan', 'platform-mode', 'distributions', 'contract-terms', 'property-owner', 'admins', 'backup', 'passkeys', 'passkey-reset', 'revoke-sessions', 'staff-security', 'audit'];
    for (const d of locked) {
      expect(groupOf(`/api/admin/${d}`), d).toBe('owner');
      for (const r of STAFF_ROLES) for (const m of ['GET', 'POST']) expect(can(r, groupOf(`/api/admin/${d}`), m), `${r} ${m} ${d}`).toBe(false);
    }
  });
});

describe('the arbiter review', () => {
  it('a sound 2-of-3 with its own keys has no findings', () => {
    expect(reviewArbiters([deal('C1', [G(1), G(2), G(3)], 2)])).toEqual([]);
  });
  it('flags a single arbiter, two arbiters, all-must-sign and a minority threshold', () => {
    const ids = (r: DeployedContract) => reviewArbiters([r]).map((f) => f.id);
    expect(ids(deal('C1', [G(1)], 1))).toEqual(['single']);
    expect(ids(deal('C1', [G(1), G(2)], 2))).toEqual(['few', 'all_must_sign']);
    expect(ids(deal('C1', [G(1), G(2), G(3)], 3))).toEqual(['all_must_sign']);
    expect(ids(deal('C1', [G(1), G(2), G(3), G(4)], 2))).toEqual(['minority']);
  });
  it('flags the same arbiter on two live contracts, and ignores retired contracts and other kinds', () => {
    const f = reviewArbiters([deal('C1', [G(1), G(2), G(3)], 2), deal('C2', [G(1), G(4), G(5)], 2)]);
    expect(f).toEqual([{ id: 'shared_signer', signer: G(1), contracts: ['C1', 'C2'] }]);
    expect(reviewArbiters([deal('C1', [G(1), G(2), G(3)], 2), deal('C2', [G(1), G(4), G(5)], 2, { status: 'retired' })])).toEqual([]);
    expect(reviewArbiters([{ ...deal('C1', [G(1)], 1), kind: 'shares' }])).toEqual([]);
  });
});

describe('the screen', () => {
  it('is a tab of the escrow section and only reads', () => {
    expect(read('components/admin/escrow-tab.tsx')).toContain('<PermissionsPanel onUnauthorized={u} />');
    const s = read('components/admin/permissions-panel.tsx');
    expect(s).not.toMatch(/method:\s*'(POST|PUT|DELETE)'/); expect(s).toContain('/api/admin/deployed-contracts');
  });
  it('every word exists in both languages and every finding has its hint', () => {
    for (const [k, w] of Object.entries(PERMS)) { expect(w.ar.length, k).toBeGreaterThan(1); expect(/[\u0600-\u06FF]/.test(w.en), k).toBe(false); }
    for (const id of ['single', 'few', 'all_must_sign', 'minority', 'shared_signer']) { expect((PERMS as Record<string, unknown>)[`f_${id}`], id).toBeTruthy(); expect((PERMS as Record<string, unknown>)[`h_${id}`], id).toBeTruthy(); }
    for (const r of ROLES) expect((PERMS as Record<string, unknown>)[`r_${r}`], r).toBeTruthy();
    for (const g of GROUP_LIST) expect((PERMS as Record<string, unknown>)[`g_${g}`], g).toBeTruthy();
  });
});
