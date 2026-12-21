import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { GROUPS, groupLabel, SHELL } from '@/lib/admin-i18n';
import { TAB_ACCESS } from '@/lib/admin-roles';
import { groupTabs } from '@/lib/sub-tabs';

const read = (p: string) => readFileSync(p, 'utf8');
const src = read('components/admin/escrow-tab.tsx');

describe('the escrow tab', () => {
  it('is its own main tab, owner only, with a name in both languages', () => {
    expect(read('app/admin/page.tsx')).toContain("id: 'escrow'");
    expect(read('app/admin/page.tsx')).toContain("tab === 'escrow' && role === 'owner'");
    expect(TAB_ACCESS.owner).toContain('escrow');
    for (const [role, tabs] of Object.entries(TAB_ACCESS)) if (role !== 'owner') expect(tabs, role).not.toContain('escrow');
    expect(SHELL.tab_escrow.en).toBe('Escrow');
    expect(/[\u0600-\u06FF]/.test(SHELL.tab_escrow.ar)).toBe(true);
  });
  it('moved out of Payments, and every panel is mounted exactly once', () => {
    const pay = read('components/admin/payments-tab.tsx');
    expect(pay).not.toContain("id: 'escrow'");
    for (const n of ['PropertyPathPanel', 'EscrowConfigPanel', 'DeployedContractsPanel', 'SharesDeployPanel', 'SecurityLabPanel']) {
      expect(pay.split(`<${n} `).length - 1, `payments ${n}`).toBe(0);
      expect(src.split(`<${n} `).length - 1, n).toBe(1);
    }
  });
  it('groups are contracts, active contracts, lab, each in one run and each with a name', () => {
    const fixed = [...src.matchAll(/id: '([a-z]+)', icon: '[^']+', label: '[^']+', group: '([a-z]+)'/g)].map((m) => ({ id: m[1], group: m[2] }));
    expect(fixed.map((x) => x.id)).toEqual(['ready', 'path', 'split', 'deals', 'recon', 'gate', 'wallets', 'balances', 'overview', 'registry', 'shares', 'ttl', 'emergency', 'lab', 'perms', 'audit']);
    for (const g of ['path', 'contracts', 'live', 'lab']) { expect(Object.keys(GROUPS)).toContain(g); expect(groupLabel(g, 'en').length).toBeGreaterThan(2); }
    const all = [fixed[0], fixed[1], fixed[2], fixed[3], fixed[4], fixed[5], fixed[6], fixed[7], fixed[8], fixed[9], fixed[10], fixed[11], fixed[12], { id: 'c-X', group: 'live' }, { id: 'c-Y', group: 'live' }, fixed[13], fixed[14], fixed[15]];
    expect(groupTabs(all).map((r) => r.group)).toEqual(['path', 'contracts', 'live', 'lab']);
  });
  it('the tabs of one group sit together in the source, so no group name is drawn twice', () => {
    const at = (x: string) => src.indexOf(x);
    expect(at('...live.map(')).toBeGreaterThan(at("id: 'emergency'"));
    expect(at('...live.map(')).toBeLessThan(at("id: 'lab'"));
    expect(at("id: 'ttl'")).toBeLessThan(at("id: 'emergency'"));
    expect(at("id: 'shares'")).toBeLessThan(at("id: 'ttl'"));
  });
  it('each active (not retired) contract gets its own tab with its full page', () => {
    expect(src).toContain("r.status !== 'retired'");
    expect(src).toContain('id: `c-${r.contractId}`');
    expect(src).toContain('<ContractLabPage');
    expect(src).toContain('onChanged={load}'); // registering a contract adds its tab at once
  });
  it("a contract's own tab shows that contract directly, with no list to go back to", () => {
    const p = read('components/admin/lab-contract-pages.tsx');
    expect(p).toContain('only?: string');
    expect(p).toContain('{!only &&');
    expect(p).toContain('export function ContractLabPage');
  });
});
