import { describe, it, expect, vi, beforeEach } from 'vitest';

const { store, send, status } = vi.hoisted(() => ({ store: new Map<string, any>(), send: vi.fn(), status: vi.fn() }));
const ref = (id: string) => ({
  id,
  get: async () => ({ exists: store.has(id), data: () => store.get(id) }),
  set: async (v: any) => void store.set(id, { ...v }),
  update: async (v: any) => void store.set(id, { ...store.get(id), ...v }),
});
vi.mock('@/lib/firebase-admin', () => ({
  adminDb: {
    collection: () => ({ doc: ref }),
    runTransaction: async (fn: (tx: any) => unknown) => fn({ get: (r: any) => r.get(), set: (r: any, v: any) => r.set(v) }),
  },
}));
vi.mock('@/lib/admin-guard', () => ({ isAdminRequest: async () => true, adminWho: async () => ({ name: 'owner' }) }));
vi.mock('@/lib/admin-audit', () => ({ logAdmin: async () => {} }));
const ID = 'CBZCWZGZRX36OQXWL3QCH5XOON5EY5PPWEGMXINESZ37BXRLZK5WVC4D';
vi.mock('@/lib/deployed-contracts-server', () => ({ listDeployed: async () => [{ contractId: ID, kind: 'deal' }] }));
const HASH = 'a'.repeat(64);
vi.mock('@/lib/tx-inspect', async (o) => ({ ...(await o<object>()), inspectSigned: () => ({ ok: true, info: { hash: HASH, fn: 'fund', source: 'G', unsignedAuth: [] } }) }));
vi.mock('@/lib/tx-submit-server', () => ({ sendSigned: send, readStatus: status }));

import { POST } from '@/app/api/admin/tx-submit/route';

const press = async () => (await (await POST({ json: async () => ({ action: 'send', contractId: ID, xdr: 'x' }) } as never)).json()).result;

beforeEach(() => { store.clear(); send.mockReset(); status.mockReset(); });

describe('a transaction is recorded before it is sent and never written off wrongly', () => {
  it('the record exists while the network is being asked', async () => {
    send.mockImplementation(async () => { expect(store.get(HASH).status).toBe('PENDING'); return { status: 'PENDING', hash: HASH, error: '' }; });
    expect((await press()).sent).toBe(true);
    expect((await press()).reason).toBe('already_sent');
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('a lost answer leaves a record that can be sent again', async () => {
    send.mockResolvedValueOnce(null).mockResolvedValueOnce({ status: 'PENDING', hash: HASH, error: '' });
    expect((await press()).reason).toBe('unreachable');
    expect(store.get(HASH).status).toBe('TRY_AGAIN_LATER');
    expect((await press()).sent).toBe(true);
  });
  it('a refusal of a transaction that already succeeded is recorded as success', async () => {
    send.mockResolvedValue({ status: 'ERROR', hash: HASH, error: 'txBadSeq' });
    status.mockResolvedValue({ read: 'ok', status: 'SUCCESS', ledger: 7, error: '' });
    await press();
    expect(store.get(HASH)).toMatchObject({ status: 'SUCCESS', ledger: 7 });
  });
  it('a refusal the network knows nothing about stays a refusal', async () => {
    send.mockResolvedValue({ status: 'ERROR', hash: HASH, error: 'txBadAuth' });
    status.mockResolvedValue({ read: 'ok', status: 'NOT_FOUND', ledger: null, error: '' });
    expect((await press()).reason).toBe('ERROR');
    expect(store.get(HASH).status).toBe('ERROR');
  });
});
