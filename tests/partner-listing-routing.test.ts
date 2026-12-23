import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

// A small in-memory Firestore: enough for the routes under test.
const store = new Map<string, Record<string, any>>();
const snap = (path: string) => ({ id: path.split('/')[1], exists: store.has(path), data: () => store.get(path) });
function docRef(col: string, id: string) {
  const path = `${col}/${id}`;
  return {
    id,
    path,
    get: async () => snap(path),
    set: async (v: any, o?: { merge?: boolean }) => void store.set(path, o?.merge ? { ...store.get(path), ...v } : v),
    update: async (v: any) => void store.set(path, { ...store.get(path), ...v }),
    delete: async () => void store.delete(path),
  };
}
function query(col: string, filters: [string, unknown][] = []) {
  return {
    doc: (id: string) => docRef(col, id),
    where: (f: string, _op: string, v: unknown) => query(col, [...filters, [f, v]]),
    limit: () => query(col, filters),
    get: async () => {
      const docs = [...store.entries()].filter(([p, d]) => p.startsWith(`${col}/`) && filters.every(([f, v]) => d[f] === v)).map(([p]) => snap(p));
      return { docs, size: docs.length };
    },
  };
}
vi.mock('@/lib/firebase-admin', () => ({
  adminDb: {
    collection: (c: string) => query(c),
    runTransaction: async (fn: (tx: any) => unknown) => fn({
      get: (r: any) => r.get(), set: (r: any, v: any) => r.set(v), update: (r: any, v: any) => r.update(v), delete: (r: any) => r.delete(),
    }),
  },
}));
vi.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => ({ toMillis: () => 1000 }) } }));
const translate = vi.fn(async (): Promise<Record<string, any>> => ({}));
vi.mock('@/lib/listing-translate-server', () => ({ translateListing: (...a: unknown[]) => (translate as any)(...a) }));
vi.mock('@/lib/admin-guard', () => ({ isAdminRequest: async () => true }));
vi.mock('@/lib/admin-audit', () => ({ logAdmin: async () => {} }));
vi.mock('@/lib/partners-server', () => ({ getPartner: async (u: string) => store.get(`partners/${u}`) ?? null, publicProfile: (d: any) => d }));
vi.mock('@/lib/partners-notify', () => ({ notifyPartner: async () => false }));

import { PUT as review } from '@/app/api/admin/partner-projects/route';
import { PUT as reviewPartner } from '@/app/api/admin/partners/route';
import { deleteProject, saveProject, showcase } from '@/lib/partner-projects-server';
import { SECTIONS, SECTION_TYPE, isListingSection, listingIdFor, needsPiAmount } from '@/lib/partner-listing';
import { parseProject, type ProjectInput } from '@/lib/partner-projects';
import { toPublicListing } from '@/lib/public-listings';
import { totalSharesOf } from '@/lib/share-rules';
import { propertyPaymentAmount } from '@/lib/payment-rules';

const input = (patch: Record<string, unknown> = {}) => ({
  title: 'Nile View Tower', description: 'A 20-floor residential tower on the Nile corniche with a pool.', section: 'sale', kind: 'apartment',
  country: 'EG', city: 'Cairo', price: 250000, currency: 'USD', images: ['https://x.supabase.co/storage/v1/object/public/properties/partners/acme/1.jpg'], contact: '', installments: [], ...patch,
});
const project = (patch: Record<string, unknown> = {}) => ({ ...input(), totalShares: null, owner: 'acme', company: 'Acme', status: 'pending', ...patch });
const call = async (handler: (r: any) => Promise<Response>, body: unknown) => {
  const res = await handler({ json: async () => body });
  return { status: res.status, body: await res.json() };
};
const act = (action: string, extra: Record<string, unknown> = {}) => call(review, { id: 'p1', action, ...extra });
const PLAN = { label: '5 years', downPct: 10, months: 60, extraPct: 0 };
const LISTED = SECTIONS.filter(isListingSection);
const listing = () => store.get(`properties/${listingIdFor('p1')}`);

beforeEach(() => {
  store.clear();
  store.set('partners/acme', { status: 'approved', company: 'Acme', role: 'developer' });
  store.set('partnerProjects/p1', project());
});

describe('the partner chooses a section', () => {
  it('is required and covers the six sections of the platform', () => {
    expect([...SECTIONS]).toEqual(['sale', 'rent', 'tokenized', 'hotel', 'offplan', 'installment']);
    for (const bad of [undefined, '', 'buy', 'invest']) expect(parseProject(input({ section: bad }))).toEqual({ ok: false, error: 'section' });
    for (const s of SECTIONS) expect(parseProject(input({ section: s, totalShares: 100, installments: [PLAN] })).ok).toBe(true);
  });
  it('instalments needs at least one plan', () => {
    expect(parseProject(input({ section: 'installment' }))).toEqual({ ok: false, error: 'plan_required' });
  });
  it('tokenization needs a share count; the other sections drop it', () => {
    for (const bad of [undefined, 0, 1, 2.5]) expect(parseProject(input({ section: 'tokenized', totalShares: bad }))).toEqual({ ok: false, error: 'shares' });
    const rent = parseProject(input({ section: 'rent', totalShares: 100 }));
    expect(rent.ok && rent.value.totalShares).toBeNull();
  });
  it('the form offers the choice next to the property type and sends it', () => {
    const form = readFileSync('components/partners/partner-project-form.tsx', 'utf8');
    expect(form).toContain('SECTIONS.map(');
    expect(form).toContain('section: project?.section');
  });
});

