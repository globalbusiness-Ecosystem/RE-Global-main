import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

// A small in-memory Firestore: enough for the routes under test.
const store = new Map<string, Record<string, any>>();
const snap = (path: string) => ({ id: path.split('/')[1], exists: store.has(path), data: () => (store.has(path) ? { ...store.get(path) } : undefined) });
const docRef = (col: string, id: string) => {
  const path = `${col}/${id}`;
  return {
    id, get: async () => snap(path),
    set: async (v: any) => void store.set(path, { ...v }),
    update: async (v: any) => void store.set(path, { ...store.get(path), ...v }),
    delete: async () => void store.delete(path),
  };
};
const query = (col: string, field: string, value: unknown) => ({
  get: async () => ({ docs: [...store].filter(([k, v]) => k.startsWith(`${col}/`) && v[field] === value).map(([k]) => snap(k)) }),
});
vi.mock('@/lib/firebase-admin', () => ({
  adminDb: {
    collection: (c: string) => ({ doc: (id: string) => docRef(c, id), where: (f: string, _op: string, v: unknown) => query(c, f, v) }),
    runTransaction: async (fn: (tx: any) => unknown) => fn({ get: (r: any) => r.get(), set: (r: any, v: any) => r.set(v), update: (r: any, v: any) => r.update(v), delete: (r: any) => r.delete() }),
  },
}));
vi.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => ({ toMillis: () => 1000 }) } }));
vi.mock('@/lib/admin-guard', () => ({ isAdminRequest: async () => true }));
vi.mock('@/lib/admin-audit', () => ({ logAdmin: async () => {} }));
vi.mock('@/lib/listing-translate-server', () => ({ translateListing: async () => ({}) }));
vi.mock('@/lib/pricing', () => ({ getPiUsdRate: async () => 2 }));

import { PUT as review, GET as reviewList } from '@/app/api/admin/partner-projects/route';
import { PATCH as patchProperty, DELETE as deleteProperty } from '@/app/api/admin/properties/route';
import { resolveExpected, BookingInputError } from '@/lib/property-price';
import { parseProject } from '@/lib/partner-projects';
import { parsePropertyInput } from '@/lib/admin-property';
import { SECTIONS, typeOfSection, moveBlocker } from '@/lib/property-control';
import { listingIdFor } from '@/lib/partner-listing';

const PID = listingIdFor('p1');
const PLAN = { label: '5 years', downPct: 10, months: 60, extraPct: 0 };
const PHOTO = 'https://x.supabase.co/storage/v1/object/public/properties/partners/acme/1.jpg';
const seedProject = (patch: Record<string, unknown> = {}) => {
  const r = parseProject({ title: 'Nile Tower', description: 'A residential tower on the Nile with a pool.', section: 'sale', kind: 'apartment', country: 'EG', city: 'Cairo', price: 1000, currency: 'USD', images: [PHOTO], installments: [] });
  if (!r.ok) throw new Error(r.error);
  store.set('partnerProjects/p1', { ...r.value, owner: 'acme', company: 'Acme', status: 'pending', ...patch });
};
const send = async (handler: (r: any) => Promise<Response>, body: unknown, query = '') => {
  const res = await handler({ json: async () => body, nextUrl: new URL(`https://x.test/?${query}`) });
  return { status: res.status, body: await res.json() };
};
const act = (action: string, extra: Record<string, unknown> = {}) => send(review, { id: 'p1', action, ...extra });
const patch = (id: string, body: unknown) => send(patchProperty, body, `id=${id}`);
const form = (patch: Record<string, unknown> = {}) => ({ title: 'Edited by admin', location: 'Zamalek, Cairo', price: 1200, currency: 'USD', type: 'buy', propertyType: 'apartment', status: 'available', images: [PHOTO], image: PHOTO, description: 'New text', ...patch });
const project = () => store.get('partnerProjects/p1')!;
const listing = (id = PID) => store.get(`properties/${id}`)!;

beforeEach(() => {
  store.clear();
  store.set('partners/acme', { status: 'approved' });
  store.set('properties/a1', { title: 'Villa', price: 500, currency: 'Pi', type: 'buy', status: 'available', hidden: false });
});

