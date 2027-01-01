// The public page of a building project: what of a unit is shown, the filters, the counts and the floor order. Pure.
import { sectionOfType, type Section } from './property-control';
import { normalizeFloor } from './project-structure';
import { isSubtypeOf, UNIT_TYPES, type UnitSubtype, type UnitType } from './project-units-labels';

type Doc = Record<string, any>;

export const UNIT_STATES = ['available', 'reserved', 'sold'] as const;
export type UnitStateName = (typeof UNIT_STATES)[number];

export type PublicUnit = {
  id: string; code: string; type: UnitType; subtype?: UnitSubtype; building: string; floorCode: string; floor: number; number: number;
  area: number; bedrooms: number; price: number; currency: string; section: Section | null; state: UnitStateName; construction: boolean;
};

/** Null for anything that must not be shown: a hidden unit, or a document that is not a unit. Only these fields leave the server. */
export function toPublicUnit(id: string, d: Doc, reserved = false): PublicUnit | null {
  if (d.hidden === true || typeof d.unitCode !== 'string' || !UNIT_TYPES.includes(d.unitType)) return null;
  const allShares = Number(d.totalShares) > 0 && Number(d.sharesSold) >= Number(d.totalShares);
  const floor = Number(d.floor) || 0;
  return {
    id, code: d.unitCode, type: d.unitType, ...(isSubtypeOf(d.unitSubtype, d.unitType) ? { subtype: d.unitSubtype } : {}),
    building: String(d.building ?? ''), floorCode: String(d.floorCode ?? normalizeFloor(String(floor))), floor, number: Number(d.unitNumber) || 0,
    area: Number(d.areaSqm) || 0, bedrooms: Number(d.bedrooms) || 0, price: Number(d.price) || 0, currency: String(d.currency ?? ''),
    section: sectionOfType(d.type),
    state: d.status === 'sold' || allShares ? 'sold' : reserved ? 'reserved' : 'available',
    construction: d.status === 'under_construction',
  };
}

export const FILTER_KEYS = ['building', 'floorCode', 'type', 'section', 'state'] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type UnitFilter = Partial<Pick<PublicUnit, 'building' | 'floorCode' | 'type' | 'state'>> & { section?: Section };

/** Reads the filters from the address. A value nothing on the page has is ignored. */
export function parseUnitFilter(q: Record<string, unknown>, units: PublicUnit[]): UnitFilter {
  const out: Record<string, unknown> = {};
  for (const key of FILTER_KEYS) {
    const name = key === 'floorCode' ? 'floor' : key;
    const hit = units.map((u) => u[key]).find((v) => !!v && v === q[name]);
    if (hit) out[key] = hit;
  }
  return out as UnitFilter;
}

export const filterUnits = (units: PublicUnit[], f: UnitFilter) => units.filter((u) => FILTER_KEYS.every((k) => !f[k] || u[k] === f[k]));

/** The choices of one filter, given what is chosen before it: building, then floor, then type, status and offer. */
export function filterOptions(units: PublicUnit[], f: UnitFilter, key: FilterKey): string[] {
  const before = Object.fromEntries(FILTER_KEYS.slice(0, FILTER_KEYS.indexOf(key)).map((k) => [k, f[k]])) as UnitFilter;
  const list = filterUnits(units, before);
  const values = [...new Set(list.map((u) => u[key]).filter((v): v is NonNullable<typeof v> => !!v))] as string[];
  if (key !== 'floorCode') return values;
  const level = new Map(list.map((u) => [u.floorCode, u.floor]));
  return values.sort((a, b) => level.get(a)! - level.get(b)!);
}

/** A choice that no longer fits the ones before it is dropped. */
export function fitFilter(units: PublicUnit[], f: UnitFilter): UnitFilter {
  const out: Record<string, unknown> = {};
  for (const k of FILTER_KEYS) if (f[k] && filterOptions(units, out as UnitFilter, k).includes(f[k] as string)) out[k] = f[k];
  return out as UnitFilter;
}

export function unitStats(units: PublicUnit[]) {
  const count = (s: UnitStateName) => units.filter((u) => u.state === s).length;
  return {
    total: units.length, available: count('available'), reserved: count('reserved'), sold: count('sold'),
    types: UNIT_TYPES.map((type) => ({ type, n: units.filter((u) => u.type === type).length })).filter((x) => x.n),
  };
}

export type FloorGroup = { building: string; floorCode: string; floor: number; units: PublicUnit[] };

/** Building by building in the given order; in each the top floor first and basements last; units by their number. */
export function byFloor(units: PublicUnit[], buildings: string[] = []): FloorGroup[] {
  const groups = new Map<string, FloorGroup>();
  for (const u of units) {
    const key = `${u.building}|${u.floorCode}`;
    const g = groups.get(key) ?? { building: u.building, floorCode: u.floorCode, floor: u.floor, units: [] };
    g.units.push(u);
    groups.set(key, g);
  }
  return [...groups.values()]
    .sort((a, b) => buildings.indexOf(a.building) - buildings.indexOf(b.building) || a.building.localeCompare(b.building) || b.floor - a.floor)
    .map((g) => ({ ...g, units: g.units.sort((a, b) => a.number - b.number) }));
}

export const UNIT_PARAM_RE = /^unit-[A-Za-z0-9_-]{1,120}$/;

/** The unit asked for in "?unit=…", or '' when the address asks for none or for something else. */
export function unitParam(search: string): string {
  const v = new URLSearchParams(search).get('unit') ?? '';
  return UNIT_PARAM_RE.test(v) ? v : '';
}
