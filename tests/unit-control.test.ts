import { describe, it, expect, vi, beforeEach } from 'vitest';

// A small in-memory Firestore: enough for the sale transaction of one unit.
const db = new Map<string, Record<string, unknown>>();
vi.mock('server-only', () => ({}));
vi.mock('@/lib/admin-alert', () => ({ alertReview: vi.fn() }));
vi.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => 'now', fromMillis: (ms: number) => ({ toMillis: () => ms }) } }));
vi.mock('@/lib/firebase-admin', () => {
  const ref = (path: string) => ({ path });
  const snap = (path: string) => ({ exists: db.has(path), data: () => db.get(path) });
  const tx = {
    get: async (r: { path: string }) => snap(r.path),
    set: (r: { path: string }, v: Record<string, unknown>) => void db.set(r.path, v),
    update: (r: { path: string }, v: Record<string, unknown>) => void db.set(r.path, { ...db.get(r.path), ...v }),
    delete: (r: { path: string }) => void db.delete(r.path),
  };
  return { adminDb: { collection: (c: string) => ({ doc: (id: string) => ref(`${c}/${id}`) }), runTransaction: async (f: (t: typeof tx) => unknown) => f(tx) } };
});

import { finalizeSale, reserveForPayment } from '@/lib/property-reserve';
import { batchCsv, buildUnitListing, parseProjectInput, readUnitsCsv, refreshUnit, unitIdOf, unitRefOf, type Batch, type Project } from '@/lib/project-units';
import { formatMoney } from '@/lib/format';

const project = (over: Record<string, unknown> = {}): Project => {
  const r = parseProjectInput({ name: { en: 'Mall' }, country: 'EG', city: 'Cairo', floors: 3, images: ['https://x.test/project.jpg'], ...over });
  if (!r.ok) throw new Error(r.error);
  return { ...r.fields, shortCode: 'MALL', owner: 'admin', status: 'draft' };
};
const batch = (over: Partial<Batch> = {}): Batch => ({
  building: '', floors: ['1'], type: 'commercial', subtype: '', perFloor: 3, start: 1, area: '50', price: '1000', currency: 'Pi', section: 'sale',
  bedrooms: '', bathrooms: '', payAmountPi: '', totalShares: '', ...over,
});
const unitsOf = (b: Batch, p = project()) => {
  const r = readUnitsCsv(batchCsv(b, () => 1), p);
  if (!r.ok) throw new Error(r.error);
  return r.rows;
};
const docOf = (b: Batch, p = project()) => {
  const built = buildUnitListing(p, 'p1', unitsOf(b, p)[0].unit!);
  if (!built.ok) throw new Error(built.error);
  return built.doc;
};

describe('buying one unit of a project', () => {
  beforeEach(() => db.clear());

  it('reserves and sells that unit only; the units beside it do not change', async () => {
    const p = project();
    for (const { unit } of unitsOf(batch(), p)) {
      const built = buildUnitListing(p, 'p1', unit!);
      if (!built.ok) throw new Error(built.error);
      db.set(`properties/${unitIdOf('p1', unit!.unitCode)}`, built.doc);
    }
    const [one, two, three] = ['U001', 'U002', 'U003'].map((n) => unitIdOf('p1', `MALL-F1-${n}`));
    const before = [db.get(`properties/${one}`), db.get(`properties/${three}`)].map((d) => JSON.stringify(d));

    expect((await reserveForPayment(two, 'uid-a', 'a', 'pay-2')).ok).toBe(true);
    expect((await reserveForPayment(two, 'uid-b', 'b', 'pay-x')).ok).toBe(false);
    expect([...db.keys()].filter((k) => k.startsWith('property_reservations/'))).toEqual([`property_reservations/${two}`]);

    await finalizeSale({ propertyId: two, uid: 'uid-a', username: 'a', paymentId: 'pay-2', contractId: 'c', propertyTitle: 't', amount: 1000, currency: 'Pi' });
    expect(db.get(`properties/${two}`)).toMatchObject({ status: 'sold', soldTo: 'a', soldPaymentId: 'pay-2' });
    expect(db.get('ownerships/pay-2')).toMatchObject({ propertyId: two });
    expect([db.get(`properties/${one}`), db.get(`properties/${three}`)].map((d) => JSON.stringify(d))).toEqual(before);
    expect(unitRefOf(db.get(`properties/${two}`))).toEqual({ projectId: 'p1', code: 'MALL-F1-U002', number: 2, floorCode: '1', building: '' });
    expect(unitRefOf({ title: 'a villa' })).toBeNull();
  });
});

describe('a batch goes to the section the admin picks', () => {
  it('sale, rent, tokenized, hotel and instalments each become that listing type', () => {
    const types = (['sale', 'rent', 'tokenized', 'hotel', 'installment'] as const)
      .map((section) => docOf(batch({ section, totalShares: section === 'tokenized' ? '100' : '', ...(section === 'installment' ? { downPct: '10', months: '60' } : {}) })));
    expect(types.map((d) => d.type)).toEqual(['buy', 'rent', 'tokenized', 'hotel', 'installment']);
    expect(types[2]).toMatchObject({ totalShares: 100, tokenized: true });
    expect(types[4]).toMatchObject({ ownPlans: true, installments: [{ downPct: 10, months: 60, extraPct: 0 }] });
  });
  it('instalments need a plan from the batch or the project, and a wrong plan is refused', () => {
    expect(unitsOf(batch({ section: 'installment' }))[0].errors).toContain('section_installment');
    expect(unitsOf(batch({ section: 'installment', downPct: '95', months: '60' }))[0].errors).toContain('plan');
  });
});

describe('updating the units of a project', () => {
  it('keeps the photos and the plan set on one unit', () => {
    const p = project();
    const own = { ...docOf(batch({ section: 'installment', downPct: '20', months: '24' })), image: 'https://x.test/unit.jpg', images: ['https://x.test/unit.jpg'], ownImages: true };
    expect(refreshUnit(p, 'p1', own)).toMatchObject({ image: 'https://x.test/unit.jpg', installments: [{ downPct: 20, months: 24 }], ownPlans: true });
    const plain = { ...docOf(batch()), image: 'https://x.test/old.jpg' };
    expect(refreshUnit(p, 'p1', plain)).toMatchObject({ image: 'https://x.test/project.jpg' });
  });
});

describe('prices in right-to-left text', () => {
  it('are isolated left to right in Arabic and Urdu, and left alone elsewhere', () => {
    for (const l of ['ar', 'ur']) expect(formatMoney(1500, 'EGP', l)).toMatch(/^\u2066.*1.*500.*EGP\u2069$/);
    expect(formatMoney(1500, 'PI', 'en')).toBe('1,500 π');
  });
});