describe('approval publishes to the section page', () => {
  // What each page filters the catalogue by.
  const PAGES = {
    sale: ['buy', "properties.filter(p => p.type === 'buy')"],
    rent: ['rent', "properties.filter(p => p.type === 'rent')"],
    tokenized: ['tokenized', "properties.filter(p => p.type === 'tokenized')"],
    hotel: ['hotel', "properties.filter(p => p.type === 'hotel')"],
    offplan: ['offplan', '<FirestoreListings listingType="offplan"'],
  } as const;

  it.each(LISTED)('%s: appears on that page and on no other', async (section) => {
    store.set('partnerProjects/p1', project({ section, totalShares: section === 'tokenized' ? 100 : null }));
    expect((await act('approve')).status).toBe(200);
    const d = listing()!;
    const [type, filter] = PAGES[section];
    expect(d.type).toBe(type);
    expect(SECTION_TYPE[section]).toBe(type);
    expect(toPublicListing(listingIdFor('p1'), d)?.type).toBe(type);
    expect(readFileSync(`components/pages/${type === 'buy' ? 'buy' : type}-page.tsx`, 'utf8')).toContain(filter);
    expect(d.status).toBe(section === 'offplan' ? 'under_construction' : 'available');
    // useProperties() orders by createdAt, so a listing without it never shows up.
    expect(d.createdAt).toBeTruthy();
    expect(d.hidden).toBe(false);
    if (section === 'tokenized') expect(totalSharesOf(d)).toBe(100);
  });

  it('installment: appears on the instalments page through the showcase, with no listing', async () => {
    store.set('partnerProjects/p1', project({ section: 'installment', installments: [PLAN], currency: 'EGP' }));
    expect(await showcase()).toEqual([]);
    expect((await act('approve')).body).toMatchObject({ ok: true, listingId: null });
    expect(listing()).toBeUndefined();
    expect(await showcase()).toMatchObject([{ id: 'p1', hasInstallments: true }]);
    expect(readFileSync('components/pages/installment-page.tsx', 'utf8')).toContain('<ProjectShowcase language={language} installmentsOnly />');
  });

  it('a section changed to instalments leaves the old page', async () => {
    await act('approve');
    Object.assign(store.get('partnerProjects/p1')!, { section: 'installment', installments: [PLAN], status: 'pending' });
    Object.assign(listing()!, { hidden: true, hiddenBy: 'review' });
    await act('approve');
    expect(listing()!.hidden).toBe(true);
  });

  it('nothing is published before approval, or when the project is rejected', async () => {
    expect(listing()).toBeUndefined();
    await act('reject', { note: 'no' });
    expect(listing()).toBeUndefined();
  });

  it('a second approval is refused and does not add another listing', async () => {
    await act('approve');
    expect((await act('approve')).status).toBe(409);
    expect([...store.keys()].filter((k) => k.startsWith('properties/'))).toHaveLength(1);
  });

  it('a project sent before sections existed is approved for the showcase only', async () => {
    store.set('partnerProjects/p1', project({ section: undefined }));
    expect((await act('approve')).body).toMatchObject({ ok: true, listingId: null });
    expect(listing()).toBeUndefined();
  });

  it('a partner who is no longer approved gets nothing published', async () => {
    store.set('partners/acme', { status: 'suspended' });
    expect(await act('approve')).toMatchObject({ status: 409, body: { error: 'partner_inactive' } });
    expect(store.get('partnerProjects/p1')!.status).toBe('pending');
    expect(listing()).toBeUndefined();
  });
});

