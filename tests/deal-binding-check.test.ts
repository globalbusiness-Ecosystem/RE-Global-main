import { describe, it, expect } from 'vitest';
import { Asset, Keypair } from '@stellar/stellar-sdk';
import { checkBinding, PROBLEMS } from '@/lib/deal-binding-check';
import { DEALB } from '@/lib/admin-panels-i18n';

const PI = Asset.native().contractId('Pi Testnet');
const buyer = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey();
const other = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2)).publicKey();
const contract = { status: 'completed', amount: 12.5, currency: 'Pi' };
const payment = { amount: 12.5, from_address: buyer, status: { developer_completed: true, transaction_verified: true } };
const deal = (more: Record<string, unknown> = {}) => ({
  buyer, token: PI, price: BigInt(125_000_000), fee_bps: 100, deadline: BigInt(2_000_000_000), state: ['Funded'],
  milestones: [{ amount: BigInt(125_000_000), state: ['Open'] }], payees: [{ addr: other, bps: 10_000 }], ...more,
});
const problems = (c = contract as object, p: object | null = payment, d: unknown = deal()) => checkBinding(c, p as never, d, PI).problems;

describe('a deal is tied only when it is the contract’s own deal', () => {
  it('the same buyer, amount and token with the money in', () => {
    expect(problems()).toEqual([]);
    for (const state of ['Disputed', 'Completed', 'Refunded', 'Resolved', 'Expired']) expect(problems(contract, payment, deal({ state: [state] })), state).toEqual([]);
  });
  it('refuses another buyer, amount or token, and a deal with no money or cancelled', () => {
    expect(problems(contract, payment, deal({ buyer: other }))).toEqual(['buyer']);
    expect(problems(contract, payment, deal({ price: BigInt(125_000_001) }))).toEqual(['amount']);
    expect(problems(contract, payment, deal({ token: Asset.native().contractId('Test SDF Network ; September 2015') }))).toEqual(['token']);
    expect(problems(contract, payment, deal({ state: ['Created'] }))).toEqual(['not_funded']);
    expect(problems(contract, payment, deal({ state: ['Cancelled'] }))).toEqual(['cancelled']);
  });
  it('refuses when the platform side cannot vouch for a buyer', () => {
    expect(problems(contract, null)).toEqual(['no_pi_payment']);
    expect(problems(contract, { ...payment, from_address: '' })).toEqual(['buyer_unknown']);
    expect(problems(contract, { ...payment, status: { developer_completed: true } })).toEqual(['payment_not_completed']);
    expect(problems(contract, { ...payment, amount: 1 })).toEqual(['payment_amount']);
    expect(problems({ ...contract, currency: 'USD', status: 'pending' })).toEqual(['contract_not_completed', 'contract_not_pi']);
    expect(problems(contract, payment, { state: 'x' })).toEqual(['deal_unreadable']);
  });
  it('names every problem in both languages', () => {
    for (const p of PROBLEMS) expect(DEALB).toHaveProperty(`p_${p}`);
  });
});
