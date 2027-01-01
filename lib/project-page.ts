// The public page of a building project: what of a unit is shown, the filters and the floor order. Pure.
import { sectionOfType, type Section } from './property-control';
import { UNIT_TYPES, type UnitType } from './project-units-labels';

type Doc = Record<string, any>;

export const UNIT_STATES = ['available', 'construction', 'sold'] as const;
export type UnitStateName = (typeof UNIT_STATES)[number];

export type PublicUnit = {
  id: string; code: string; type: UnitType; floor: number; number: number; area: number; bedrooms: number;
  price: number; currency: string; section: Section | null; state: UnitStateName;
};

/** Null for anything that must not be shown: a hidden unit, or a document that is not a unit. Only these fields leave the server. */
export function toPublicUnit(id: string, d: Doc): PublicUnit | null {
  if (d.hidden === true || typeof d.unitCode !== 'string' || !UNIT_TYPES.includes(d.unitType)) return null;
  const allShares = Number(d.totalShares) > 0 && Number(d.sharesSold) >= Number(d.totalShares);
  return {
    id, code: d.unitCode, type: d.unitType, floor: Number(d.floor) || 0, number: Number(d.unitNumber) || 0,
    area: Number(d.areaSqm) || 0, bedrooms: Number(d.bedrooms) || 0, price: Number(d.price) || 0, currency: String(d.currency ?? ''),
    section: sectionOfType(d.type),
    state: d.status === 'sold' || allShares ? 'sold' : d.status === 'under_construction' ? 'construction' : 'available',
  };
}

export type UnitFilter = { type?: UnitType; section?: Section; state?: UnitStateName };

/** Reads the filters from the address. A value nothing on the page has is ignored. */
export function parseUnitFilter(q: Record<string, unknown>, units: PublicUnit[]): UnitFilter {
  const pick = <K extends 'type' | 'section' | 'state'>(key: K) => units.map((u) => u[key]).find((v) => v !== null && v === q[key]) ?? undefined;
  return { type: pick('type'), section: pick('section') ?? undefined, state: pick('state') };
}

export const filterUnits = (units: PublicUnit[], f: UnitFilter) =>
  units.filter((u) => (!f.type || u.type === f.type) && (!f.section || u.section === f.section) && (!f.state || u.state === f.state));

/** Top floor first, basements last; units by their number. */
export function byFloor(units: PublicUnit[]): { floor: number; units: PublicUnit[] }[] {
  const floors = [...new Set(units.map((u) => u.floor))].sort((a, b) => b - a);
  return floors.map((floor) => ({ floor, units: units.filter((u) => u.floor === floor).sort((a, b) => a.number - b.number) }));
}

export const UNIT_PARAM_RE = /^unit-[A-Za-z0-9_-]{1,120}$/;

/** The unit asked for in "?unit=…", or '' when the address asks for none or for something else. */
export function unitParam(search: string): string {
  const v = new URLSearchParams(search).get('unit') ?? '';
  return UNIT_PARAM_RE.test(v) ? v : '';
}
