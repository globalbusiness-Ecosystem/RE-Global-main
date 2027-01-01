import { describe, it, expect } from 'vitest';
import { countCapacity, floorsOf, parseBuildings, parseCapacity, readFloor, type Tally } from '@/lib/project-structure';
import { batchCsv, buildUnitListing, parseProjectInput, parseUnitCode, readUnitsCsv, refreshUnit, unitCodeOf, type Project } from '@/lib/project-units';

const building = (over: Record<string, unknown> = {}) => ({ code: 'MALL', name: { en: 'Mall' }, use: 'commercial', floors: 3, basements: 2, mezzanine: true, customFloors: [{ code: 'ROOF', name: { en: 'Roof' }, above: 3 }], ...over });
const input = (over: Record<string, unknown> = {}) => ({
  name: { en: 'City' }, country: 'EG', city: 'Cairo', address: 'Road 90', floors: 0,
  buildings: [building(), building({ code: 'T1', name: { en: 'Tower' }, use: 'residential', floors: 120 })], ...over,
});
const project = (over: Record<string, unknown> = {}): Project => {
  const r = parseProjectInput(input(over));
  if (!r.ok) throw new Error(r.error);
  return { ...r.fields, shortCode: 'CITY', owner: 'admin', status: 'draft' };
};
const HEAD = 'building,floor,number,type,subtype,area,price,currency,section\n';

describe('buildings and floors', () => {
  it('orders basements, ground, mezzanine, upper floors and custom floors', () => {
    const b = parseBuildings([building()]);
    expect(b.ok && floorsOf(b.buildings[0]).map((f) => f.code)).toEqual(['B2', 'B1', 'G', 'M', '1', '2', '3', 'ROOF']);
  });
  it('reads a floor however it is typed, only where the building has it', () => {
    const p = project();
    expect(['-1', 'b1', '0', 'm', 'f3', 'roof'].map((f) => readFloor(p, 'MALL', f)?.code)).toEqual(['B1', 'B1', 'G', 'M', '3', 'ROOF']);
    expect(readFloor(p, 'T1', '120')?.code).toBe('120');
    expect(readFloor(p, 'MALL', '4')).toBeNull();
    expect(readFloor(p, 'NOPE', 'G')).toBeNull();
  });
  it('refuses a repeated building code and a custom floor that reads like a numbered one', () => {
    expect(parseBuildings([building(), building()])).toEqual({ ok: false, error: 'building' });
    for (const code of ['G', 'M', 'B3', 'F2', 'U001']) expect(parseBuildings([building({ customFloors: [{ code, name: { en: 'x' }, above: 0 }] })]), code).toEqual({ ok: false, error: 'custom_floor' });
  });
});

describe('unit codes with buildings', () => {
  it('carries the building and reads back', () => {
    for (const [floor, code] of [['G', 'CITY-MALL-G-U001'], ['M', 'CITY-MALL-M-U001'], ['B2', 'CITY-MALL-B2-U001'], ['12', 'CITY-MALL-F12-U001'], ['ROOF', 'CITY-MALL-ROOF-U001']]) {
      expect(unitCodeOf('CITY', floor, 1, 'MALL')).toBe(code);
      expect(parseUnitCode('CITY', code)).toEqual({ building: 'MALL', floor, unitNumber: 1 });
    }
    expect(parseUnitCode('CITY', 'CITY-F0-U001')).toEqual({ building: '', floor: 'G', unitNumber: 1 });
  });
  it('a file must name a real building and one of its floors', () => {
    const r = readUnitsCsv(HEAD + 'MALL,M,1,entertainment,cinema,500,100,Pi,rent\n,G,1,commercial,shop,50,100,Pi,sale\nMALL,50,2,commercial,,50,100,Pi,sale\nMALL,G,3,office,cinema,50,100,Pi,sale\n', project());
    expect(r.ok && r.rows.map((x) => x.errors)).toEqual([[], ['building'], ['floor'], ['subtype']]);
  });
  it('allows instalment units only when the project has a plan', () => {
    const row = HEAD + 'MALL,G,1,commercial,,50,100,EGP,installment\n';
    const none = readUnitsCsv(row, project());
    expect(none.ok && none.rows[0].errors).toEqual(['section_installment']);
    const some = readUnitsCsv(row, project({ installments: [{ label: 'A', downPct: 10, months: 60, extraPct: 0 }] }));
    expect(some.ok && some.rows[0].errors).toEqual([]);
  });
});

