import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { StrKey } from '@stellar/stellar-sdk';
import { readiness, type ReadinessInput } from '@/lib/go-live';
import { shortAddr } from '@/lib/queue-watch';
import { catalog } from '@/lib/security-lab';
import { GOLIVE } from '@/lib/admin-panels-i18n';
import type { Settings } from '@/lib/instance-state';
import type { TtlFact } from '@/lib/ttl';
import type { DeployedContract } from '@/lib/deployed-contracts';

const read = (p: string) => readFileSync(p, 'utf8');
const C = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
const K = (n: number) => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, n));
const mk = (id: number, o: Partial<DeployedContract> = {}): DeployedContract => ({
  contractId: C(id), kind: 'deal', network: 'pi-testnet', status: 'candidate', visibility: 'public', arbiters: [K(1), K(2), K(3)], threshold: 2, wasmHash: 'ab'.repeat(32), label: '', note: '', ...o,
});
const input = (o: Partial<ReadinessInput>): ReadinessInput => ({ reportConfigured: false, report: null, audit: null, cat: catalog(), contracts: [], properties: [], links: {}, drills: [], chain: {}, ttl: {}, now: 0, ...o });
const item = (id: string, o: Partial<ReadinessInput>) => readiness(input(o)).items.find((x) => x.id === id)!;
const fact = (days: number): TtlFact => ({ read: 'ok', instance: { days, level: days < 7 ? 'urgent' : 'ok' }, code: { days: 90, level: 'ok' } });
const same: Settings = { arbiters: [K(1), K(2), K(3)], threshold: 2, queued: null };

describe('the go-live items name the contracts that are not fine yet', () => {
  it('storage: the short address and the days left, or archived, or unknown', () => {
    const cs = [mk(1), mk(2), mk(3), mk(4)];
    const w = item('storage_alive', { contracts: cs, ttl: { [C(1)]: fact(90), [C(2)]: fact(3), [C(3)]: { read: 'not_found', instance: null, code: null } } }).which!;
    expect(w).toEqual([`${shortAddr(C(2))} · 3d`, `${shortAddr(C(3))} · archived`, `${shortAddr(C(4))} · ?`]);
  });
  it('the network check: the ones that differ or could not be read, not the ones that match', () => {
    const w = item('chain_matches', { contracts: [mk(1), mk(2), mk(3)], chain: { [C(1)]: same, [C(2)]: { ...same, threshold: 3 } } }).which!;
    expect(w).toEqual([shortAddr(C(2)), shortAddr(C(3))]);
  });
  it('the code hash: the contracts without one', () => {
    expect(item('hash_recorded', { contracts: [mk(1), mk(2, { wasmHash: '' })] }).which).toEqual([shortAddr(C(2))]);
  });
  it('the drill: every live deal or shares contract without a fresh drill, and all of them when the log can not be read', () => {
    expect(item('drill_done', { contracts: [mk(1), mk(2)], drills: [] }).which).toEqual([shortAddr(C(1)), shortAddr(C(2))]);
    expect(item('drill_done', { contracts: [mk(1)], drills: null }).which).toEqual([shortAddr(C(1))]);
  });
  it('when everything is fine the list is empty', () => {
    expect(item('storage_alive', { contracts: [mk(1)], ttl: { [C(1)]: fact(90) } }).which).toEqual([]);
    expect(item('chain_matches', { contracts: [mk(1)], chain: { [C(1)]: same } }).which).toEqual([]);
  });
});

describe('the page shows them', () => {
  it('only on a red or orange item, with its label in both languages', () => {
    const p = read('components/admin/go-live-panel.tsx');
    expect(p).toContain("x.which && x.which.length > 0"); expect(p).toContain("t('which')");
    expect(/\p{Script=Arabic}/u.test((GOLIVE as Record<string, { ar: string; en: string }>).which.en)).toBe(false);
    expect((GOLIVE as Record<string, { ar: string; en: string }>).which.ar.length).toBeGreaterThan(2);
  });
});