describe('the full edit', () => {
  it('saves the link, the badges and the instalment plans', () => {
    const r = parsePropertyInput(form({ customUrl: 'https://tower.example', featured: true, shariah: true, installments: [PLAN] }));
    expect(r.ok && r.doc).toMatchObject({ customUrl: 'https://tower.example', featured: true, shariah: true, installments: [PLAN] });
  });
  it('refuses a link that is not https and a broken plan', () => {
    expect(parsePropertyInput(form({ customUrl: 'javascript:alert(1)' })).ok).toBe(false);
    expect(parsePropertyInput(form({ installments: [{ downPct: 99, months: 60 }] })).ok).toBe(false);
  });
  it('a currency the platform cannot convert needs the Pi amount', () => {
    expect(parsePropertyInput(form({ currency: 'EUR' })).ok).toBe(false);
    expect(parsePropertyInput(form({ currency: 'EUR', payAmountPi: 900 })).ok).toBe(true);
  });
  it('before publishing: opens the project as a listing, and the approval keeps the changes', async () => {
    seedProject();
    const draft = await send(reviewList, null, 'draft=p1');
    expect(draft.body.property).toMatchObject({ title: 'Nile Tower', type: 'buy', price: 1000 });
    expect((await act('edit', { property: form({ featured: true, customUrl: 'https://tower.example' }) })).status).toBe(200);
    expect(listing()).toBeUndefined();
    expect(project()).toMatchObject({ status: 'pending', title: 'Edited by admin', price: 1200 });
    await act('approve');
    expect(listing()).toMatchObject({ title: 'Edited by admin', location: 'Zamalek, Cairo', price: 1200, featured: true, customUrl: 'https://tower.example' });
  });
  it('after publishing: the listing changes at once', async () => {
    seedProject();
    await act('approve');
    await act('edit', { property: form({ price: 2000 }) });
    expect(listing()).toMatchObject({ title: 'Edited by admin', price: 2000, hidden: false });
  });
  it('from the properties screen: the project follows, so a republish does not undo it', async () => {
    seedProject();
    await act('approve');
    expect((await patch(PID, form({ price: 3000 }))).status).toBe(200);
    expect(project()).toMatchObject({ price: 3000, title: 'Edited by admin' });
    await act('hide');
    await act('restore');
    expect(listing()).toMatchObject({ price: 3000, location: 'Zamalek, Cairo' });
  });
  it('never writes over a partner version that is waiting for review', async () => {
    seedProject();
    await act('approve');
    Object.assign(project(), { status: 'pending', title: 'Partner new version' });
    await patch(PID, form());
    expect(project().title).toBe('Partner new version');
  });
  it('a partner who saves again replaces the admin’s overrides', () => {
    expect(readFileSync('lib/partner-projects-server.ts', 'utf8')).toContain('adminOverride: null');
  });
});

describe('one-click move', () => {
  it('moves an admin listing to each section', async () => {
    Object.assign(store.get('properties/a1')!, { totalShares: 10, installments: [PLAN] });
    for (const s of SECTIONS) {
      expect((await patch('a1', { move: s })).status).toBe(200);
      expect(listing('a1').type).toBe(typeOfSection(s));
    }
  });
  it('refuses a sold listing, tokenization without shares and instalments without a plan', async () => {
    expect((await patch('a1', { move: 'tokenized' })).body.error).toBe('shares_required');
    expect((await patch('a1', { move: 'installment' })).body.error).toBe('plan_required');
    listing('a1');
    store.get('properties/a1')!.status = 'sold';
    expect((await patch('a1', { move: 'rent' })).body.error).toBe('has_sales');
    expect(moveBlocker({ type: 'tokenized', sharesSold: 3, totalShares: 10 }, 'sale')).toBe('has_sales');
    expect((await patch('a1', { move: 'castle' })).status).toBe(400);
  });
  it('moves a published partner listing and its project together', async () => {
    seedProject();
    await act('approve');
    expect((await act('move', { section: 'hotel' })).status).toBe(200);
    expect([listing().type, project().section]).toEqual(['hotel', 'hotel']);
    await patch(PID, { move: 'rent' });
    expect([listing().type, project().section]).toEqual(['rent', 'rent']);
  });
  it('to instalments and back: the listing gives way to the showcase and returns', async () => {
    seedProject({ installments: [PLAN] });
    await act('approve');
    await act('move', { section: 'installment' });
    expect(listing()).toMatchObject({ hidden: true, hiddenBy: 'installment' });
    await act('move', { section: 'sale' });
    expect(listing()).toMatchObject({ hidden: false, type: 'buy' });
  });
  it('leaves a partner version under review alone', async () => {
    seedProject();
    await act('approve');
    project().status = 'pending';
    expect((await patch(PID, { move: 'rent' })).body.error).toBe('review_pending');
  });
  it('both cards have the buttons', () => {
    for (const f of ['properties-tab', 'partner-projects-panel']) {
      const s = readFileSync(`components/admin/${f}.tsx`, 'utf8');
      expect(s).toContain('<SectionSwitch');
      expect(s).toContain("t" + (f === 'properties-tab' ? 'p' : '') + "('fullEdit')");
    }
  });
});

