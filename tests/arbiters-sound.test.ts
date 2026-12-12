import { describe, it, expect } from 'vitest';
import { StrKey } from '@stellar/stellar-sdk';
import { ITEMS, readiness, type ReadinessInput } from '@/lib/go-live';
import { catalog } from '@/lib/security-lab';
import { GOLIVE } from '@/lib/admin-panels-i18n';
import type { DeployedContract } from '@/lib/deployed-contracts';

const C = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
const K = (n: number) => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, n));
const deal = (id: number, arbiters: number[], threshold: number, o: Partial<DeployedContract> = {}): DeployedContract => ({
  contractId: C(id), kind: 'deal', network: 'pi-testnet', status: 'candidate', visibility: 'public', arbiters: arbiters.map(K), threshold, wasmHash: '', label: '', note: '', ...o,
});
const input = (contracts: DeployedContract[]): ReadinessInput => ({ reportConfigured: false, report: null, audit: null, cat: catalog(), contracts, properties: [], links: {}, drills: [], chain: {}, ttl: {}, now: Date.parse('2030-01-01T00:00:00.000Z') });
const item = (contracts: DeployedContract[]) => readiness(input(contracts)).items.find((x) => x.id === 'arbiters_sound')!;

describe('are the people who decide disputes enough', () => {
  it('has the item in the list', () => { expect(ITEMS).toContain('arbiters_sound'); });
  it('nothing to judge without a public live deal contract (private, retired, or without arbiters do not count)', () => {
    expect(item([]).state).toBe('na');
    expect(item([deal(1, [1], 1, { visibility: 'private' })]).state).toBe('na');
    expect(item([deal(1, [1], 1, { status: 'retired' })]).state).toBe('na');
    expect(item([deal(1, [], 0)]).state).toBe('na');
    expect(item([{ ...deal(1, [1, 2, 3], 2), kind: 'shares' }]).state).toBe('na');
  });
  it('two of three is sound', () => { expect(item([deal(1, [1, 2, 3], 2)])).toMatchObject({ state: 'ok', n: 1, of: 1 }); });
  it('one arbiter, or only two, blocks: there is no real quorum', () => {
    expect(item([deal(1, [1], 1)])).toMatchObject({ state: 'bad', n: 0, of: 1 });
    expect(item([deal(1, [1, 2], 2)])).toMatchObject({ state: 'bad', n: 0, of: 1 });
    expect(item([deal(1, [1, 2], 1)]).state).toBe('bad');
  });
  it('everyone must sign, or a minority can sign, is a warning and not a blocker', () => {
    expect(item([deal(1, [1, 2, 3], 3)])).toMatchObject({ state: 'warn', n: 1, of: 1 });
    expect(item([deal(1, [1, 2, 3, 4], 2)]).state).toBe('warn');
  });
  it('the same key deciding on two public contracts is a warning', () => {
    expect(item([deal(1, [1, 2, 3], 2), deal(2, [1, 4, 5], 2)])).toMatchObject({ state: 'warn', n: 2, of: 2 });
  });
  it('one weak contract among sound ones blocks, and the count says how many are sound', () => {
    expect(item([deal(1, [1, 2, 3], 2), deal(2, [4], 1)])).toMatchObject({ state: 'bad', n: 1, of: 2 });
  });
  it('a weak one makes the whole list not ready, and the strong one alone does not add a blocker', () => {
    expect(readiness(input([deal(1, [1], 1)])).items.filter((x) => x.state === 'bad').map((x) => x.id)).toContain('arbiters_sound');
    expect(readiness(input([deal(1, [1, 2, 3], 2)])).items.filter((x) => x.state === 'bad').map((x) => x.id)).not.toContain('arbiters_sound');
  });
  it('has its name and hint in both languages', () => {
    for (const k of ['i_arbiters_sound', 'h_arbiters_sound']) {
      const w = (GOLIVE as Record<string, { ar: string; en: string }>)[k];
      expect(w, k).toBeTruthy(); expect(w.ar.length, k).toBeGreaterThan(3); expect(/\p{Script=Arabic}/u.test(w.en), k).toBe(false);
    }
  });
});
