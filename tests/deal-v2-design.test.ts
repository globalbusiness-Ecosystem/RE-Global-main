import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const doc = readFileSync('docs/CONTRACT-DEAL-V2.md', 'utf8');

describe('deal v2 design document (Phase 331)', () => {
  it('records the approved limits and rules', () => {
    for (const s of ['1 to 8 payees', 'exactly 10,000', 'remainder payee', '1 to 10 milestones', '5%', '180 days', '48 hours', 'No upgrade function', '60 days', 'expire_dispute']) expect(doc, s).toContain(s);
  });
  it('says what an arbiter can never do and that a pause never blocks an exit', () => {
    expect(doc).toContain('arbiters can never send money to themselves or to anyone else');
    expect(doc).toContain('can never stop an approval, a release, a refund, a dispute, a resolution or a claim');
  });
  it('lists every function and the lab plan, and keeps the gates', () => {
    for (const f of ['create(', 'fund(', 'approve(', 'release(', 'refund(', 'dispute(', 'resolve(', 'expire_dispute(', 'set_paused(', 'lower_caps(', 'queue_token(', 'apply_token(', 'queue_arbiters', 'apply_arbiters']) expect(doc, f).toContain(f);
    expect(doc).toContain('contracts/scenarios/deal.json');
    expect(doc).toContain('Mutation testing');
    expect(doc).toContain('external audit');
  });
  it('flags the three new decisions for the owner', () => {
    for (const k of ['NEW 1', 'NEW 2', 'NEW 3']) expect(doc, k).toContain(k);
  });
  it('contains no code and no key material', () => {
    expect(doc).not.toMatch(/```/);
    expect(doc).not.toMatch(/\bS[A-Z2-7]{55}\b/);
  });
});
