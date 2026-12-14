import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { scValToNative, xdr } from '@stellar/stellar-sdk';
import { CHAIN_DEAL_LABELS, CHAIN_DEAL_LANGS, dl } from '@/lib/chain-deal-labels';
import { DEAL_STATES, MILESTONE_STATES, dealRows, fmtPercent, fmtTime, fmtUnits, shortAddr, viewDeal } from '@/lib/chain-deal-view';

const read = (p: string) => readFileSync(p, 'utf8');
const G = 'G' + 'A'.repeat(55);
const T = 'C' + 'B'.repeat(55);
// The deal exactly as the chain gives it (what the stellar CLI printed for deal 2 of the old contract), with the SDK's number types.
const done = { buyer: G, deadline: BigInt('1797287901'), disputed_at: BigInt(0), fee_bps: 100, fee_to: G, milestones: [{ amount: BigInt(1000000), buyer_ok: true, lead_ok: true, state: ['Released'] }], payees: [{ addr: G, bps: 10000 }], price: BigInt(1000000), remainder: 0, state: ['Completed'], token: T };
const hasArabic = (s: string) => /\p{Script=Arabic}/u.test(s);

describe('reading a deal from the network for the public page', () => {
  it('turns a completed deal into a view', () => {
    const v = viewDeal(done)!;
    expect(v.state).toBe('Completed'); expect(v.price).toBe(BigInt(1000000)); expect(v.feeBps).toBe(100);
    expect(v.milestones).toEqual([{ amount: BigInt(1000000), state: 'Released' }]);
    expect(v.payees).toEqual([{ addr: G, bps: 10000 }]);
  });
  it('accepts numbers given as text, and a bare symbol for a state', () => {
    const v = viewDeal({ ...done, price: '1000000', deadline: '1797287901', fee_bps: '100', state: 'Funded', milestones: [{ amount: '1000000', state: 'Open' }] })!;
    expect(v.state).toBe('Funded'); expect(v.milestones[0].state).toBe('Open');
  });
  it('decodes the real chain format (a map of fields, a vector for each state)', () => {
    const sym = (n: string) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(n)]);
    const e = (k: string, v: xdr.ScVal) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: v });
    const u64 = (n: string) => xdr.ScVal.scvU64(xdr.Uint64.fromString(n));
    const i128 = (n: bigint) => xdr.ScVal.scvI128(new xdr.Int128Parts({ hi: xdr.Int64.fromString('0'), lo: xdr.Uint64.fromString(n.toString()) }));
    const addr = (a: string) => xdr.ScVal.scvSymbol(a);
    const ms = xdr.ScVal.scvMap([e('amount', i128(BigInt(1000000))), e('buyer_ok', xdr.ScVal.scvBool(true)), e('lead_ok', xdr.ScVal.scvBool(true)), e('state', sym('Released'))]);
    const py = xdr.ScVal.scvMap([e('addr', addr(G)), e('bps', xdr.ScVal.scvU32(10000))]);
    const deal = xdr.ScVal.scvMap([e('buyer', addr(G)), e('deadline', u64('1797287901')), e('disputed_at', u64('0')), e('fee_bps', xdr.ScVal.scvU32(100)), e('fee_to', addr(G)), e('milestones', xdr.ScVal.scvVec([ms])), e('payees', xdr.ScVal.scvVec([py])), e('price', i128(BigInt(1000000))), e('remainder', xdr.ScVal.scvU32(0)), e('state', sym('Completed')), e('token', addr(T))]);
    const v = viewDeal(scValToNative(deal))!;
    expect(v.state).toBe('Completed'); expect(fmtUnits(v.price)).toBe('0.1'); expect(v.milestones[0].state).toBe('Released');
  });
  it('rejects anything that is not what the contract writes', () => {
    expect(viewDeal(null)).toBeNull(); expect(viewDeal('x')).toBeNull(); expect(viewDeal({})).toBeNull();
    expect(viewDeal({ ...done, state: ['Weird'] })).toBeNull();
    expect(viewDeal({ ...done, milestones: [{ amount: 'x', state: ['Open'] }] })).toBeNull();
    expect(viewDeal({ ...done, payees: [{ addr: 1, bps: 1 }] })).toBeNull();
    expect(viewDeal({ ...done, token: undefined })).toBeNull();
  });
  it('knows every state the contract has', () => {
    const src = read('contracts/deal/src/lib.rs');
    const names = (en: string) => (src.match(new RegExp(`pub enum ${en} \\{([^}]*)\\}`))![1].match(/[A-Z][A-Za-z]+/g) ?? []);
    expect([...DEAL_STATES]).toEqual(names('State')); expect([...MILESTONE_STATES]).toEqual(names('MState'));
  });
});