describe('the admin confirms or changes the section', () => {
  it.each(LISTED)('publishes to %s whatever the partner chose', async (section) => {
    store.set('partnerProjects/p1', project({ section: section === 'sale' ? 'rent' : 'sale' }));
    expect((await act('approve', { section, totalShares: 50 })).status).toBe(200);
    expect(listing()!.type).toBe(SECTION_TYPE[section]);
    expect(store.get('partnerProjects/p1')).toMatchObject({ section, totalShares: section === 'tokenized' ? 50 : null });
  });
  it('gives a section to a project sent before sections existed', async () => {
    store.set('partnerProjects/p1', project({ section: undefined }));
    await act('approve', { section: 'hotel' });
    expect(listing()!.type).toBe('hotel');
  });
  it('can move a project to instalments only when it has a plan', async () => {
    expect(await act('approve', { section: 'installment' })).toMatchObject({ status: 409, body: { error: 'plan_required' } });
    store.set('partnerProjects/p1', project({ installments: [PLAN] }));
    expect((await act('approve', { section: 'installment' })).body).toMatchObject({ ok: true, listingId: null });
    expect(listing()).toBeUndefined();
  });
  it('a republish into instalments leaves the old listing hidden', async () => {
    store.set('partnerProjects/p1', project({ installments: [PLAN] }));
    await act('approve');
    await act('hide', { note: 'x' });
    await act('restore', { section: 'installment' });
    expect(listing()!.hidden).toBe(true);
  });
  it('refuses an unknown section, a bad share count, and tokenization without shares', async () => {
    expect((await act('approve', { section: 'castle' })).status).toBe(400);
    expect((await act('approve', { section: 'tokenized', totalShares: 1 })).status).toBe(400);
    expect(await act('approve', { section: 'tokenized' })).toMatchObject({ status: 409, body: { error: 'shares_required' } });
    expect(store.get('partnerProjects/p1')).toMatchObject({ status: 'pending', section: 'sale' });
    expect(listing()).toBeUndefined();
  });
  it('the review card offers all six sections', () => {
    const panel = readFileSync('components/admin/partner-projects-panel.tsx', 'utf8');
    expect(panel).toContain('SECTIONS.map(');
    expect(panel).toContain('note, payAmountPi, section, totalShares');
  });
});

describe('money', () => {
  it('a currency the platform cannot turn into Pi is published only with a Pi amount', async () => {
    store.set('partnerProjects/p1', project({ currency: 'EGP' }));
    expect(await act('approve')).toMatchObject({ status: 409, body: { error: 'pay_pi_required' } });
    expect(listing()).toBeUndefined();
    expect((await act('approve', { payAmountPi: -5 })).status).toBe(400);
    expect((await act('approve', { payAmountPi: 800 })).status).toBe(200);
    expect(propertyPaymentAmount(listing())).toBe(800);
  });
  it('a Pi price is stored the way the catalogue writes it, and needs no extra amount', async () => {
    expect([needsPiAmount('PI'), needsPiAmount('USD'), needsPiAmount('EUR')]).toEqual([false, false, true]);
    store.set('partnerProjects/p1', project({ currency: 'PI', price: 900 }));
    await act('approve');
    expect(listing()).toMatchObject({ currency: 'Pi', price: 900 });
  });
});

describe('taking a listing down and putting it back', () => {
  process.env.SUPABASE_URL = 'https://x.supabase.co';
  const save = async (patch: Record<string, unknown> = {}) => {
    expect(await saveProject('uid', 'acme', parsedInput(patch), { id: 'p1', submit: true })).toMatchObject({ ok: true, status: 'pending' });
  };
  const parsedInput = (patch: Record<string, unknown>): ProjectInput => {
    const r = parseProject(input(patch));
    if (!r.ok) throw new Error(r.error);
    return r.value;
  };

  it('an edit hides it until it is approved again, then it moves to the new section', async () => {
    await act('approve');
    await save({ section: 'hotel' });
    expect(listing()!.hidden).toBe(true);
    await act('approve');
    expect(listing()).toMatchObject({ hidden: false, type: 'hotel' });
  });
  it('the admin hiding or republishing a project does the same to the listing', async () => {
    await act('approve');
    await act('hide', { note: 'x' });
    expect(toPublicListing('x', listing())).toBeNull();
    await act('restore');
    expect(listing()!.hidden).toBe(false);
  });
  it('a sale record survives a new approval and the section cannot change', async () => {
    await act('approve');
    Object.assign(listing()!, { status: 'sold', soldPaymentId: 'pay1' });
    await save();
    await act('approve');
    expect(listing()).toMatchObject({ status: 'sold', soldPaymentId: 'pay1' });
    await save({ section: 'rent' });
    expect(await act('approve')).toMatchObject({ status: 409, body: { error: 'has_sales' } });
    expect(listing()).toMatchObject({ type: 'buy', hidden: true });
  });
  it('shares cannot drop below those already sold', async () => {
    store.set('partnerProjects/p1', project({ section: 'tokenized', totalShares: 100 }));
    await act('approve');
    listing()!.sharesSold = 40;
    await save({ section: 'tokenized', totalShares: 10 });
    expect(await act('approve')).toMatchObject({ status: 409, body: { error: 'has_sales' } });
  });
  it('deleting the project hides the listing', async () => {
    await act('approve');
    expect(await deleteProject('acme', 'p1')).toBe(true);
    expect(listing()!.hidden).toBe(true);
  });
  it('suspending the partner hides the listing and reinstating brings it back', async () => {
    await act('approve');
    expect((await call(reviewPartner, { username: 'acme', action: 'suspend' })).status).toBe(200);
    expect(listing()!.hidden).toBe(true);
    expect((await call(reviewPartner, { username: 'acme', action: 'reinstate' })).status).toBe(200);
    expect(listing()!.hidden).toBe(false);
  });
  it('reinstating does not bring back a listing hidden for another reason', async () => {
    await act('approve');
    await act('hide', { note: 'x' });
    await call(reviewPartner, { username: 'acme', action: 'suspend' });
    await call(reviewPartner, { username: 'acme', action: 'reinstate' });
    expect(listing()!.hidden).toBe(true);
  });
});
