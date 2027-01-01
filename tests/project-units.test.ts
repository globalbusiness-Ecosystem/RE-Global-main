import { describe, it, expect, beforeEach, vi } from 'vitest';

// A small in-memory Firestore: documents by path, transactions run one at a time.
const db = vi.hoisted(() => {
  const docs = new Map<string, any>();
  let auto = 0;
  let queue: Promise<unknown> = Promise.resolve();
  const snap = (path: string) => ({ id: path.split('/')[1], ref: ref(path), exists: docs.has(path), data: () => docs.get(path) });
  const ref = (path: string): any => ({ id: path.split('/')[1], path, get: async () => snap(path), update: async (v: any) => { docs.set(path, { ...docs.get(path), ...v }); } });
  const query = (col: string, filters: [string, string, unknown][] = []): any => ({
    where: (f: string, op: string, v: unknown) => query(col, [...filters, [f, op, v]]),
    limit: () => query(col, filters),
    get: async () => {
      const found = [...docs.keys()].filter((k) => k.startsWith(`${col}/`) && filters.every(([f, op, v]) => (op === '!=' ? docs.get(k)[f] !== undefined && docs.get(k)[f] !== v : docs.get(k)[f] === v)));
      return { docs: found.map(snap) };
    },
    doc: (id?: string) => ref(`${col}/${id ?? `auto${++auto}`}`),
  });
  const tx = { get: (x: any) => x.get(), set: (r: any, v: any) => { docs.set(r.path, v); }, update: (r: any, v: any) => { docs.set(r.path, { ...docs.get(r.path), ...v }); } };
  return {
    docs,
    reset: () => { docs.clear(); auto = 0; },
    adminDb: {
      collection: (c: string) => query(c),
      runTransaction: (fn: (t: typeof tx) => Promise<unknown>) => { const run = queue.then(() => fn(tx)); queue = run.catch(() => undefined); return run; },
    },
  };
});
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase-admin', () => ({ adminDb: db.adminDb }));

import { createProject, editProject, importUnits, listProjects, syncUnits, setProjectVisible, setUnitListingsSuspended, unitMayShow } from '@/lib/projects-server';
import { parseCsv, parseUnitCode, readUnitsCsv, unitCodeOf, unitProtection, type UnitState } from '@/lib/project-units';

const HEAD = 'floor,number,type,area,price,currency,section\n';
const ONE = HEAD + '2,5,clinic,80,1000,Pi,sale\n';
const ID = 'unit-auto1-NILE-F2-U005';
const project = (over: Record<string, unknown> = {}) => ({ shortCode: 'NILE', name: { en: 'Nile Tower' }, country: 'EG', city: 'Cairo', floors: 5, images: ['https://x.test/a.jpg'], ...over });
const unit = () => db.docs.get(`properties/${ID}`);
const load = (csv: string, confirm = true, hidden = true) => importUnits('auto1', csv, { confirm, hidden });

beforeEach(() => db.reset());

describe('unit codes are unique', () => {
  it('builds and reads the code format', () => {
    expect(unitCodeOf('NILE', 0, 7)).toBe('NILE-F0-U007');
    expect(parseUnitCode('NILE', 'NILE-F12-U100')).toEqual({ building: '', floor: '12', unitNumber: 100 });
    expect(unitCodeOf('NILE', -2, 7)).toBe('NILE-B2-U007');
    expect(parseUnitCode('NILE', 'NILE-B2-U007')).toEqual({ building: '', floor: 'B2', unitNumber: 7 });
    for (const bad of ['NILE-B0-U001', 'NILE-F-1-U001', 'OTHER-F1-U001', 'NILE-F01-U001', 'NILE-F1-U000', 'NILE-F1-U1']) expect(parseUnitCode('NILE', bad), bad).toBeNull();
  });
  it('two projects never share a short code, also when created at the same moment', async () => {
    const [a, b] = await Promise.all([createProject(project()), createProject(project({ shortCode: 'nile' }))]);
    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ ok: false, error: 'short_code_taken' });
  });
  it('a code repeated in the file is an error, and importing again updates the same unit', async () => {
    await createProject(project());
    const twice = await load(ONE + '2,5,office,90,2000,Pi,sale\n', false);
    expect(twice.ok && twice.rows.map((r) => r.errors)).toEqual([[], ['duplicate']]);
    await load(ONE);
    const again = await load(ONE.replace(',1000,', ',1500,'));
    expect(again).toMatchObject({ ok: true, created: 0, updated: 1 });
    expect([...db.docs.keys()].filter((k) => k.startsWith('properties/'))).toEqual([`properties/${ID}`]);
    expect(unit()).toMatchObject({ price: 1500, unitCode: 'NILE-F2-U005', unitType: 'clinic', floor: 2, unitNumber: 5, areaSqm: 80, projectId: 'auto1', type: 'buy', hidden: true });
  });
});

