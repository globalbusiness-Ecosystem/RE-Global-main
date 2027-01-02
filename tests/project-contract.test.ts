import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { Account, Keypair, Networks, Operation, TransactionBuilder, scValToNative } from '@stellar/stellar-sdk';
import { MAX_BATCH, MAX_SHARES, MAX_CODE_LEN, chainPrice, projectErrorName, readWasm, saleState, termsOf, unitState, type ChainUnit } from '@/lib/project-contract';

const db = vi.hoisted(() => {
  const data = new Map<string, Record<string, unknown>>();
  const doc = (path: string) => ({
    get: async () => ({ data: () => data.get(path), exists: data.has(path) }),
    set: async (v: Record<string, unknown>) => { data.set(path, v); },
    update: async (v: Record<string, unknown>) => { data.set(path, { ...data.get(path), ...v }); },
    delete: async () => { data.delete(path); },
  });
  return { data, adminDb: { collection: (c: string) => ({ doc: (id: string) => doc(`${c}/${id}`) }) } };
});
const net = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase-admin', () => ({ adminDb: db.adminDb }));
vi.mock('@stellar/stellar-sdk', async (original) => {
  const sdk = await original<typeof import('@stellar/stellar-sdk')>();
  return { ...sdk, rpc: { ...sdk.rpc, Server: class { sendTransaction = net.send; } } };
});

import { sendAction, termsScVal } from '@/lib/project-contract-server';

const listing = { unitCode: 'MALL-F1-U002', unitNumber: 2, floor: 1, price: 125000.5, currency: 'usd', type: 'sale' };
const chain: ChainUnit = { number: 2, floor: 1, price: '1250005000000', currency: 'USD', shares: 1, sold: 0, held: false, paused: false };

describe('a unit on chain', () => {
  it('keeps its price exactly, with seven decimals', () => {
    expect(chainPrice(125000.5)).toBe('1250005000000');
    expect(chainPrice('0.0000001')).toBe('1');
    for (const bad of [0, -1, 'x', 1e-9, 1e19]) expect(chainPrice(bad), String(bad)).toBeNull();
    expect(termsOf(listing)).toEqual({ unitId: 'MALL-F1-U002', number: 2, floor: 1, price: '1250005000000', currency: 'USD', shares: 1 });
  });
  it('takes its shares only when tokenized, and refuses what the contract would refuse', () => {
    expect(termsOf({ ...listing, type: 'tokenized', totalShares: 100 })?.shares).toBe(100);
    expect(termsOf({ ...listing, totalShares: 100 })?.shares).toBe(1);
    expect(termsOf({ ...listing, type: 'tokenized' })).toBeNull();
    expect(termsOf({ ...listing, unitCode: 'A'.repeat(MAX_CODE_LEN + 1) })).toBeNull();
    expect(termsOf({ ...listing, price: 0 })).toBeNull();
  });
  it('is compared field by field, and one with sales or a reservation cannot be rewritten', () => {
    const t = termsOf(listing);
    expect(unitState(t, undefined)).toBe('missing');
    expect(unitState(t, chain)).toBe('same');
    expect(unitState(t, { ...chain, currency: 'PI' })).toBe('changed');
    expect(unitState(t, { ...chain, price: '1', sold: 1 })).toBe('locked');
    expect(unitState(t, { ...chain, price: '1', held: true })).toBe('locked');
    expect(unitState(null, chain)).toBe('invalid');
  });
  it('is encoded as the contract struct: symbol keys in alphabetical order', () => {
    const v = termsScVal(termsOf(listing)!);
    expect(v.map()!.map((e) => e.key().sym().toString())).toEqual(['currency', 'floor', 'number', 'price', 'shares', 'unit_id']);
    expect(scValToNative(v)).toMatchObject({ unit_id: 'MALL-F1-U002', price: BigInt('1250005000000'), shares: 1 });
  });
  it('uses the same limits and error numbers as the contract', () => {
    const src = readFileSync('contracts/project/src/lib.rs', 'utf8');
    expect(src).toContain(`MAX_BATCH: u32 = ${MAX_BATCH};`);
    expect(src).toContain(`MAX_CODE_LEN: u32 = ${MAX_CODE_LEN};`);
    expect(MAX_SHARES).toBe(1_000_000);
    for (const m of src.match(/pub enum Error \{([^}]*)\}/)![1].matchAll(/(\w+) = (\d+),/g)) expect(projectErrorName(`Error(Contract, #${m[2]})`)).toBe(m[1]);
  });
});

