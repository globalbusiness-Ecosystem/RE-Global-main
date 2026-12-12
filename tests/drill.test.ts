import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { StrKey } from '@stellar/stellar-sdk';
import { FRESH_DAYS, MAX_DRILLS, MAX_NOTE, cleanDrills, cleanMinutes, cleanNote, drillAgeDays, drillState, lastDrill, type DrillEntry } from '@/lib/drill';
import { ITEMS, readiness, type ReadinessInput } from '@/lib/go-live';
import { catalog } from '@/lib/security-lab';
import { DRL, GOLIVE } from '@/lib/admin-panels-i18n';
import { groupOf } from '@/lib/admin-roles';
import type { DeployedContract } from '@/lib/deployed-contracts';

const read = (p: string) => readFileSync(p, 'utf8');
const A = StrKey.encodeContract(Buffer.alloc(32, 7));
const B = StrKey.encodeContract(Buffer.alloc(32, 8));
const NOW = Date.parse('2030-01-01T00:00:00.000Z');
const DAY = 86_400_000;
const at = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString();
const entry = (o: Partial<DrillEntry> = {}): DrillEntry => ({ contractId: A, by: 'owner', at: at(1), minutes: 12, note: '', ...o });
const contract = (id: string, kind: 'deal' | 'shares' = 'deal', o: Partial<DeployedContract> = {}): DeployedContract => ({ contractId: id, kind, network: 'pi-testnet', status: 'test', visibility: 'public', arbiters: [], threshold: 0, wasmHash: '', label: '', note: '', ...o });
const input = (o: Partial<ReadinessInput> = {}): ReadinessInput => ({ reportConfigured: false, report: null, audit: null, cat: catalog(), contracts: [], properties: [], links: {}, drills: [], chain: {}, ttl: {}, now: NOW, ...o });
const item = (o: Partial<ReadinessInput>) => readiness(input(o)).items.find((x) => x.id === 'drill_done')!;

describe('cleaning what is written and read', () => {
  it('a note loses control characters and is cut, minutes are whole numbers from 1 to a day', () => {
    expect(cleanNote('a' + String.fromCharCode(0) + 'b\nc  d')).toBe('a b c d');
    expect(cleanNote('x'.repeat(MAX_NOTE + 50)).length).toBe(MAX_NOTE); expect(cleanNote(5)).toBe('');
    expect(cleanMinutes('12')).toBe(12); expect(cleanMinutes(30)).toBe(30); expect(cleanMinutes('1440')).toBe(1440);
    for (const bad of ['', '0', '1441', '1.5', '-3', 'ab', null, undefined, 2.5, {}]) expect(cleanMinutes(bad), String(bad)).toBeNull();
  });
  it('the stored log keeps only well formed entries, newest last, and at most MAX_DRILLS', () => {
    const good = entry();
    const got = cleanDrills([good, { ...good, contractId: 'nope' }, { ...good, by: ' ' }, { ...good, at: 'not a date' }, null, 5, { ...good, minutes: 99999, note: 'ok' }]);
    expect(got.length).toBe(2); expect(got[1].minutes).toBeNull(); expect(got[1].note).toBe('ok');
    expect(cleanDrills('x')).toEqual([]);
    expect(cleanDrills(Array.from({ length: MAX_DRILLS + 7 }, (_, i) => entry({ at: at(i + 1) }))).length).toBe(MAX_DRILLS);
  });
});

describe('how old a drill is', () => {
  it('the newest drill of that contract counts, and other contracts do not', () => {
    const log = [entry({ at: at(40) }), entry({ at: at(3) }), entry({ contractId: B, at: at(0) })];
    expect(lastDrill(log, A)?.at).toBe(at(3)); expect(drillAgeDays(log, A, NOW)).toBe(3); expect(drillAgeDays(log, B, NOW)).toBe(0);
    expect(lastDrill(log, StrKey.encodeContract(Buffer.alloc(32, 9)))).toBeNull();
  });
  it('never, fresh up to the limit, and stale after it', () => {
    expect(drillState([], A, NOW)).toBe('never');
    expect(drillState([entry({ at: at(FRESH_DAYS) })], A, NOW)).toBe('fresh');
    expect(drillState([entry({ at: at(FRESH_DAYS + 1) })], A, NOW)).toBe('stale');
  });
});

describe('the go-live list', () => {
  it('has the drill item, and it is a blocker: without a recent drill the list is not ready', () => {
    expect(ITEMS).toContain('drill_done');
    expect(item({ contracts: [contract(A)], drills: [] }).state).toBe('bad');
    expect(readiness(input({ contracts: [contract(A)], drills: [] })).ready).toBe(false);
  });
  it('the drill item alone does not block when there is nothing to drill or every contract was practised', () => {
    const r = readiness(input({ contracts: [contract(A)], drills: [entry()] }));
    expect(r.items.find((x) => x.id === 'drill_done')!.state).toBe('ok');
    expect(r.items.filter((x) => x.state === 'bad').map((x) => x.id)).not.toContain('drill_done');
  });
  it('nothing to drill without a live deal or shares contract (a retired one does not count)', () => {
    expect(item({ contracts: [] }).state).toBe('na');
    expect(item({ contracts: [contract(A, 'deal', { status: 'retired' })] }).state).toBe('na');
  });
  it('ok only when every live contract has a fresh drill, and it says how many', () => {
    const cs = [contract(A), contract(B, 'shares')];
    expect(item({ contracts: cs, drills: [entry(), entry({ contractId: B })] })).toMatchObject({ state: 'ok', n: 2, of: 2 });
    expect(item({ contracts: cs, drills: [entry()] })).toMatchObject({ state: 'bad', n: 1, of: 2 });
    expect(item({ contracts: cs, drills: [entry({ at: at(FRESH_DAYS + 5) }), entry({ contractId: B })] })).toMatchObject({ state: 'bad', n: 1, of: 2 });
  });
  it('a log that could not be read blocks, it is never a pass', () => {
    expect(item({ contracts: [contract(A)], drills: null })).toMatchObject({ state: 'bad', n: 0, of: 1 });
  });
});

describe('the route and the screens', () => {
  it('the route is owner only, writes only to our own log, and sends nothing to the chain', () => {
    expect(groupOf('emergency-drill')).toBe('owner');
    const r = read('app/api/admin/emergency-drill/route.ts'); const s = read('lib/drill-server.ts');
    expect(r).toContain('isAdminRequest'); expect(r).toContain("logAdmin('drill.add'"); expect(r).not.toMatch(/export async function (PUT|DELETE)/);
    expect(r + s + read('components/admin/emergency-drill.tsx')).not.toMatch(/sendTransaction|signTransaction|Keypair|simulateTransaction/);
    expect(s).toContain("collection('settings').doc('emergencyDrills')");
  });
  it('the emergency tab shows the log of the chosen contract, and the go-live page reads it', () => {
    expect(read('components/admin/emergency-panel.tsx')).toContain('<EmergencyDrill contractId={rowId} onUnauthorized={onUnauthorized} />');
    expect(read('components/admin/go-live-panel.tsx')).toContain("'/api/admin/emergency-drill'");
  });
  it('every word has both languages, and the Arabic text never leaks into English', () => {
    for (const [k, w] of Object.entries(DRL)) { expect(w.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(w.en), k).toBe(false); }
    for (const k of ['i_drill_done', 'h_drill_done']) { const w = (GOLIVE as Record<string, { ar: string; en: string }>)[k]; expect(w, k).toBeTruthy(); expect(w.ar.length, k).toBeGreaterThan(3); expect(/\p{Script=Arabic}/u.test(w.en), k).toBe(false); }
  });
});