describe('the CSV dry run', () => {
  const p = { shortCode: 'NILE', floors: 5 };
  it('accepts basement floors only as deep as the project has them', () => {
    const csv = HEAD + '-1,1,parking,12,100,Pi,sale\n-2,1,parking,12,100,Pi,sale\n-3,1,parking,12,100,Pi,sale\n';
    const r = readUnitsCsv(csv, { ...p, basements: 2 });
    expect(r.ok && r.rows.map((x) => [x.code, x.errors])).toEqual([['NILE-B1-U001', []], ['NILE-B2-U001', []], ['NILE-B3-U001', ['floor']]]);
    const none = readUnitsCsv(HEAD + '-1,1,parking,12,100,Pi,sale\n', p);
    expect(none.ok && none.rows[0].errors).toEqual(['floor']);
  });
  it('reads quoted cells and keeps line numbers', () => {
    expect(parseCsv('\uFEFFa,"b, ""c"""\r\n\r\nd,e')).toEqual([{ line: 1, cells: ['a', 'b, "c"'] }, { line: 3, cells: ['d', 'e'] }]);
  });
  it('names the errors of each row and keeps the good rows', () => {
    const r = readUnitsCsv(HEAD + '1,1,office,50,100,USD,rent\n9,0,castle,-1,0,XXX,installment\n1,2,parking,12,100,EUR,tokenized\n', p);
    expect(r.ok && r.rows.map((x) => x.errors)).toEqual([
      [],
      ['floor', 'number', 'type', 'area', 'price', 'currency', 'section_installment'],
      ['pay_pi', 'shares'],
    ]);
  });
  it('checks a given code against the floor and number', () => {
    const r = readUnitsCsv('code,floor,type,area,price,currency,section\nNILE-F1-U001,2,office,50,100,Pi,sale\nX-1,,office,50,100,Pi,sale\n', p);
    expect(r.ok && r.rows.map((x) => x.errors)).toEqual([['code_mismatch'], ['code_format']]);
  });
  it('refuses a bad file as a whole', () => {
    expect(readUnitsCsv('', p)).toEqual({ ok: false, error: 'empty' });
    expect(readUnitsCsv('floor,number,area\n1,1,5\n', p)).toEqual({ ok: false, error: 'bad_header' });
    expect(readUnitsCsv(HEAD + '1,1,office,50,100,Pi,sale\n'.repeat(501), p)).toEqual({ ok: false, error: 'too_many' });
  });
  it('imports a basement parking space', async () => {
    await createProject(project({ basements: 1 }));
    await load('code,type,area,price,currency,section\nNILE-B1-U001,parking,12,100,Pi,sale\n');
    expect(db.docs.get('properties/unit-auto1-NILE-B1-U001')).toMatchObject({ floor: -1, unitType: 'parking' });
  });
  it('writes nothing', async () => {
    await createProject(project());
    expect(await load(ONE, false)).toMatchObject({ ok: true, created: 1, written: false });
    expect(unit()).toBeUndefined();
  });
});

describe('a taken unit is never written over', () => {
  const later = Date.now() + 60_000;
  const cases: [string, () => void, string][] = [
    ['sold', () => db.docs.set(`properties/${ID}`, { ...unit(), status: 'sold' }), 'protected_sold'],
    ['owned on record', () => db.docs.set('ownerships/p1', { propertyId: ID, status: 'confirmed' }), 'protected_sold'],
    ['partly sold as shares', () => db.docs.set(`properties/${ID}`, { ...unit(), sharesSold: 1 }), 'protected_sold'],
    ['rented', () => db.docs.set('bookings/p1', { propertyId: ID, status: 'confirmed' }), 'protected_rented'],
    ['reserved', () => db.docs.set(`property_reservations/${ID}`, { expiresAt: { toMillis: () => later } }), 'protected_reserved'],
    ['shares held', () => db.docs.set(`share_holds/${ID}`, { holds: [{ expiresAtMs: later }] }), 'protected_reserved'],
    ['dates held', () => db.docs.set(`booking_calendars/${ID}`, { ranges: [{ start: '2027-03-01', end: '2027-03-03', status: 'hold', expiresAtMs: later }] }), 'protected_reserved'],
  ];
  for (const [name, take, why] of cases) {
    it(name, async () => {
      await createProject(project());
      await load(ONE);
      take();
      const before = JSON.stringify(unit());
      const r = await load(ONE.replace(',1000,', ',1,'));
      expect(r).toMatchObject({ ok: true, updated: 0, skipped: 1 });
      expect(r.ok && r.rows[0].errors).toEqual([why]);
      expect(JSON.stringify(unit())).toBe(before);
    });
  }
  it('an expired hold and a cancelled booking do not protect', () => {
    const s: UnitState = { listing: { status: 'available' }, reservationExpiresAtMs: 5, shareHolds: [], dates: [], records: { ownerships: false, share_holdings: false, bookings: false } };
    expect(unitProtection(s, 10)).toBeNull();
  });
});

