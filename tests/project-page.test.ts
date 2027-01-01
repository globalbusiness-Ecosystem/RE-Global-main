import { describe, it, expect, beforeEach, vi } from 'vitest';

const db = vi.hoisted(() => {
  const docs = new Map<string, any>();
  const state = { broken: false };
  const snap = (path: string) => ({ id: path.split('/')[1], exists: docs.has(path), data: () => docs.get(path) });
  const query = (col: string, filters: [string, unknown][] = []): any => ({
    where: (f: string, _op: string, v: unknown) => query(col, [...filters, [f, v]]),
    limit: () => query(col, filters),
    doc: (id: string) => ({ get: async () => { if (state.broken) throw new Error('down'); return snap(`${col}/${id}`); } }),
    get: async () => {
      if (state.broken) throw new Error('down');
      return { docs: [...docs.keys()].filter((k) => k.startsWith(`${col}/`) && filters.every(([f, v]) => docs.get(k)[f] === v)).map(snap) };
    },
  });
  const getAll = async (...refs: { get: () => Promise<unknown> }[]) => Promise.all(refs.map((r) => r.get()));
  return { docs, state, adminDb: { collection: (c: string) => query(c), getAll } };
});
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase-admin', () => ({ adminDb: db.adminDb }));

import { getPublicProject, listPublicProjectIds, projectOfUnit } from '@/lib/project-page-server';
import { byFloor, filterOptions, filterUnits, fitFilter, parseUnitFilter, toPublicUnit, unitParam, unitStats, type PublicUnit } from '@/lib/project-page';
import { PAGE_TEXT, SECTION_NAMES, STATE_NAMES } from '@/lib/project-page-labels';
import { sitemapEntries } from '@/lib/sitemap-entries';

const unit = (floor: number, n: number, over: Record<string, unknown> = {}) => ({
  projectId: 'p1', unitCode: `N-F${floor}-U${n}`, unitType: 'office', floor, unitNumber: n, areaSqm: 50, price: 10, currency: 'Pi', type: 'buy', status: 'available', ...over,
});
const put = (id: string, u: Record<string, unknown>) => db.docs.set(`properties/${id}`, u);

beforeEach(() => {
  db.docs.clear();
  db.state.broken = false;
  db.docs.set('projects/p1', { status: 'approved', owner: 'sam', company: 'Sam Co', name: { en: 'Nile' } });
  db.docs.set('partners/sam', { status: 'approved' });
  put('unit-p1-a', unit(1, 1, { soldTo: 'buyer', partner: { username: 'sam' } }));
  put('unit-p1-b', unit(2, 1, { hidden: true }));
});

describe('what the public sees', () => {
  it('only visible units, and only their public fields', async () => {
    const p = await getPublicProject('p1');
    expect(p?.units.map((u) => u.id)).toEqual(['unit-p1-a']);
    expect(JSON.stringify(p)).not.toMatch(/buyer|"owner"|soldTo/);
    expect(await projectOfUnit('unit-p1-a')).toBe('p1');
    expect(await projectOfUnit('unit-p1-b')).toBeNull();
    expect(await listPublicProjectIds()).toEqual(['p1']);
  });
  for (const [name, change] of [
    ['a project that is not published', () => db.docs.set('projects/p1', { ...db.docs.get('projects/p1'), status: 'pending' })],
    ['a hidden project', () => db.docs.set('projects/p1', { ...db.docs.get('projects/p1'), status: 'hidden' })],
    ['a suspended partner', () => db.docs.set('partners/sam', { status: 'suspended' })],
    ['a database that cannot be read', () => { db.state.broken = true; }],
  ] as [string, () => void][]) {
    it(`nothing for ${name}`, async () => {
      change();
      expect(await getPublicProject('p1')).toBeNull();
      expect(await projectOfUnit('unit-p1-a')).toBeNull();
      expect(await listPublicProjectIds()).toEqual([]);
    });
  }
});

describe('reserved units', () => {
  it('shows a unit held for a buyer as reserved until the hold ends', async () => {
    db.docs.set('property_reservations/unit-p1-a', { uid: 'x', expiresAt: { toMillis: () => Date.now() + 60_000 } });
    const held = await getPublicProject('p1');
    expect(held?.units[0].state).toBe('reserved');
    expect(JSON.stringify(held)).not.toContain('uid');
    db.docs.set('property_reservations/unit-p1-a', { uid: 'x', expiresAt: { toMillis: () => 1 } });
    expect((await getPublicProject('p1'))?.units[0].state).toBe('available');
  });
});

describe('the explorer choices', () => {
  const units = [
    unit(1, 1, { building: 'A' }), unit(2, 1, { building: 'A', unitType: 'clinic' }), unit(9, 1, { building: 'B' }),
  ].map((u, i) => toPublicUnit(`u${i}`, u) as PublicUnit);
  it('offers only the floors of the chosen building and drops a choice that no longer fits', () => {
    expect(filterOptions(units, { building: 'A' }, 'floorCode')).toEqual(['1', '2']);
    expect(fitFilter(units, { building: 'B', floorCode: '2' })).toEqual({ building: 'B' });
  });
  it('groups by building in the project order and counts', () => {
    expect(byFloor(units, ['B', 'A']).map((g) => `${g.building}${g.floorCode}`)).toEqual(['B9', 'A2', 'A1']);
    expect(unitStats(units)).toMatchObject({ total: 3, available: 3, reserved: 0, sold: 0 });
  });
});

describe('floors and filters', () => {
  const units = [unit(0, 2), unit(-1, 1, { unitType: 'parking', type: 'rent' }), unit(3, 1, { status: 'sold' }), unit(0, 1)]
    .map((u, i) => toPublicUnit(`u${i}`, u) as PublicUnit);
  it('shows the top floor first and basements last', () => {
    expect(byFloor(units).map((f) => [f.floor, f.units.map((u) => u.number)])).toEqual([[3, [1]], [0, [1, 2]], [-1, [1]]]);
  });
  it('filters by type, offer and status, and ignores values nothing has', () => {
    expect(filterUnits(units, parseUnitFilter({ type: 'parking', section: 'rent' }, units)).map((u) => u.id)).toEqual(['u1']);
    expect(filterUnits(units, parseUnitFilter({ state: 'sold' }, units)).map((u) => u.id)).toEqual(['u2']);
    expect(filterUnits(units, parseUnitFilter({ type: 'castle', state: ['sold'], section: '' }, units))).toHaveLength(4);
  });
  it('counts a unit whose shares are all sold as sold', () => {
    expect(toPublicUnit('x', unit(1, 1, { type: 'tokenized', totalShares: 4, sharesSold: 4 }))?.state).toBe('sold');
  });
});

describe('the link into the app', () => {
  it('takes only a unit id', () => {
    expect(unitParam('?unit=unit-p1-N-F1-U001')).toBe('unit-p1-N-F1-U001');
    for (const bad of ['', '?unit=abc', '?unit=unit-../x', '?unit=unit-a%2Fb', `?unit=unit-${'a'.repeat(200)}`]) expect(unitParam(bad), bad).toBe('');
  });
  it('the sitemap lists public projects', () => {
    expect(sitemapEntries('https://x.test', [], ['p1']).map((e) => e.url)).toContain('https://x.test/projects/p1');
  });
  it('every text of the page exists in the seven languages', () => {
    for (const row of [...Object.values(PAGE_TEXT), ...Object.values(SECTION_NAMES), ...Object.values(STATE_NAMES)]) {
      expect(Object.values(row).filter(Boolean)).toHaveLength(7);
    }
  });
});
