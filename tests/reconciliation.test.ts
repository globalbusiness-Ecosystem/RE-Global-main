import { describe, it, expect, vi, beforeEach } from 'vitest';

type Doc = Record<string, unknown>;
const h = vi.hoisted(() => ({
  txs: new Map<string, Record<string, unknown>>(), report: null as Record<string, unknown> | null,
  ties: [] as Record<string, unknown>[], refs: [] as Record<string, unknown>[],
  status: new Map<string, unknown>(), deals: new Map<string, unknown>(),
}));
vi.mock('@/lib/firebase-admin', () => ({
  adminDb: {
    collection: (name: string) => name === 'tx_submissions'
      ? { where: () => ({ limit: () => ({ get: async () => ({ docs: [...h.txs.values()].filter((d) => d.status === 'PENDING' || d.status === 'TRY_AGAIN_LATER').map((d) => ({ data: () => ({ ...d }), ref: { update: async (u: Doc) => { Object.assign(d, u); } } })) }) }) }) }
      : { doc: () => ({ get: async () => ({ exists: !!h.report, data: () => h.report }), set: async (v: Doc) => { h.report = structuredClone(v); } }) },
  },
}));
vi.mock('@/lib/deal-reconcile-server', () => ({ loadTies: async () => ({ ties: h.ties, refs: h.refs }), readDeal: async (_c: string, id: string) => h.deals.get(id) ?? { read: 'unreachable', snapshot: null } }));
vi.mock('@/lib/tx-submit-server', () => ({ readStatus: async (hash: string) => h.status.get(hash) ?? { read: 'unreachable', status: 'NOT_FOUND', ledger: null, error: '' } }));

import { runReconciliation } from '@/lib/reconciliation-server';
import { ALERT_FOR_MS, problemsOf } from '@/lib/reconciliation';
import { buildAttention } from '@/lib/attention-rules';
import { ALERTS, fill, RECON } from '@/lib/admin-panels-i18n';

const NOW = Date.parse('2027-01-01T12:00:00Z');
const sent = (hash: string, ageMin: number) => h.txs.set(hash, { hash, fn: 'release', contractId: 'C1', at: new Date(NOW - ageMin * 60_000).toISOString(), status: 'PENDING', ledger: null, error: '' });
const answer = (status: string, error = '') => ({ read: 'ok', status, ledger: status === 'NOT_FOUND' ? null : 7, error });
const snap = (state: string) => ({ read: 'found', snapshot: { state, price: BigInt(1), deadline: NOW, disputedAt: 0, payees: 1, feeBps: 0, milestones: [] } });
const tie = (n: string) => {
  h.ties.push({ platformId: `p${n}`, contractId: 'C1', dealId: n, propertyTitle: `T${n}`, status: 'completed' });
  h.refs.push({ id: `C1_${n}`, platformContractId: `p${n}`, contractId: 'C1', dealId: n });
};

beforeEach(() => { h.txs.clear(); h.report = null; h.ties = []; h.refs = []; h.status.clear(); h.deals.clear(); });

describe('the comparison with the network', () => {
  it('records only a final answer of the network on a sent transaction', async () => {
    sent('done', 60); sent('lost', 60); sent('bad', 60); sent('new', 1); sent('dark', 60);
    h.status.set('done', answer('SUCCESS')); h.status.set('bad', answer('FAILED', 'txFailed')); h.status.set('lost', answer('NOT_FOUND')); h.status.set('new', answer('NOT_FOUND'));
    const r = await runReconciliation(NOW);
    expect([h.txs.get('done')!.status, h.txs.get('bad')!.status, h.txs.get('lost')!.status, h.txs.get('dark')!.status]).toEqual(['SUCCESS', 'FAILED', 'PENDING', 'PENDING']);
    expect(r.settled).toBe(2);
    expect(r.failed.map((x) => x.hash)).toEqual(['bad']);
    expect(r.stale.map((x) => x.hash).sort()).toEqual(['dark', 'lost']);
    expect((await runReconciliation(NOW)).failed.map((x) => x.hash)).toEqual(['bad']);
    expect(problemsOf(r, NOW + ALERT_FOR_MS)).toMatchObject({ stale: 0, failed: 0 });
  });
  it('reports a deal whose money went back while the contract still stands', async () => {
    tie('1'); tie('2'); tie('3');
    h.deals.set('1', snap('Refunded')); h.deals.set('2', snap('Completed')); h.deals.set('3', { read: 'not_found', snapshot: null });
    const r = await runReconciliation(NOW);
    const of = (id: string) => r.deals.find((d) => d.dealId === id)!.findings;
    expect(of('1')).toEqual(['refunded_but_completed']);
    expect(of('2')).toEqual([]);
    expect(of('3')).toEqual(['not_on_chain']);
    expect(problemsOf(r, NOW)).toMatchObject({ deals: 2, dealsBad: 1 });
  });
  it('a silent network never clears a difference found before', async () => {
    tie('1'); h.deals.set('1', snap('Refunded'));
    await runReconciliation(NOW);
    h.deals.clear();
    const row = (await runReconciliation(NOW + 1000)).deals[0];
    expect(row.findings).toEqual(['refunded_but_completed', 'unreachable']);
    expect(row.checkedMs).toBe(NOW);
  });
  it('a run out of time changes nothing and says the deals were not read', async () => {
    tie('1'); sent('done', 60); h.status.set('done', answer('SUCCESS')); h.deals.set('1', snap('Completed'));
    const r = await runReconciliation(NOW, 0);
    expect(h.txs.get('done')!.status).toBe('PENDING');
    expect(r.deals[0].checkedMs).toBe(0);
  });
  it('alerts the owner, in the same words on the screen and in the e-mail', () => {
    const items = buildAttention({ env: { PI_API_KEY: true, PI_ISSUER_SECRET_KEY: true, PI_ISSUER_PUBLIC_KEY: true, ADMIN_SESSION_SECRET: true }, usdProperties: 0, piRateSet: true, pendingPayouts: { count: 0, amount: 0 }, review: { bookings: 0, holdings: 0, transfers: 0 }, reconcile: { deals: 2, dealsBad: 1, stale: 1, failed: 3 } });
    expect(items.map((i) => [i.id, i.level])).toEqual([['reconcile-deals', 'bad'], ['reconcile-tx', 'warn']]);
    for (const it of items) expect(fill(ALERTS[`a_${it.id}` as keyof typeof ALERTS].ar, it.vars)).toBe(it.text);
    for (const k of ['f_refunded_but_completed', 'f_split_but_completed']) expect(RECON).toHaveProperty(k);
  });
});