describe('publishing and partner approval', () => {
  const partner = (status: string) => db.docs.set('partners/sam', { status, company: 'Sam Co' });

  it('units stay hidden until the project is published; an admin freeze stays', async () => {
    await createProject(project());
    await load(ONE + '3,1,office,90,2000,Pi,sale\n');
    expect(await unitMayShow(ID)).toBe(false);
    db.docs.set('properties/unit-auto1-NILE-F3-U001', { ...db.docs.get('properties/unit-auto1-NILE-F3-U001'), hiddenBy: 'admin' });
    expect(await setProjectVisible('auto1', true)).toMatchObject({ ok: true, changed: 1 });
    expect(unit().hidden).toBe(false);
    expect(db.docs.get('properties/unit-auto1-NILE-F3-U001').hidden).toBe(true);
    expect(await unitMayShow(ID)).toBe(true);
  });
  it('only an approved partner can own a project; suspension hides the units and reinstating shows them', async () => {
    expect(await createProject(project({ owner: 'sam' }))).toMatchObject({ ok: false, error: 'partner_inactive' });
    partner('approved');
    db.reset(); partner('approved');
    await createProject(project({ owner: 'sam' }));
    expect(db.docs.get('projects/auto1').status).toBe('pending');
    await load(ONE, true, false); // not approved yet: hidden even when asked to show
    expect(unit()).toMatchObject({ hidden: true, partner: { username: 'sam', company: 'Sam Co', projectId: 'auto1' } });
    await setProjectVisible('auto1', true);
    await setUnitListingsSuspended('sam', true);
    partner('suspended');
    expect(unit()).toMatchObject({ hidden: true, hiddenBy: 'suspended' });
    expect(await setProjectVisible('auto1', true)).toMatchObject({ ok: false, error: 'partner_inactive' });
    expect(await unitMayShow(ID)).toBe(false);
    await load(HEAD + '4,1,office,90,2000,Pi,sale\n'); // imported hidden while suspended
    partner('approved');
    await setUnitListingsSuspended('sam', false);
    expect(unit().hidden).toBe(false);
    expect(db.docs.get('properties/unit-auto1-NILE-F4-U001')).toMatchObject({ hidden: true, hiddenBy: 'project' });
  });
});

describe('a project with buildings', () => {
  const mall = { code: 'MALL', name: { en: 'Mall' }, use: 'commercial', floors: 2, basements: 0 };
  const row = 'building,floor,number,type,area,price,currency,section\nMALL,G,1,commercial,80,1000,Pi,sale\n';
  const id = 'unit-auto1-NILE-MALL-G-U001';
  const make = () => createProject(project({ buildings: [mall] }));

  it('counts units by place, and a batch never writes over an existing code', async () => {
    await make();
    await load(row);
    const again = await importUnits('auto1', row.replace(',1000,', ',9,'), { confirm: true, hidden: true, createOnly: true });
    expect(again.ok && again.rows[0].errors).toEqual(['exists']);
    expect(db.docs.get(`properties/${id}`).price).toBe(1000);
    expect((await listProjects())[0].tally).toEqual([{ building: 'MALL', floor: 'G', type: 'commercial', n: 1, last: 1 }]);
  });
  it('keeps a building and floors that have units', async () => {
    await make();
    await load(row);
    expect(await editProject('auto1', project())).toMatchObject({ ok: false, error: 'in_use' });
    expect(await editProject('auto1', project({ buildings: [{ ...mall, floors: 0 }] }))).toEqual({ ok: true });
  });
  it('gives units the new project details, but leaves a sold one alone', async () => {
    await make();
    await load(row + 'MALL,1,1,commercial,80,1000,Pi,sale\n');
    db.docs.set(`properties/${id}`, { ...db.docs.get(`properties/${id}`), status: 'sold' });
    await editProject('auto1', project({ buildings: [mall], lat: 30, lng: 31, amenities: { elevator: true } }));
    expect(await syncUnits('auto1')).toEqual({ ok: true, changed: 1, skipped: 1 });
    expect(db.docs.get(`properties/${id}`).lat).toBeUndefined();
    expect(db.docs.get('properties/unit-auto1-NILE-MALL-F1-U001')).toMatchObject({ lat: 30, lng: 31, price: 1000, hidden: true, amenities: { elevator: true } });
  });
});
