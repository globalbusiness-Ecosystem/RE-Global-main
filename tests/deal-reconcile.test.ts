import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { xdr, nativeToScVal, Address, Keypair } from '@stellar/stellar-sdk';
import { DISPUTE_EXPIRY_DAYS, DISPUTE_WARN_DAYS, FINDINGS, MSTATES, STATES, chainFindings, dbFindings, orphanRefs, parseDeal, snapshotOfEntry, worst } from '@/lib/deal-snapshot';
import { RECON } from '@/lib/admin-panels-i18n';
import { groupOf } from '@/lib/admin-roles';

const read = (p: string) => readFileSync(p, 'utf8');
const DAY = 86_400;
const B = (n: number) => BigInt(n);
const deal = (over: Record<string, unknown> = {}) => ({
  buyer: 'G', token: 'C', payees: [{}, {}], remainder: 0, price: B(1_000_000_000), deadline: 2_000_000_000, fee_bps: 100, fee_to: 'G', state: ['Funded'], disputed_at: B(0),
  milestones: [{ amount: B(600_000_000), buyer_ok: false, lead_ok: false, state: ['Open'] }, { amount: B(400_000_000), buyer_ok: true, lead_ok: true, state: ['Released'] }], ...over,
});

describe('the states are the states of the contract', () => {
  it('the deal and milestone states and the dispute expiry are read from the Rust code', () => {
    const rs = read('contracts/deal/src/lib.rs');
    const body = (name: string) => (rs.match(new RegExp(`pub enum ${name} \\{([^}]*)\\}`)) ?? [, ''])[1].split(',').map((x) => x.trim()).filter(Boolean);
    expect(body('State')).toEqual([...STATES]);
    expect(body('MState')).toEqual([...MSTATES]);
    expect(rs).toContain(`pub const DISPUTE_EXPIRY_SECS: u64 = ${DISPUTE_EXPIRY_DAYS} * 24 * 60 * 60;`);
    expect(DISPUTE_WARN_DAYS).toBeLessThan(DISPUTE_EXPIRY_DAYS);
  });
});

describe('reading a deal', () => {
  it('turns what the contract stores into plain facts', () => {
    const s = parseDeal(deal());
    expect(s).toMatchObject({ state: 'Funded', price: B(1_000_000_000), deadline: 2_000_000_000, disputedAt: 0, payees: 2, feeBps: 100 });
    expect(s?.milestones).toEqual([{ amount: B(600_000_000), state: 'Open' }, { amount: B(400_000_000), state: 'Released' }]);
  });
  it('refuses anything that is not shaped like a deal', () => {
    for (const x of [null, 5, 'x', {}, deal({ state: ['Nope'] }), deal({ price: 'a' }), deal({ deadline: B(-1) }), deal({ payees: null }), deal({ milestones: [{ amount: B(1), state: ['Bad'] }] }), deal({ fee_bps: '1' })]) expect(parseDeal(x)).toBeNull();
  });
  it('reads a real ledger entry of the contract (a map of symbols)', () => {
    const addr = new Address(Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey());
    const sym = (s: string) => xdr.ScVal.scvSymbol(s);
    const e = (k: string, v: xdr.ScVal) => new xdr.ScMapEntry({ key: sym(k), val: v });
    const unit = (name: string) => xdr.ScVal.scvVec([sym(name)]);
    const ms = xdr.ScVal.scvMap([e('amount', nativeToScVal(B(5), { type: 'i128' })), e('buyer_ok', xdr.ScVal.scvBool(false)), e('lead_ok', xdr.ScVal.scvBool(false)), e('state', unit('Open'))]);
    const map = xdr.ScVal.scvMap([
      e('buyer', addr.toScVal()), e('deadline', nativeToScVal(B(2_000_000_000), { type: 'u64' })), e('disputed_at', nativeToScVal(B(0), { type: 'u64' })), e('fee_bps', nativeToScVal(100, { type: 'u32' })),
      e('fee_to', addr.toScVal()), e('milestones', xdr.ScVal.scvVec([ms])), e('payees', xdr.ScVal.scvVec([])), e('price', nativeToScVal(B(5), { type: 'i128' })), e('remainder', nativeToScVal(0, { type: 'u32' })),
      e('state', unit('Funded')), e('token', addr.toScVal()),
    ]);
    const entry = xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({ ext: new xdr.ExtensionPoint(0), contract: addr.toScAddress(), key: sym('k'), durability: xdr.ContractDataDurability.persistent(), val: map }));
    expect(snapshotOfEntry(entry)).toMatchObject({ state: 'Funded', price: B(5), deadline: 2_000_000_000, payees: 0, feeBps: 100 });
    expect(snapshotOfEntry(xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({ ext: new xdr.ExtensionPoint(0), contract: addr.toScAddress(), key: sym('k'), durability: xdr.ContractDataDurability.persistent(), val: sym('x') })))).toBeNull();
  });
});