describe('a purchase', () => {
  const live = { unitId: 'MALL-F1-U002', count: 1, void: false };
  it('waits until the chain has it, whatever happened to earlier transactions', () => {
    expect(saleState('confirmed', undefined)).toBe('pending');
    expect(saleState('confirmed', live)).toBe('recorded');
  });
  it('is voided after a cancellation, and one never owned is left alone', () => {
    expect(saleState('cancelled', live)).toBe('to_void');
    expect(saleState('cancelled', { ...live, void: true })).toBe('voided');
    expect(saleState('cancelled', undefined)).toBeNull();
    expect(saleState('review', undefined)).toBeNull();
  });
  it('never slows or breaks the payment itself', () => {
    for (const f of ['lib/purchase-record.ts', 'app/api/payments/approve/route.ts', 'app/api/payments/complete/route.ts', 'app/api/contracts/sign/route.ts']) {
      expect(readFileSync(f, 'utf8'), f).not.toContain('project-contract');
    }
  });
});

describe('the contract file', () => {
  it('must be wasm and small', () => {
    const b64 = (b: number[]) => Buffer.from(b).toString('base64');
    expect(readWasm(b64([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 0]))).not.toBeNull();
    expect(readWasm(b64([1, 2, 3, 4, 5, 6, 7, 8, 9]))).toBeNull();
    expect(readWasm(b64(new Array(70_000).fill(0)))).toBeNull();
    expect(readWasm('not base64!')).toBeNull();
  });
});

describe('what is sent to the network', () => {
  const admin = Keypair.random();
  const build = (name: string) => new TransactionBuilder(new Account(admin.publicKey(), '1'), { fee: '100', networkPassphrase: 'Pi Testnet' })
    .addOperation(Operation.manageData({ name, value: 'x' })).setTimeout(600).build();
  beforeEach(() => { db.data.clear(); net.send.mockReset().mockResolvedValue({ status: 'PENDING' }); });
  const remember = (hash: Buffer) => db.data.set(`project_contract_txs/${hash.toString('hex')}`, { source: admin.publicKey(), op: 'pause', projectId: 'p1', status: 'BUILT' });

  it('is only a transaction this server built, signed by its source', async () => {
    const built = build('built');
    remember(built.hash());
    const other = build('other');
    other.sign(admin);
    expect(await sendAction(other.toXDR())).toEqual({ ok: false, error: 'unknown_tx' });
    expect(await sendAction('garbage')).toEqual({ ok: false, error: 'unknown_tx' });
    expect(await sendAction(built.toXDR())).toEqual({ ok: false, error: 'bad_signature' });
    const forged = TransactionBuilder.fromXDR(built.toXDR(), 'Pi Testnet');
    forged.sign(Keypair.random());
    expect(await sendAction(forged.toXDR())).toEqual({ ok: false, error: 'bad_signature' });
    expect(net.send).not.toHaveBeenCalled();
    built.sign(admin);
    expect(await sendAction(built.toXDR())).toMatchObject({ ok: true, status: 'PENDING', projectId: 'p1' });
    expect(net.send).toHaveBeenCalledTimes(1);
  });
  it('is never built for another network', async () => {
    const built = build('built');
    remember(built.hash());
    const elsewhere = TransactionBuilder.fromXDR(built.toXDR(), Networks.PUBLIC);
    elsewhere.sign(admin);
    expect(await sendAction(elsewhere.toXDR())).toEqual({ ok: false, error: 'bad_signature' });
  });
});

describe('the server holds no key', () => {
  it('neither the route nor the server code signs or reads a secret', () => {
    for (const f of ['lib/project-contract-server.ts', 'app/api/admin/project-contract/route.ts', 'components/admin/project-contracts-panel.tsx']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/fromSecret|SECRET|\.sign\(/);
    }
  });
});
