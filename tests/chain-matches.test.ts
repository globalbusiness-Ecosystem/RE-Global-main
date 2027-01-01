import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { StrKey } from '@stellar/stellar-sdk';
import { ITEMS, chainTargets, readiness, type ReadinessInput } from '@/lib/go-live';
import { catalog } from '@/lib/security-lab';
import { GOLIVE } from '@/lib/admin-panels-i18n';
import type { Settings } from '@/lib/instance-state';
import type { DeployedContract } from '@/lib/deployed-contracts';

const read = (p: string) => readFileSync(p, 'utf8');
const C = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
const K = (n: number) => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, n));
const NOW = Date.parse('2030-01-01T00:00:00.000Z');
const deal = (id: number, o: Partial<DeployedContract> = {}): DeployedContract => ({
  contractId: C(id), kind: 'deal', network: 'pi-testnet', status: 'candidate', visibility: 'public', arbiters: [K(1), K(2), K(3)], threshold: 2, wasmHash: '', label: '', note: '', ...o,
});
const same: Settings = { arbiters: [K(3), K(1), K(2)], threshold: 2, queued: null };
const input = (contracts: DeployedContract[], chain: Record<string, Settings | null>): ReadinessInput => ({ reportConfigured: false, report: null, audit: null, cat: catalog(), contracts, properties: [], links: {}, drills: [], chain, ttl: {}, now: NOW });
const item = (contracts: DeployedContract[], chain: Record<string, Settings | null>) => readiness(input(contracts, chain)).items.find((x) => x.id === 'chain_matches')!;

describe('does the network agree with our registry', () => {
  it('has the item in the list, and the same contracts are looked at by the list and by the page that reads the network', () => {
    expect(ITEMS).toContain('chain_matches');
    const cs = [deal(1), deal(2, { visibility: 'private' }), deal(3, { status: 'retired' }), deal(4, { arbiters: [], threshold: 0 }), { ...deal(5), kind: 'shares' as const }];
    expect(chainTargets(cs).map((c) => c.contractId)).toEqual([C(1)]);
  });
  it('nothing to compare without a public live deal contract', () => { expect(item([], {}).state).toBe('na'); expect(item([deal(1, { visibility: 'private' })], {}).state).toBe('na'); });
  it('ok when the network has the same arbiters (in any order) and quorum and nothing is waiting', () => {
    expect(item([deal(1)], { [C(1)]: same })).toMatchObject({ state: 'ok', n: 1, of: 1 });
  });
  it('blocks when the arbiters or the quorum on the network differ from the registry', () => {
    expect(item([deal(1)], { [C(1)]: { ...same, threshold: 3 } })).toMatchObject({ state: 'bad', n: 0, of: 1 });
    expect(item([deal(1)], { [C(1)]: { ...same, arbiters: [K(1), K(2), K(4)] } }).state).toBe('bad');
  });
  it('blocks when a change of arbiters is waiting, whether or not its time has come', () => {
    const waiting = (eta: number): Settings => ({ ...same, queued: { arbiters: [K(1), K(2), K(4)], threshold: 2, eta } });
    expect(item([deal(1)], { [C(1)]: waiting(NOW / 1000 + 3600) }).state).toBe('bad');
    expect(item([deal(1)], { [C(1)]: waiting(NOW / 1000 - 3600) }).state).toBe('bad');
  });
  it('a read that failed (or a contract that does not hold the settings) only warns: we can not tell', () => {
    expect(item([deal(1)], {})).toMatchObject({ state: 'warn', n: 0, of: 1 });
    expect(item([deal(1)], { [C(1)]: null }).state).toBe('warn');
    expect(item([deal(1)], { [C(1)]: { arbiters: null, threshold: null, queued: null } }).state).toBe('warn');
  });
  it('one contract that differs blocks even if the others are fine, and the count says how many agree', () => {
    expect(item([deal(1), deal(2)], { [C(1)]: same, [C(2)]: { ...same, threshold: 1 } })).toMatchObject({ state: 'bad', n: 1, of: 2 });
    expect(item([deal(1), deal(2)], { [C(1)]: same })).toMatchObject({ state: 'warn', n: 1, of: 2 });
  });
  it('a difference makes the whole list not ready', () => {
    expect(readiness(input([deal(1)], { [C(1)]: { ...same, threshold: 3 } })).items.filter((x) => x.state === 'bad').map((x) => x.id)).toContain('chain_matches');
  });
});

describe('the page and the route', () => {
  it('the go-live page reads the network through the read only GET of the settings route, and waits for it', () => {
    const p = read('components/admin/go-live-panel.tsx');
    expect(p).toContain('`/api/admin/contract-settings?contractId=${c.contractId}`'); expect(p).toContain('chainTargets(contracts)'); expect(p).toContain('chain !== undefined');
    expect(p).not.toMatch(/method:\s*'(POST|PUT|DELETE)'/);
  });
  it('the route has a GET and a POST behind the same owner only check, and no way to change anything', () => {
    const r = read('app/api/admin/contract-settings/route.ts');
    expect(r).toContain('export async function GET'); expect(r).toContain('export async function POST'); expect(r).not.toMatch(/export async function (PUT|DELETE)/);
    expect((r.match(/isAdminRequest\(req\)/g) ?? []).length).toBe(2);
    expect(r).not.toMatch(/sendTransaction|signTransaction|Keypair|simulateTransaction/);
  });
  it('has its name and hint in both languages', () => {
    for (const k of ['i_chain_matches', 'h_chain_matches']) {
      const w = (GOLIVE as Record<string, { ar: string; en: string }>)[k];
      expect(w, k).toBeTruthy(); expect(w.ar.length, k).toBeGreaterThan(3); expect(/\p{Script=Arabic}/u.test(w.en), k).toBe(false);
    }
  });
});

describe('the code on the network', () => {
  it('another code blocks, an unread code only warns', () => {
    const row = { ...deal(1), wasmHash: 'a'.repeat(64) };
    const state = (code: Record<string, string | null>) => readiness({ ...input([row], { [C(1)]: same }), code }).items.find((x) => x.id === 'chain_matches')?.state;
    expect(state({ [C(1)]: 'a'.repeat(64) })).toBe('ok');
    expect(state({ [C(1)]: 'b'.repeat(64) })).toBe('bad');
    expect(state({ [C(1)]: null })).toBe('warn');
  });
});
