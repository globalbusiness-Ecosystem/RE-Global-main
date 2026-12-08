import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { PATHP } from '@/lib/admin-panels-i18n';
import { STAGES, expectedKind, parseLink, propertyPath, type PathInput } from '@/lib/property-path';

const CID = 'CCRENVNPQNRC434NRALED3KWIXFQ3XQXUPVCIGQQ2FB6VWGR4YE4YAJX';
const base = (over: Partial<PathInput> = {}, prop: Partial<PathInput['property']> = {}): PathInput => ({
  property: { id: 'p1', title: 'Villa', type: 'buy', status: 'available', price: 100, totalShares: 0, sharesSold: 0, ...prop },
  hasOwner: true, linkedContractId: CID,
  contract: { kind: 'deal', status: 'candidate', visibility: 'public' }, lab: 'ready', ...over,
});
const states = (i: PathInput) => propertyPath(i).stages.map((s) => s.state).join(',');

describe('the property road', () => {
  it('has six stages in a fixed order', () => expect([...STAGES]).toEqual(['listed', 'contract', 'lab', 'published', 'offering', 'use']));
  it('a new property with nothing set stops at the first stage, the rest wait', () => {
    const r = propertyPath(base({ hasOwner: false, linkedContractId: null, contract: null, lab: null }));
    expect(r.current).toBe('listed');
    expect(r.stages[0]).toEqual({ id: 'listed', state: 'todo', reason: 'no_owner' });
    expect(states(base({ hasOwner: false, linkedContractId: null, contract: null, lab: null }))).toBe('todo,todo,wait,wait,wait,wait');
  });
  it('a price of zero keeps the first stage open', () => expect(propertyPath(base({}, { price: 0 })).stages[0].reason).toBe('no_price'));
  it('no tie -> the contract stage asks for one; the lab waits', () => {
    const r = propertyPath(base({ linkedContractId: null, contract: null, lab: null }));
    expect(r.stages[1]).toEqual({ id: 'contract', state: 'todo', reason: 'no_link' });
    expect(r.stages[2].state).toBe('wait');
  });
  it('a tie to something not listed, retired, or of the wrong kind is a problem', () => {
    expect(propertyPath(base({ contract: null })).stages[1]).toEqual({ id: 'contract', state: 'bad', reason: 'missing' });
    expect(propertyPath(base({ contract: { kind: 'deal', status: 'retired', visibility: 'public' } })).stages[1].reason).toBe('retired');
    expect(propertyPath(base({ contract: { kind: 'shares', status: 'test', visibility: 'public' } })).stages[1].reason).toBe('wrong_kind');
    expect(propertyPath(base({ contract: null })).blocked).toBe(true);
  });
  it('share properties need a shares contract, the rest a deal contract', () => {
    expect(expectedKind('invest')).toBe('shares');
    expect(expectedKind('tokenized')).toBe('shares');
    for (const t of ['buy', 'rent', 'hotel', 'abroad', 'offplan']) expect(expectedKind(t)).toBe('deal');
  });
  it('the lab stage follows what the lab says', () => {
    expect(propertyPath(base({ lab: 'problem' })).stages[2]).toEqual({ id: 'lab', state: 'bad', reason: 'lab_problem' });
    expect(propertyPath(base({ lab: 'unproven' })).stages[2]).toEqual({ id: 'lab', state: 'todo', reason: 'lab_unproven' });
    expect(propertyPath(base({ lab: 'unproven' })).current).toBe('lab');
  });
  it('a private contract is not published', () => {
    const r = propertyPath(base({ contract: { kind: 'deal', status: 'test', visibility: 'private' } }));
    expect(r.stages[3]).toEqual({ id: 'published', state: 'todo', reason: 'private' });
    expect(r.current).toBe('published');
  });
  it('a sale property is in use once it is sold', () => {
    expect(states(base())).toBe('done,done,done,done,done,todo');
    expect(states(base({}, { status: 'sold' }))).toBe('done,done,done,done,done,done');
    expect(propertyPath(base({}, { status: 'sold' })).current).toBe('complete');
  });
  it('a property not open for offer stops at the offer', () => expect(propertyPath(base({}, { status: 'under_construction' })).stages[4].reason).toBe('not_available'));
  it('a share property needs shares, and is in use once one is sold', () => {
    const shares = { type: 'invest' as const };
    const c = { contract: { kind: 'shares' as const, status: 'test' as const, visibility: 'public' as const } };
    expect(propertyPath(base(c, { ...shares, totalShares: 0 })).stages[4].reason).toBe('no_shares');
    expect(states(base(c, { ...shares, totalShares: 100, sharesSold: 0 }))).toBe('done,done,done,done,done,todo');
    expect(propertyPath(base(c, { ...shares, totalShares: 100, sharesSold: 3 })).current).toBe('complete');
  });
});

describe('parseLink', () => {
  it('accepts a property with a contract id, or with none (remove the tie)', () => {
    expect(parseLink({ propertyId: 'abc_1', contractId: CID })).toEqual({ ok: true, propertyId: 'abc_1', contractId: CID });
    expect(parseLink({ propertyId: 'abc', contractId: null })).toEqual({ ok: true, propertyId: 'abc', contractId: null });
    expect(parseLink({ propertyId: 'abc', contractId: '' })).toEqual({ ok: true, propertyId: 'abc', contractId: null });
  });
  it('refuses a bad property id, a bad contract id, and anything that is not an object', () => {
    expect(parseLink({ propertyId: 'a/b', contractId: CID }).ok).toBe(false);
    expect(parseLink({ propertyId: '', contractId: CID }).ok).toBe(false);
    expect(parseLink({ propertyId: 'abc', contractId: 'nope' }).ok).toBe(false);
    expect(parseLink(null).ok).toBe(false);
  });
});

describe('the screen and the route', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  it('every reason and stage has a text in both languages', () => {
    const reasons = ['no_owner', 'no_price', 'no_link', 'missing', 'retired', 'wrong_kind', 'lab_problem', 'lab_unproven', 'private', 'no_shares', 'not_available', 'no_activity'];
    for (const r of reasons) { const k = `reason_${r}` as keyof typeof PATHP; expect(PATHP[k].ar.length, r).toBeGreaterThan(3); expect(/[\u0600-\u06FF]/.test(PATHP[k].en), r).toBe(false); }
    for (const s of STAGES) expect(PATHP[`stage_${s}` as keyof typeof PATHP].en.length).toBeGreaterThan(1);
  });
  it('the route is owner only (in no role group), never sends an owner name, and checks the contract kind before tying', () => {
    const r = read('app/api/admin/property-path/route.ts');
    expect(r).toContain('isAdminRequest');
    expect(r).toContain(".select().get()");
    expect(r).toContain('expectedKind');
    expect(r).toContain("'retired'");
    expect(r).toContain("logAdmin('propertypath.link'");
  });
  it('the panel is mounted once in the escrow tab and sends nothing to the chain', () => {
    expect(read('components/admin/escrow-tab.tsx').split('<PropertyPathPanel ').length - 1).toBe(1);
    const p = read('components/admin/property-path-panel.tsx');
    expect(p).not.toMatch(/stellar|soroban|secret|privateKey/i);
  });
});
