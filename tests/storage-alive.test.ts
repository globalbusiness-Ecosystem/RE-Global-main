import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { StrKey } from '@stellar/stellar-sdk';
import { ITEMS, readiness, type ReadinessInput } from '@/lib/go-live';
import { ttlVerdict, type TtlFact } from '@/lib/ttl';
import { catalog } from '@/lib/security-lab';
import { GOLIVE } from '@/lib/admin-panels-i18n';
import type { DeployedContract } from '@/lib/deployed-contracts';

const read = (p: string) => readFileSync(p, 'utf8');
const C = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
const mk = (id: number, o: Partial<DeployedContract> = {}): DeployedContract => ({
  contractId: C(id), kind: 'deal', network: 'pi-testnet', status: 'candidate', visibility: 'public', arbiters: [], threshold: 0, wasmHash: '', label: '', note: '', ...o,
});
const fact = (inst: number | null, code: number | null, rd: TtlFact['read'] = 'ok'): TtlFact => ({
  read: rd,
  instance: inst === null ? null : { days: inst, level: inst <= 0 ? 'expired' : inst < 7 ? 'urgent' : inst < 30 ? 'soon' : 'ok' },
  code: code === null ? null : { days: code, level: code <= 0 ? 'expired' : code < 7 ? 'urgent' : code < 30 ? 'soon' : 'ok' },
});
const input = (contracts: DeployedContract[], ttl: Record<string, TtlFact | null>): ReadinessInput => ({ reportConfigured: false, report: null, audit: null, cat: catalog(), contracts, properties: [], links: {}, drills: [], chain: {}, ttl, now: 0 });
const item = (contracts: DeployedContract[], ttl: Record<string, TtlFact | null>) => readiness(input(contracts, ttl)).items.find((x) => x.id === 'storage_alive')!;

describe('one contract: is its storage going to be there', () => {
  it('ok when settings and code both have a month or more', () => { expect(ttlVerdict(fact(90, 90))).toBe('ok'); expect(ttlVerdict(fact(30, 30))).toBe('ok'); });
  it('soon (plan the renewal) when either has under a month, and bad when either has under a week or is over', () => {
    expect(ttlVerdict(fact(29, 90))).toBe('soon'); expect(ttlVerdict(fact(90, 20))).toBe('soon');
    expect(ttlVerdict(fact(6, 90))).toBe('bad'); expect(ttlVerdict(fact(90, 0))).toBe('bad'); expect(ttlVerdict(fact(0, 90))).toBe('bad');
  });
  it('archived (not found) is bad; a code we could not see does not hide the settings', () => {
    expect(ttlVerdict({ read: 'not_found', instance: null, code: null })).toBe('bad');
    expect(ttlVerdict(fact(90, null))).toBe('ok');
    expect(ttlVerdict(fact(3, null))).toBe('bad');
  });
  it('an unreadable network or a missing answer is unread, not ok', () => {
    expect(ttlVerdict(null)).toBe('unread'); expect(ttlVerdict(undefined)).toBe('unread'); expect(ttlVerdict({ read: 'unreachable', instance: null, code: null })).toBe('unread');
    expect(ttlVerdict({ read: 'ok', instance: null, code: null })).toBe('bad');
  });
});

describe('the go-live item', () => {
  it('is in the list and has nothing to check without a live deal or shares contract', () => {
    expect(ITEMS).toContain('storage_alive');
    expect(item([], {}).state).toBe('na');
    expect(item([mk(1, { kind: 'registry' }), mk(2, { status: 'retired' })], {}).state).toBe('na');
  });
  it('ok when every live deal and shares contract has storage for a month or more (private ones too: they hold money as well)', () => {
    expect(item([mk(1), mk(2, { kind: 'shares', visibility: 'private' })], { [C(1)]: fact(90, 90), [C(2)]: fact(60, 60) })).toMatchObject({ state: 'ok', n: 2, of: 2 });
  });
  it('blocks when one is about to run out or is archived', () => {
    expect(item([mk(1), mk(2)], { [C(1)]: fact(90, 90), [C(2)]: fact(3, 90) })).toMatchObject({ state: 'bad', n: 1, of: 2 });
    expect(item([mk(1)], { [C(1)]: { read: 'not_found', instance: null, code: null } }).state).toBe('bad');
    expect(readiness(input([mk(1)], { [C(1)]: fact(2, 2) })).items.filter((x) => x.state === 'bad').map((x) => x.id)).toContain('storage_alive');
  });
  it('warns (does not block) when under a month, or when the network could not be read', () => {
    expect(item([mk(1)], { [C(1)]: fact(20, 90) }).state).toBe('warn');
    expect(item([mk(1)], {}).state).toBe('warn');
    expect(item([mk(1)], { [C(1)]: null }).state).toBe('warn');
  });
  it('a contract that is bad wins over one that could not be read', () => {
    expect(item([mk(1), mk(2)], { [C(1)]: fact(1, 90) }).state).toBe('bad');
  });
});

describe('the page and the route', () => {
  it('the go-live page reads each contract through the read only GET, and waits for the answer', () => {
    const p = read('components/admin/go-live-panel.tsx');
    expect(p).toContain('`/api/admin/ttl?contractId=${c.contractId}`'); expect(p).toContain('ttl !== undefined');
    expect(p).not.toMatch(/method:\s*'(POST|PUT|DELETE)'/);
  });
  it('the route answers both ways behind the same owner only check and still changes nothing', () => {
    const r = read('app/api/admin/ttl/route.ts');
    expect((r.match(/isAdminRequest\(req\)/g) ?? []).length).toBe(2);
    expect(r).toContain("searchParams.get('contractId')"); expect(r).not.toMatch(/export async function (PUT|DELETE)/);
    expect(r).not.toMatch(/sendTransaction|signTransaction|Keypair/);
  });
  it('has its name and hint in both languages', () => {
    for (const k of ['i_storage_alive', 'h_storage_alive']) {
      const w = (GOLIVE as Record<string, { ar: string; en: string }>)[k];
      expect(w, k).toBeTruthy(); expect(w.ar.length, k).toBeGreaterThan(3); expect(/\p{Script=Arabic}/u.test(w.en), k).toBe(false);
    }
  });
});
