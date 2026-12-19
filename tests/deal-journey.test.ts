import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { journeyOf, DISPUTE_EXPIRY_SECS, type Why } from '@/lib/deal-journey';
import type { DealRecord } from '@/lib/contract-record';
import { JRN } from '@/lib/admin-panels-i18n';
import { STEPS } from '@/lib/tx-steps';
import { PREFILL_EVENT } from '@/lib/tx-prefill';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const B = 'GA5XD4MINYVVLGCNASLDIP2C23BD6UD4J5AOYX2C6JDAMTKYDYICOOQJ';
const L = 'GCK5NPM2EJIVHGJAO5GOMZEVULHCPCPMVNB3PFTHGD4SJ4TXXHWTRDLA';
const NOW = 1_800_000_000;
const ms = (state = 'Open', buyerOk = false, leadOk = false) => ({ amount: '10000000', state, buyerOk, leadOk });
const deal = (state: string, o: Partial<DealRecord> = {}): DealRecord => ({ id: '2', state, buyer: B, token: 'C', feeTo: B, feeBps: 100, price: '10000000', deadline: NOW + 1000, disputedAt: 0, remainder: 0, payees: [{ addr: L, bps: 10000 }], milestones: [ms()], ...o });
const whys = (d: DealRecord, now = NOW) => journeyOf(d, now).actions.map((a) => a.why);

describe('a deal that was just created', () => {
  it('the buyer can fund or cancel; nobody else is waited for', () => {
    const j = journeyOf(deal('Created'), NOW);
    expect(j.actions.map((a) => [a.step, a.role, a.who])).toEqual([['fund', 'buyer', B], ['cancel', 'buyer', B]]);
    expect(j.waitingFor).toEqual(['buyer']);
    expect(j.actions[0].input).toEqual({ deal: '2' });
  });
  it('past its deadline it can only be cancelled, by anyone', () => {
    const j = journeyOf(deal('Created', { deadline: NOW - 1 }), NOW);
    expect(j.late).toBe(true);
    expect(j.actions.map((a) => [a.step, a.role])).toEqual([['cancel', 'anyone']]);
  });
});

describe('a funded deal', () => {
  it('each side still has to approve; either can dispute; the lead payee can always refund', () => {
    const w = whys(deal('Funded'));
    expect(w).toEqual(['approve_buyer', 'approve_lead', 'dispute', 'dispute', 'refund_lead']);
    const j = journeyOf(deal('Funded'), NOW);
    expect(j.actions[0].input).toEqual({ deal: '2', milestone: '0', who: B });
    expect(j.actions[1].input).toEqual({ deal: '2', milestone: '0', who: L });
    expect(j.waitingFor).toEqual(['buyer', 'lead']);
  });
  it('after the buyer approves only the lead payee is waited for', () => {
    const j = journeyOf(deal('Funded', { milestones: [ms('Open', true, false)] }), NOW);
    expect(j.actions.filter((a) => a.step === 'approve').map((a) => a.role)).toEqual(['lead']);
    expect(j.waitingFor).toEqual(['lead']);
  });
  it('when both agreed, anyone may release, and approving is no longer offered for it', () => {
    const j = journeyOf(deal('Funded', { milestones: [ms('Open', true, true)] }), NOW);
    expect(j.actions.filter((a) => a.step === 'release').map((a) => [a.role, a.milestone])).toEqual([['anyone', 0]]);
    expect(j.actions.some((a) => a.step === 'approve')).toBe(false);
    expect(j.waitingFor).toEqual(['anyone']);
  });
  it('a released milestone offers nothing; the next one does', () => {
    const w = journeyOf(deal('Funded', { milestones: [ms('Released', true, true), ms('Open', false, false)] }), NOW).actions.filter((a) => a.step === 'approve');
    expect(w.map((a) => a.milestone)).toEqual([1, 1]);
  });
  it('past the deadline nobody can approve or dispute; the buyer may take back what was not agreed', () => {
    const w = whys(deal('Funded', { deadline: NOW - 1 }));
    expect(w).toEqual(['refund_lead', 'refund_buyer_late']);
    expect(whys(deal('Funded', { deadline: NOW - 1, milestones: [ms('Open', true, true)] }))).toEqual(['release', 'refund_lead']);
  });
});

