import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

// A small in-memory Firestore: enough for the routes under test.
const store = new Map<string, Record<string, any>>();
const snap = (path: string) => ({ id: path.split('/')[1], exists: store.has(path), data: () => store.get(path) });
const docRef = (col: string, id: string) => {
  const path = `${col}/${id}`;
  return {
    id, get: async () => snap(path),
    set: async (v: any) => void store.set(path, v),
    update: async (v: any) => void store.set(path, { ...store.get(path), ...v }),
  };
};
vi.mock('@/lib/firebase-admin', () => ({
  adminDb: {
    collection: (c: string) => ({ doc: (id: string) => docRef(c, id) }),
    runTransaction: async (fn: (tx: any) => unknown) => fn({ get: (r: any) => r.get(), set: (r: any, v: any) => r.set(v), update: (r: any, v: any) => r.update(v) }),
  },
}));
vi.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => ({ toMillis: () => 1000 }) } }));
vi.mock('@/lib/admin-guard', () => ({ isAdminRequest: async () => true }));
vi.mock('@/lib/admin-audit', () => ({ logAdmin: async () => {} }));
vi.mock('@/lib/partners-server', () => ({ getPartner: async (u: string) => store.get(`partners/${u}`) ?? null }));
const translate = vi.fn();
vi.mock('@/lib/listing-translate-server', () => ({ translateListing: (...a: unknown[]) => translate(...a) }));
vi.mock('@/lib/pi-auth', () => ({ verifyPiAccessToken: async () => ({ uid: 'u', username: 'acme' }), AuthError: class extends Error { status = 401; } }));
vi.mock('@/lib/rate-guard', () => ({ rateLimited: async () => null }));
const uploaded = vi.fn(async (path: string, _bytes: Buffer, _type: string) => `https://x.supabase.co/storage/v1/object/public/properties/${path}`);
vi.mock('@/lib/supabase-storage', () => ({ uploadToSupabase: (p: string, b: Buffer, t: string) => uploaded(p, b, t) }));

import { PUT as review } from '@/app/api/admin/partner-projects/route';
import { POST as upload } from '@/app/api/partners/upload/route';
import { parseProject, statusAfterSave } from '@/lib/partner-projects';
import { listingIdFor } from '@/lib/partner-listing';
import { toPublicListing } from '@/lib/public-listings';