describe('a partner listing hidden for another reason', () => {
  it('a property moved to instalments is edited through its project only', async () => {
    seedProject({ installments: [PLAN] });
    await act('approve');
    await act('move', { section: 'installment' });
    for (const body of [form({ hidden: true }), { patch: { hidden: false } }]) expect((await patch(PID, body)).body.error).toBe('instalment_project');
    expect(project()).toMatchObject({ status: 'approved', section: 'installment' });
  });
  it('saving a listing hidden by a suspension keeps the reason and the project status', async () => {
    seedProject();
    await act('approve');
    Object.assign(store.get(`properties/${PID}`)!, { hidden: true, hiddenBy: 'suspended' });
    await patch(PID, form({ hidden: true }));
    expect(listing()).toMatchObject({ hidden: true, hiddenBy: 'suspended' });
    expect(project().status).toBe('approved');
  });
});

describe('freezing', () => {
  const pay = (id: string) => resolveExpected(id, {}, { newPayment: true });
  it('a frozen listing takes no new payment, but money already sent is still priced', async () => {
    expect((await pay('a1')).amount).toBe(500);
    await patch('a1', { patch: { hidden: true } });
    expect(listing('a1')).toMatchObject({ hidden: true, hiddenBy: 'admin' });
    await expect(pay('a1')).rejects.toBeInstanceOf(BookingInputError);
    expect((await resolveExpected('a1', {}, { allowPast: true })).amount).toBe(500);
    await patch('a1', { patch: { hidden: false } });
    expect((await pay('a1')).amount).toBe(500);
  });
  it('an instalment listing is contact only', async () => {
    Object.assign(store.get('properties/a1')!, { installments: [PLAN] });
    await patch('a1', { move: 'installment' });
    await expect(pay('a1')).rejects.toBeInstanceOf(BookingInputError);
    expect(readFileSync('app/api/payments/approve/route.ts', 'utf8')).toContain('newPayment: true');
  });
  it('freezing a partner listing takes the project out of the showcase too', async () => {
    seedProject();
    await act('approve');
    await patch(PID, { patch: { hidden: true } });
    expect(project().status).toBe('hidden');
    await patch(PID, { patch: { hidden: false } });
    expect(project().status).toBe('approved');
  });
  it('a frozen partner listing stays frozen when edited', async () => {
    seedProject();
    await act('approve');
    await act('hide');
    await act('edit', { property: form() });
    expect(listing().hidden).toBe(true);
  });
});

describe('what buyers already paid for', () => {
  const sellShares = async () => {
    seedProject({ section: 'tokenized', totalShares: 100 });
    await act('approve');
    store.get(`properties/${PID}`)!.sharesSold = 50;
    store.set('share_holdings/pay1', { propertyId: PID, status: 'confirmed', shares: 50 });
  };
  const remove = (id: string) => send(deleteProperty, null, `id=${id}`);
  it('the number of shares is fixed by the first sale, from either screen', async () => {
    await sellShares();
    const more = await patch(PID, form({ type: 'tokenized', totalShares: 1000 }));
    expect(more.status).toBe(400);
    expect(more.body.error).toContain('already sold');
    expect((await act('edit', { property: form({ type: 'tokenized', totalShares: 1000 }) })).body.error).toBe('has_sales');
    expect((await patch(PID, form({ type: 'tokenized', totalShares: 100 }))).status).toBe(200);
    expect(listing()).toMatchObject({ sharesSold: 50, totalShares: 100 });
  });
  it('a listing with records is not deleted; one without them is', async () => {
    await sellShares();
    expect((await remove(PID)).body.error).toBe('delete_has_sales');
    store.set('bookings/b1', { propertyId: 'a1', status: 'cancelled' });
    expect((await remove('a1')).status).toBe(200);
    expect(listing('a1')).toBeUndefined();
    expect(listing()).toBeDefined();
  });
  it('an owned property does not go back on sale; one marked sold by hand may', async () => {
    store.get('properties/a1')!.status = 'sold';
    expect((await patch('a1', { patch: { status: 'available' } })).status).toBe(200);
    store.get('properties/a1')!.status = 'sold';
    store.set('ownerships/pay2', { propertyId: 'a1', status: 'confirmed' });
    expect((await patch('a1', { patch: { status: 'available' } })).body.error).toBe('has_sales');
    expect((await patch('a1', form({ status: 'available' }))).body.error).toBe('has_sales');
    expect(listing('a1').status).toBe('sold');
  });
});