describe('a disputed deal', () => {
  const d = deal('Disputed', { disputedAt: NOW });
  it('the arbiters decide; the 60 day end is listed for later, then becomes possible', () => {
    const j = journeyOf(d, NOW + 10);
    expect(j.actions.map((a) => a.step)).toEqual(['resolve', 'refund']);
    expect(j.later).toEqual([{ step: 'expire_dispute', why: 'expire', atSec: NOW + DISPUTE_EXPIRY_SECS }]);
    expect(j.waitingFor).toEqual(['arbiters']);
    const k = journeyOf(d, NOW + DISPUTE_EXPIRY_SECS);
    expect(k.later).toEqual([]);
    expect(k.actions.map((a) => a.step)).toEqual(['resolve', 'refund', 'expire_dispute']);
  });
});

describe('a closed deal and the counts', () => {
  it('offers nothing once it is over', () => {
    for (const s of ['Completed', 'Refunded', 'Resolved', 'Expired', 'Cancelled']) { const j = journeyOf(deal(s, { milestones: [ms('Released', true, true)] }), NOW); expect(j.open, s).toBe(false); expect(j.actions, s).toEqual([]); }
  });
  it('counts the milestones by state', () => {
    expect(journeyOf(deal('Funded', { milestones: [ms('Released'), ms('Open'), ms('Refunded'), ms('Settled')] }), NOW).progress).toEqual({ total: 4, open: 1, released: 1, refunded: 1, settled: 1 });
  });
  it('every step offered is a step the form knows, and its values fit the form fields', () => {
    for (const d of [deal('Created'), deal('Funded', { milestones: [ms('Open', true, true), ms()] }), deal('Disputed', { disputedAt: NOW - DISPUTE_EXPIRY_SECS })]) {
      for (const a of journeyOf(d, NOW).actions) for (const k of Object.keys(a.input)) expect(STEPS[a.step].fields.map((f) => f.key), `${a.step}.${k}`).toContain(k);
    }
  });
});

describe('the screen', () => {
  it('has a text for every state, role, milestone state and action, in both languages', () => {
    for (const s of ['Created', 'Funded', 'Disputed', 'Completed', 'Refunded', 'Resolved', 'Expired', 'Cancelled']) expect(`st_${s}` in JRN, s).toBe(true);
    for (const s of ['Open', 'Released', 'Refunded', 'Settled']) expect(`ms_${s}` in JRN, s).toBe(true);
    for (const r of ['buyer', 'lead', 'anyone', 'arbiters']) expect(`role_${r}` in JRN, r).toBe(true);
    const all: Why[] = ['fund', 'cancel_buyer', 'cancel_expired', 'approve_buyer', 'approve_lead', 'release', 'dispute', 'refund_lead', 'refund_buyer_late', 'resolve', 'expire'];
    for (const w of all) expect(`act_${w}` in JRN, w).toBe(true);
    for (const [k, v] of Object.entries(JRN)) { expect(v.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(v.en), k).toBe(false); }
  });
  it('only reads, holds no key, and fills the form through an event; every text it uses exists', () => {
    const c = read('components/admin/deal-journey-card.tsx');
    expect(c).not.toMatch(/stellar-sdk|secret|signTransaction|sendTransaction|method: 'POST'/);
    expect(c).toContain('PREFILL_EVENT');
    for (const m of c.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in JRN, m[1]).toBe(true);
    const b = read('components/admin/tx-build-card.tsx');
    expect(b).toContain('PREFILL_EVENT'); expect(b).toContain('id="tx-build-card"');
    expect(PREFILL_EVENT).toBe('tx-build-prefill');
    const p = read('components/admin/lab-contract-pages.tsx');
    expect(p).toContain('<DealJourneyCard contractId={contractId}');
    expect(p.indexOf('<DealJourneyCard')).toBeLessThan(p.indexOf('<TxBuildCard'));
  });
});