describe('the numbers and the rows', () => {
  it('prints amounts exactly, without floating point', () => {
    expect(fmtUnits(BigInt(1000000))).toBe('0.1'); expect(fmtUnits(BigInt(12345678))).toBe('1.2345678'); expect(fmtUnits(BigInt(0))).toBe('0');
    expect(fmtUnits(BigInt('10000000000000000000000'))).toBe('1000000000000000'); expect(fmtUnits(BigInt(-5))).toBe('-0.0000005');
    expect(fmtPercent(100)).toBe('1%'); expect(fmtPercent(10000)).toBe('100%'); expect(fmtPercent(250)).toBe('2.5%');
  });
  it('prints the time in UTC and a dash for none', () => {
    expect(fmtTime(BigInt(1797287901))).toBe('2026-12-14 22:38 UTC'); expect(fmtTime(BigInt(0))).toBe('—');
  });
  it('shortens addresses', () => { expect(shortAddr(G)).toBe('GAAA…AAAA'); expect(shortAddr('GAB')).toBe('GAB'); });
  it('lists the state, amount, token, fee, deadline, each stage and each payee, in the chosen language', () => {
    const v = viewDeal(done)!;
    const en = dealRows(v, 'en');
    expect(en.map((r) => r.label)).toEqual(['Deal status', 'Amount', 'Token', 'Service fee', 'Deadline', 'Stages 1', 'Receives']);
    expect(en[0].value).toBe('Completed'); expect(en[1].value).toBe('0.1'); expect(en[5].value).toBe('0.1 · Paid out'); expect(en[6].value).toBe('GAAA…AAAA · 100%');
    const ar = dealRows(v, 'ar'); expect(ar[0].value).toBe('مكتملة'); expect(ar[0].ltr).toBe(false); expect(ar[1].ltr).toBe(true);
  });
});

describe('the words, in all 7 languages', () => {
  it('every label is filled in every language', () => {
    for (const k of Object.keys(CHAIN_DEAL_LABELS) as (keyof typeof CHAIN_DEAL_LABELS)[]) for (const l of CHAIN_DEAL_LANGS) expect(dl(k, l).trim().length, `${k}/${l}`).toBeGreaterThan(1);
    expect(dl('dealState', 'xx')).toBe('Deal status');
  });
  it('has a word for every state and every stage state', () => {
    for (const s of DEAL_STATES) expect(CHAIN_DEAL_LABELS[`st_${s}` as keyof typeof CHAIN_DEAL_LABELS]).toBeTruthy();
    for (const s of MILESTONE_STATES) expect(CHAIN_DEAL_LABELS[`ms_${s}` as keyof typeof CHAIN_DEAL_LABELS]).toBeTruthy();
  });
  it('is translated: Arabic is Arabic and other languages differ from English', () => {
    for (const k of Object.keys(CHAIN_DEAL_LABELS) as (keyof typeof CHAIN_DEAL_LABELS)[]) {
      expect(hasArabic(dl(k, 'ar')), k).toBe(true); expect(hasArabic(dl(k, 'ur')), k).toBe(true);
      expect(hasArabic(dl(k, 'en')), k).toBe(false);
    }
    expect(dl('dealState', 'fr')).not.toBe(dl('dealState', 'en'));
  });
});

describe('the public page and the reader', () => {
  const page = read('app/verify/chain/[contractId]/page.tsx'); const server = read('lib/chain-deal-server.ts');
  it('reads the deal only when the link names one, and shows a message instead of failing', () => {
    expect(page).toContain("dealId ? await readDeal(info.contractId, dealId) : null");
    expect(page).toContain("dl('dealMissing', lang)"); expect(page).toContain("dl('dealUnreadable', lang)");
  });
  it('the reader only reads: no key, no signing, no sending', () => {
    expect(server).toContain("import 'server-only'");
    expect(server).not.toMatch(/Keypair|sendTransaction|\.sign\(|process\.env|SECRET/);
  });
});
