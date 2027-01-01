import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Keypair, StrKey } from '@stellar/stellar-sdk';

const m = vi.hoisted(() => ({ code: vi.fn(), settings: vi.fn(), add: vi.fn(), vis: vi.fn(), lab: vi.fn(), rows: [] as any[] }));
vi.mock('@/lib/chain-wasm-server', () => ({ readWasmHash: m.code }));
vi.mock('@/lib/settings-server', () => ({ readSettings: m.settings }));
vi.mock('@/lib/admin-guard', () => ({ isAdminRequest: async () => true, adminWho: async () => ({ name: 'owner' }) }));
vi.mock('@/lib/admin-audit', () => ({ logAdmin: async () => {} }));
vi.mock('@/lib/ttl-server', () => ({ readTtl: async () => null }));
vi.mock('@/lib/security-lab-server', () => ({ getLabState: m.lab }));
vi.mock('@/lib/deployed-contracts-server', () => ({ addDeployed: m.add, listDeployed: async () => m.rows, setDeployedVisibility: m.vis, setDeployedStatus: vi.fn(), setDeployedArbiters: vi.fn(), setDeployedHash: vi.fn() }));

import { POST } from '@/app/api/admin/deployed-contracts/route';

const ID = StrKey.encodeContract(Buffer.alloc(32, 7));
const keys = [1, 2, 3].map((n) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, n)).publicKey());
const HASH = 'a'.repeat(64);
const send = async (body: unknown) => { const r = await POST({ json: async () => body } as never); return { status: r.status, body: await r.json() }; };
const entry = (more: Record<string, unknown> = {}) => ({ contractId: ID, kind: 'deal', network: 'pi-testnet', status: 'candidate', ...more });
const live = (over: Record<string, unknown> = {}) => ({ read: 'ok', settings: { arbiters: keys, threshold: 2, queued: null, ...over } });

beforeEach(() => {
  m.rows = [];
  m.code.mockReset().mockResolvedValue({ ok: true, hash: HASH });
  m.settings.mockReset().mockResolvedValue(live());
  m.add.mockReset().mockResolvedValue(true);
  m.vis.mockReset().mockResolvedValue(true);
  m.lab.mockReset().mockResolvedValue({ report: null });
});

describe('adding a contract', () => {
  it('records what the network says and ignores what was typed', async () => {
    const other = Keypair.random().publicKey();
    const r = await send({ action: 'add', entry: entry({ wasmHash: 'f'.repeat(64), arbiters: [other], threshold: 1, visibility: 'public' }) });
    expect(r.status).toBe(200);
    expect(m.add.mock.calls[0][0]).toMatchObject({ wasmHash: HASH, arbiters: keys, threshold: 2, visibility: 'private' });
  });
  it('adds nothing when the network cannot confirm it', async () => {
    for (const [code, settings, status] of [
      [{ ok: false, reason: 'unreachable' }, live(), 502],
      [{ ok: false, reason: 'not_found' }, live(), 422],
      [{ ok: true, hash: HASH }, { read: 'unreachable', settings: null }, 502],
      [{ ok: true, hash: HASH }, live({ arbiters: null }), 422],
    ] as const) {
      m.code.mockResolvedValue(code); m.settings.mockResolvedValue(settings);
      expect((await send({ action: 'add', entry: entry() })).status).toBe(status);
    }
    expect(m.add).not.toHaveBeenCalled();
  });
  it('refuses code the lab tested as another kind', async () => {
    m.lab.mockResolvedValue({ report: { wasm: { escrow: 'b'.repeat(64), shares: HASH, deal: 'c'.repeat(64) } } });
    expect((await send({ action: 'add', entry: entry() })).status).toBe(422);
    expect(m.add).not.toHaveBeenCalled();
  });
});

describe('publishing compares the row with the network', () => {
  const row = (more: Record<string, unknown> = {}) => [{ contractId: ID, kind: 'deal', status: 'candidate', wasmHash: HASH, arbiters: keys, threshold: 2, ...more }];
  const publish = () => send({ action: 'visibility', contractId: ID, visibility: 'public' });
  it('publishes a row that matches', async () => {
    m.rows = row();
    expect((await publish()).status).toBe(200);
  });
  it('refuses other arbiters, another quorum, other code or a waiting change', async () => {
    m.rows = row();
    for (const over of [{ arbiters: [keys[0], keys[1], Keypair.random().publicKey()] }, { threshold: 3 }, { queued: { arbiters: keys, threshold: 2, eta: 1 } }]) {
      m.settings.mockResolvedValue(live(over));
      expect((await publish()).status, JSON.stringify(over)).toBe(409);
    }
    m.settings.mockResolvedValue(live()); m.code.mockResolvedValue({ ok: true, hash: 'd'.repeat(64) });
    expect((await publish()).status).toBe(409);
    expect(m.vis).not.toHaveBeenCalled();
  });
});