describe('what needs a person', () => {
  const now = 1_900_000_000;
  const snap = (over: Record<string, unknown>) => parseDeal(deal(over));
  it('a deal on time has nothing to report', () => { expect(chainFindings('found', snap({ deadline: now + 100 }), now)).toEqual([]); });
  it('says when the chain did not answer or has no such deal', () => {
    expect(chainFindings('unreachable', null, now)).toEqual(['unreachable']);
    expect(chainFindings('not_found', null, now)).toEqual(['not_on_chain']);
    expect(chainFindings('found', null, now)).toEqual(['unreadable']);
  });
  it('flags a funded deal past its deadline and a never funded one', () => {
    expect(chainFindings('found', snap({ deadline: now - 1 }), now)).toEqual(['overdue_funded']);
    expect(chainFindings('found', snap({ deadline: now - 1, state: ['Created'] }), now)).toEqual(['never_funded']);
    for (const done of ['Completed', 'Refunded', 'Resolved', 'Expired', 'Cancelled']) expect(chainFindings('found', snap({ deadline: now - 1, state: [done] }), now), done).toEqual([]);
  });
  it('flags a dispute that is getting old, and one anyone can end', () => {
    const at = (days: number) => snap({ state: ['Disputed'], deadline: now + 1, disputed_at: B(now - days * DAY) });
    expect(chainFindings('found', at(10), now)).toEqual([]);
    expect(chainFindings('found', at(DISPUTE_WARN_DAYS), now)).toEqual(['dispute_aging']);
    expect(chainFindings('found', at(DISPUTE_EXPIRY_DAYS - 1), now)).toEqual(['dispute_aging']);
    expect(chainFindings('found', at(DISPUTE_EXPIRY_DAYS), now)).toEqual(['dispute_expirable']);
  });
  it('checks the tie against the register of references, and finds references nobody carries', () => {
    const t = { platformId: 'p1', contractId: 'C1', dealId: '7' };
    expect(dbFindings(t, { platformContractId: 'p1', contractId: 'C1', dealId: '7' })).toEqual([]);
    expect(dbFindings(t, null)).toEqual(['no_ref']);
    expect(dbFindings(t, { platformContractId: 'p2', contractId: 'C1', dealId: '7' })).toEqual(['ref_other']);
    const refs = [{ id: 'a', platformContractId: 'p1', contractId: 'C1', dealId: '7' }, { id: 'b', platformContractId: 'p9', contractId: 'C1', dealId: '8' }];
    expect(orphanRefs(refs, [t]).map((r) => r.id)).toEqual(['b']);
  });
  it('the worst finding decides the colour', () => {
    expect(worst([])).toBeNull(); expect(worst(['unreachable'])).toBe('info'); expect(worst(['unreachable', 'overdue_funded'])).toBe('warn'); expect(worst(['overdue_funded', 'no_ref'])).toBe('bad');
  });
});

describe('the route, the server file and the screen', () => {
  it('the route is owner only, guarded on both methods and reads only', () => {
    expect(groupOf('/api/admin/deal-reconcile')).toBe('owner');
    const r = read('app/api/admin/deal-reconcile/route.ts');
    expect((r.match(/isAdminRequest\(req\)/g) ?? []).length).toBe(2);
    expect(r).not.toMatch(/\.set\(|\.update\(|\.delete\(|sendTransaction|signTransaction|Keypair/);
    const s = read('lib/deal-reconcile-server.ts');
    expect(s).not.toMatch(/\.set\(|\.update\(|\.delete\(|sendTransaction|signTransaction|Keypair|runTransaction/);
  });
  it('is a tab of the escrow section', () => {
    expect(read('components/admin/escrow-tab.tsx')).toContain('<DealReconcilePanel onUnauthorized={u} />');
    expect(read('components/admin/deal-reconcile-panel.tsx')).toContain("'/api/admin/deal-reconcile'");
  });
  it('every word exists in both languages, and every finding and state has its text', () => {
    for (const [k, w] of Object.entries(RECON)) { expect(w.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(w.en), k).toBe(false); }
    for (const f of Object.keys(FINDINGS)) expect((RECON as Record<string, unknown>)[`f_${f}`], f).toBeTruthy();
    for (const s of STATES) expect((RECON as Record<string, unknown>)[`s_${s}`], s).toBeTruthy();
  });
});
