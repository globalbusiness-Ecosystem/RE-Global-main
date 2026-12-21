import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildStep } from '@/lib/tx-steps';
import { classify, createRecipients, holdsToken } from '@/lib/recipient-check';

const ISSUER = 'GA5XD4MINYVVLGCNASLDIP2C23BD6UD4J5AOYX2C6JDAMTKYDYICOOQJ';
const PAYEE = 'GCK5NPM2EJIVHGJAO5GOMZEVULHCPCPMVNB3PFTHGD4SJ4TXXHWTRDLA';
const FEE = 'GDVEU3DD4KOFECV66VIHWEZOYX4ZKR3WV27L464SIIPOU2IUI3JCZA57';
const BUYER = 'GBOW4M3EJSRCDN3SADMOKZ4MGOLEMS4KL6SIJHK6DJF6QXMBOCKGW3FP';
const TOKEN = 'CBZCWZGZRX36OQXWL3QCH5XOON5EY5PPWEGMXINESZ37BXRLZK5WVC4D';
const PASS = 'Pi Testnet';
const treh = [{ code: 'native', issuer: '' }, { code: 'TREH', issuer: ISSUER }];
const create = { buyer: BUYER, token: TOKEN, payees: `${PAYEE}:10000`, remainder: '0', milestones: '10000000', deadline_days: '30', fee_bps: '100', fee_to: FEE };

describe('recipients that must be able to hold the token', () => {
  it('finds the token and every address that gets paid, once each', () => {
    const b = buildStep('create', { ...create, payees: `${PAYEE}:6000,${ISSUER}:4000`, fee_to: PAYEE }, 1_800_000_000);
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    const c = createRecipients(b.args)!;
    expect(c.token).toBe(TOKEN);
    expect(c.recipients).toEqual([{ role: 'payee', address: PAYEE }, { role: 'payee', address: ISSUER }]);
  });
  it('recognises the token by the asset it stands for', () => {
    expect(holdsToken(treh, TOKEN, PASS)).toBe(true);
    expect(holdsToken([{ code: 'native', issuer: '' }], TOKEN, PASS)).toBe(false);
    expect(holdsToken([{ code: 'TREH', issuer: PAYEE }], TOKEN, PASS)).toBe(false);
    expect(holdsToken([{ code: '???', issuer: 'x' }], TOKEN, PASS)).toBe(false);
  });
  it('blocks only what surely cannot receive; an unanswered network is not a block', () => {
    const rec = [{ role: 'payee' as const, address: PAYEE }, { role: 'payee' as const, address: ISSUER }, { role: 'payee' as const, address: BUYER }, { role: 'fee_to' as const, address: FEE }];
    const r = classify(rec, [
      { read: 'ok', balances: treh },
      { read: 'ok', balances: [{ code: 'native', issuer: '' }] },
      { read: 'no_account', balances: [] },
      { read: 'unreachable', balances: [] },
    ], TOKEN, PASS);
    expect(r.missing).toEqual([{ role: 'payee', address: ISSUER }, { role: 'payee', address: BUYER }]);
    expect(r.unknown).toEqual([{ role: 'fee_to', address: FEE }]);
  });
  it('the route checks only the create step, before building, and the screens say why', () => {
    const route = readFileSync('app/api/admin/tx-build/route.ts', 'utf8');
    expect(route).toContain("o.step === 'create'");
    expect(route.indexOf('missingRecipients(input)')).toBeLessThan(route.indexOf('buildTransaction(contractId'));
    expect(readFileSync('lib/recipient-check-server.ts', 'utf8')).not.toMatch(/secret|Keypair|\.sign\(|sendSigned/i);
    expect(readFileSync('components/admin/deal-run-button.tsx', 'utf8')).toContain("'recipient_no_trustline'");
    expect(readFileSync('components/admin/tx-build-card.tsx', 'utf8')).toContain('res.missing?.map');
  });
});