describe('capacity', () => {
  const p = project();
  const tally: Tally[] = [{ building: 'MALL', floor: 'G', type: 'commercial', n: 3, last: 3 }, { building: 'T1', floor: '5', type: 'residential', n: 2, last: 2 }];
  it('counts planned, added and remaining, never below zero', () => {
    const plan = parseCapacity([{ building: 'MALL', floor: 'g', type: 'commercial', count: 2 }, { building: 'T1', type: 'residential', count: 10 }], p);
    expect(plan.ok).toBe(true);
    const c = countCapacity(plan.ok ? plan.rows : [], tally);
    expect(c.rows.map((x) => [x.added, x.remaining])).toEqual([[3, 0], [2, 8]]);
    expect(c.total).toEqual({ planned: 12, added: 5, remaining: 8 });
  });
  it('refuses rows that would count a unit twice', () => {
    expect(parseCapacity([{ building: 'MALL', type: 'commercial', count: 5 }, { building: 'MALL', floor: 'G', type: 'commercial', count: 2 }], p)).toEqual({ ok: false, error: 'capacity_overlap' });
  });
});

describe('what a unit takes from its project', () => {
  const p = project({
    lat: '30.01', lng: '31.4', images: ['https://x.test/a.jpg'], description: 'A city.', featured: true, shariah: true,
    amenities: { ac: true, elevator: true }, videoUrl: 'https://youtu.be/dQw4w9WgXcQ', brochureUrl: 'https://x.test/b.pdf',
    translations: { fr: { description: 'Une ville.', location: 'Route 90' } },
  });
  const read = readUnitsCsv(HEAD + 'MALL,G,1,commercial,shop,50,100,Pi,sale\n', p);
  const built = buildUnitListing(p, 'p1', read.ok ? read.rows[0].unit! : ({} as never));
  const doc = built.ok ? built.doc : {};
  it('has the position, media, features and translations', () => {
    expect(doc).toMatchObject({ lat: 30.01, lng: 31.4, featured: true, shariah: true, videoUrl: p.videoUrl, brochureUrl: p.brochureUrl, building: 'MALL', floorCode: 'G', unitSubtype: 'shop' });
    expect(doc.amenities).toMatchObject({ ac: true, elevator: true, pool: false });
    expect((doc.translations as any).fr).toMatchObject({ description: 'Une ville.' });
    expect((doc.translations as any).fr.location).toContain('Route 90');
  });
  it('an update changes the shared content and keeps the price and the offer', () => {
    const next = refreshUnit({ ...p, brochureUrl: '', featured: false }, 'p1', { ...doc, price: 777, hidden: true, hiddenBy: 'project' });
    expect(next).toMatchObject({ price: 777, type: 'buy', hidden: true, featured: false });
    expect(next).not.toHaveProperty('brochureUrl');
  });
  it('refuses bad project values', () => {
    const bad = (over: Record<string, unknown>) => { const r = parseProjectInput(input(over)); return r.ok ? 'ok' : r.error; };
    expect(bad({ lat: '30' })).toBe('coords');
    expect(bad({ videoUrl: 'javascript:alert(1)' })).toBe('video');
    expect(bad({ brochureUrl: 'http://x.test/a.pdf' })).toBe('link');
    expect(bad({ progress: 101 })).toBe('progress');
    expect(bad({ images: Array(9).fill('https://x.test/a.jpg') })).toBe('images');
  });
});

describe('quick batch', () => {
  it('makes numbered units on every chosen floor, through the same checks', () => {
    const csv = batchCsv({ building: 'T1', floors: ['1', '2'], type: 'residential', subtype: 'apartment', perFloor: 3, start: null, area: '90', price: '1000', currency: 'Pi', section: 'sale', bedrooms: '2', bathrooms: '1', payAmountPi: '', totalShares: '' }, (f) => (f === '2' ? 5 : 1));
    const r = readUnitsCsv(csv, project());
    expect(r.ok && r.rows.map((x) => x.code)).toEqual(['CITY-T1-F1-U001', 'CITY-T1-F1-U002', 'CITY-T1-F1-U003', 'CITY-T1-F2-U005', 'CITY-T1-F2-U006', 'CITY-T1-F2-U007']);
    expect(r.ok && r.rows.every((x) => !x.errors.length)).toBe(true);
  });
});
