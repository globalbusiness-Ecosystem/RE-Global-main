import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dealRecord, dealsCsv, recordFilename, recordJson, totalsOf, MAX_DEALS, type ContractRecord } from '@/lib/contract-record';
import { CREC } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const A = 'GCK5NPM2EJIVHGJAO5GOMZEVULHCPCPMVNB3PFTHGD4SJ4TXXHWTRDLA';
const FEE = 'GC3KBEONTJ63ZJZI6HK7DFCHZQS3H5JJIBCUA3XCNDDXQSTI6XGPLDNU';
const TOKEN = 'CBZCWZGZRX36OQXWL3QCH5XOON5EY5PPWEGMXINESZ37BXRLZK5WVC4D';
// A deal as scValToNative gives it: enums are one-item lists, i128 are bigint, u32 and u64 may be number or bigint.
const native = (state: string, price: number) => ({
  buyer: A, token: TOKEN, fee_to: FEE, fee_bps: 100, price: BigInt(price), deadline: BigInt(1798154646), disputed_at: 0, remainder: 0,
  payees: [{ addr: A, bps: 10000 }],
  milestones: [{ amount: BigInt(price), buyer_ok: true, lead_ok: false, state: ['Open'] }],
  state: [state],
});

describe('a deal as plain, saveable data', () => {
  it('turns the contract\'s values into text and numbers (nothing a JSON file cannot hold)', () => {
    const d = dealRecord('2', native('Funded', 10000000));
    expect(d).toEqual({ id: '2', state: 'Funded', buyer: A, token: TOKEN, feeTo: FEE, feeBps: 100, price: '10000000', deadline: 1798154646, disputedAt: 0, remainder: 0, payees: [{ addr: A, bps: 10000 }], milestones: [{ amount: '10000000', state: 'Open', buyerOk: true, leadOk: false }] });
    expect(() => JSON.stringify(d)).not.toThrow();
  });
  it('refuses what is not a deal', () => {
    for (const x of [null, 'x', {}, { state: ['Funded'] }, { state: [], payees: [], milestones: [] }, { state: ['Funded'], payees: {}, milestones: [] }]) expect(dealRecord('1', x)).toBeNull();
  });
});

describe('the numbers on top of a record', () => {
  const deals = [dealRecord('1', native('Resolved', 10000000)), dealRecord('2', native('Completed', 10000000)), dealRecord('3', native('Funded', 30000000)), dealRecord('4', native('Disputed', 5000000)), dealRecord('5', native('Created', 7000000))].filter((d) => d !== null) as NonNullable<ReturnType<typeof dealRecord>>[];
  it('counts the deals, the open ones and each state; only funded and disputed hold money', () => {
    expect(totalsOf(deals)).toEqual({ count: 5, open: 3, byState: { Resolved: 1, Completed: 1, Funded: 1, Disputed: 1, Created: 1 }, lockedAmount: '35000000' });
    expect(totalsOf([])).toEqual({ count: 0, open: 0, byState: {}, lockedAmount: '0' });
  });
});

describe('the files', () => {
  const deals = [dealRecord('1', native('Funded', 10000000))!];
  it('names the file by the contract and the moment', () => {
    expect(recordFilename('CAXT2LKOPSM3XJMSIQVABVHRQ4HTPRQH342IJWF44MD4WWNXZGYOVMK5', '2026-12-18T21:31:05.123Z')).toBe('contract-CAXT-OVMK5-20261218-2131');
  });
  it('writes the deals as CSV, one row each, parties and milestones in one cell', () => {
    const csv = dealsCsv(deals).split('\r\n');
    expect(csv[0]).toBe('deal,state,buyer,token,fee_to,fee_bps,price,deadline,disputed_at,payees,milestones');
    expect(csv[1]).toBe(`1,Funded,${A},${TOKEN},${FEE},100,10000000,1798154646,0,${A}:10000,10000000:Open:buyer_ok:-`);
  });
  it('a cell that starts like a formula is neutralised (CSV injection)', () => {
    const evil = { ...deals[0], buyer: '=HYPERLINK("http://x")' };
    expect(dealsCsv([evil]).split('\r\n')[1]).toContain(`"'=HYPERLINK(""http://x"")"`);
  });
  it('the JSON of a record reads back to the same record', () => {
    const rec: ContractRecord = { version: 1, savedAt: '2026-12-18T21:31:05.123Z', network: 'pi-testnet', contract: { contractId: 'C', kind: 'deal', status: 'test', visibility: 'private', label: '', note: '', wasmHash: '', arbiters: [], threshold: 2 }, chain: { read: 'ok', arbiters: [A], threshold: 2, waitingChange: false, wasmHash: null, instanceLiveUntil: 5, codeLiveUntil: 6, latestLedger: 4 }, tokens: [], deals, dealsRead: 'ok', dealsTruncated: false, totals: totalsOf(deals) };
    expect(JSON.parse(recordJson(rec))).toEqual(rec);
  });
});

describe('it only reads the network and saves to our own database', () => {
  it('the server reads in bulk, up to 200 deals, and never signs or sends', () => {
    const s = read('lib/contract-record-server.ts');
    expect(MAX_DEALS).toBe(200);
    for (const x of ['getLedgerEntries', 'readSettings', 'readTtl', 'readTokenInfo', 'MAX_DEALS']) expect(s, x).toContain(x);
    expect(s).not.toMatch(/Keypair|secret|\.sign\(|sendTransaction|simulateTransaction/i);
  });
  it('the route is guarded, validates the id, bounds the size, logs the save, and never touches the chain', () => {
    const r = read('app/api/admin/contract-record/route.ts');
    for (const x of ['isAdminRequest', 'isContractId', 'MAX_JSON', "logAdmin('contractrecord.save'", 'Not a listed contract']) expect(r, x).toContain(x);
    expect(r).not.toMatch(/secret|sendTransaction|\.sign\(/i);
  });
  it('the card downloads from what it fetched, and every text it uses exists in both languages', () => {
    const c = read('components/admin/contract-record-card.tsx');
    expect(c).not.toMatch(/stellar-sdk|secret|signTransaction/i);
    expect(c).toContain('dealsCsv(rec.deals)'); expect(c).toContain('recordJson(rec)');
    for (const m of c.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in CREC, m[1]).toBe(true);
    for (const [k, v] of Object.entries(CREC)) { expect(v.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(v.en), k).toBe(false); }
  });
  it('the contract page of the escrow tab shows the card', () => {
    expect(read('components/admin/lab-contract-pages.tsx')).toContain('<ContractRecordCard contractId={contractId}');
  });
});