const PHOTOS = ['https://x.supabase.co/storage/v1/object/public/properties/partners/acme/1.jpg', 'https://x.supabase.co/storage/v1/object/public/properties/partners/acme/2.jpg'];
const input = (patch: Record<string, unknown> = {}) => ({
  title: 'برج النيل', description: 'برج سكني من 20 طابقا على كورنيش النيل مع مسبح.', section: 'sale', kind: 'apartment',
  country: 'EG', city: 'Cairo', price: 250000, currency: 'USD', images: PHOTOS, contact: '', installments: [], ...patch,
});
const full = {
  address: '12 Corniche St', area: '185.5', bedrooms: '3', bathrooms: '2', condition: 'under_construction', amenities: { pool: true, gym: true, evil: true },
  shariah: true, tourUrl: 'https://youtu.be/dQw4w9WgXcQ', brochureUrl: 'https://x.supabase.co/storage/v1/object/public/properties/partners/acme/b.pdf', lat: '30.05', lng: '31.23',
};
const parsed = (patch: Record<string, unknown> = {}) => {
  const r = parseProject(input(patch));
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const act = async (action: string, extra: Record<string, unknown> = {}) => {
  const res = await review({ json: async () => ({ id: 'p1', action, ...extra }) } as any);
  return { status: res.status, body: await res.json() };
};
const project = () => store.get('partnerProjects/p1')!;
const listing = () => store.get(`properties/${listingIdFor('p1')}`)!;
const seed = (patch: Record<string, unknown> = {}) => store.set('partnerProjects/p1', { ...parsed(patch), owner: 'acme', company: 'Acme', status: 'pending' });

beforeEach(() => {
  store.clear();
  translate.mockReset();
  translate.mockResolvedValue({ en: { title: 'Nile Tower', description: 'A tower.', location: 'Corniche, Cairo' }, ar: { title: 'برج النيل' }, fr: { title: 'Tour du Nil' } });
  store.set('partners/acme', { status: 'approved' });
});

describe('the partner form has the admin form’s fields', () => {
  it('reads the details, features, links and position', () => {
    const v = parsed(full);
    expect(v).toMatchObject({ address: '12 Corniche St', area: 185.5, bedrooms: 3, bathrooms: 2, condition: 'under_construction', shariah: true, lat: 30.05, lng: 31.23 });
    expect(v.amenities).toEqual({ pool: true, gym: true, parking: false, security: false, ac: false, elevator: false });
  });
  it('keeps them all optional', () => {
    expect(parsed()).toMatchObject({ area: 0, condition: 'available', tourUrl: '', lat: null, stay: {} });
  });
  it('refuses bad values', () => {
    const bad = (patch: Record<string, unknown>) => { const r = parseProject(input(patch)); return r.ok ? 'ok' : r.error; };
    expect(bad({ area: -1 })).toBe('specs');
    expect(bad({ bedrooms: 2.5 })).toBe('specs');
    expect(bad({ condition: 'sold' })).toBe('condition');
    expect(bad({ tourUrl: 'javascript:alert(1)' })).toBe('tour');
    expect(bad({ brochureUrl: 'http://x.test/a.pdf' })).toBe('brochure');
    expect(bad({ lat: '30' })).toBe('coords');
    expect(bad({ section: 'hotel', stay: { checkInTime: '25:00' } })).toBe('stay');
  });
  it('keeps stay facts only where nights are booked', () => {
    const stay = { checkInTime: '14:00', maxGuests: '4', minNights: '2' };
    expect(parsed({ section: 'hotel', stay }).stay).toEqual({ checkInTime: '14:00', maxGuests: 4, minNights: 2 });
    expect(parsed({ section: 'rent', stay }).stay).toEqual({ checkInTime: '14:00', maxGuests: 4 });
    expect(parsed({ section: 'sale', stay }).stay).toEqual({});
  });
  it('shows a field for each of them', () => {
    const form = readFileSync('components/partners/partner-project-form.tsx', 'utf8');
    for (const k of ['address', 'area', 'bedrooms', 'bathrooms', 'tourUrl', 'lat', 'lng', 'checkInTime', 'maxNights']) expect(form).toContain(`field('${k}'`);
    for (const s of ['CONDITIONS.map(', 'AMENITY_KEYS.map(', 'setShariah', 'uploadBrochure', "pp('fTokenize'"]) expect(form).toContain(s);
  });
});

describe('publishing carries everything to the listing', () => {
  it('details, features, video, brochure and map position', async () => {
    seed(full);
    expect((await act('approve')).status).toBe(200);
    expect(listing()).toMatchObject({ area: 185.5, bedrooms: 3, bathrooms: 2, status: 'under_construction', shariah: true, images: PHOTOS, lat: 30.05, lng: 31.23, videoUrl: full.tourUrl, vrUrl: '', brochureUrl: full.brochureUrl });
    expect(listing().amenities).toMatchObject({ pool: true, gym: true });
  });
  it('a link that is not a video is the 360 tour', async () => {
    seed({ tourUrl: 'https://cdn.example.com/pano.jpg' });
    await act('approve');
    expect(listing().vrUrl).toBe('https://cdn.example.com/pano.jpg');
    expect(listing().videoUrl).toBeUndefined();
  });
  it('the detail windows show the extra facts', () => {
    for (const p of ['buy', 'rent', 'hotel', 'tokenized']) expect(readFileSync(`components/pages/${p}-page.tsx`, 'utf8')).toContain('<ListingExtras info={prop}');
  });
  it('the admin form keeps what only partner listings have', () => {
    expect(readFileSync('app/api/admin/properties/route.ts', 'utf8')).toContain("'partner', 'brochureUrl', 'videoUrl'");
  });
});

describe('automatic translation', () => {
  it('translates into the seven languages on approval', async () => {
    seed();
    expect((await act('approve')).body).toMatchObject({ translated: true });
    expect(translate.mock.calls[0][1]).toEqual(['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh']);
    expect(listing()).toMatchObject({ title: 'Nile Tower', titleAr: 'برج النيل', translations: { fr: { title: 'Tour du Nil' } } });
    expect(toPublicListing('x', listing())?.translations.fr?.title).toBe('Tour du Nil');
    expect(project().translations.fr.title).toBe('Tour du Nil');
  });
  it('a failure never blocks publishing, and the admin is told', async () => {
    translate.mockRejectedValue(new Error('down'));
    seed();
    expect((await act('approve')).body).toMatchObject({ ok: true, translated: false });
    expect(listing()).toMatchObject({ title: 'برج النيل', hidden: false });
  });
  it('a translation of text the partner has since changed is not used', async () => {
    seed();
    translate.mockImplementation(async () => { project().title = 'New name'; return { en: { title: 'Old name' } }; });
    await act('approve');
    expect(listing().title).toBe('New name');
  });
  it('is not asked for when rejecting', async () => {
    seed();
    await act('reject', { note: 'no' });
    expect(translate).not.toHaveBeenCalled();
  });
});

describe('asking for missing information', () => {
  it('needs a note, publishes nothing and keeps the note until the project is sent again', async () => {
    seed();
    expect((await act('request_info')).status).toBe(400);
    expect((await act('request_info', { note: 'Add the area' })).body).toMatchObject({ status: 'needs_info' });
    expect(project()).toMatchObject({ status: 'needs_info', note: 'Add the area' });
    expect(listing()).toBeUndefined();
    expect((await act('approve')).status).toBe(409);
    expect(statusAfterSave('needs_info', false)).toBe('needs_info');
    expect(statusAfterSave('needs_info', true)).toBe('pending');
  });
  it('the partner sees it as a warning they can act on, and the admin has the button', () => {
    const mine = readFileSync('components/partners/partner-projects.tsx', 'utf8');
    expect(mine).toContain("p.status === 'needs_info'");
    expect(mine).toContain('amber');
    expect(readFileSync('components/admin/partner-projects-panel.tsx', 'utf8')).toContain("action: 'request_info'");
  });
});

describe('brochure upload', () => {
  const send = async (bytes: string, kind?: string) => {
    const form = new FormData();
    if (kind) form.append('kind', kind);
    form.append('file', new File([bytes], 'a.pdf', { type: 'application/pdf' }));
    const res = await upload({ headers: new Headers({ authorization: 'Bearer t' }), formData: async () => form } as any);
    return res.status;
  };
  it('accepts a real PDF only as a brochure', async () => {
    expect(await send('%PDF-1.7 hello', 'brochure')).toBe(200);
    expect(uploaded.mock.calls[0][0]).toMatch(/^partners\/acme\/.+\.pdf$/);
    expect(await send('<script>', 'brochure')).toBe(400);
    expect(await send('%PDF-1.7 hello')).toBe(400);
  });
});
