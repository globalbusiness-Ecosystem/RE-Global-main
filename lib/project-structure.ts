// The shape of a big project: buildings (towers, malls, wings), their floors in order, and the planned number of units. Pure.
import { r, UNIT_TYPES, type Row, type UnitType } from './project-units-labels';

type Doc = Record<string, any>;

export const MAX_FLOORS = 200;
export const MAX_BASEMENTS = 10;
export const MAX_BUILDINGS = 30;
export const MAX_CUSTOM_FLOORS = 10;
export const MAX_CAPACITY_ROWS = 300;
export const MAX_PLANNED = 10_000;

export const BUILDING_USES = [...UNIT_TYPES, 'mixed'] as const;
export type BuildingUse = (typeof BUILDING_USES)[number];

/** A floor the numbering has no place for (roof, podium, sky lobby). It sits just above floor `above` (0 = ground, -1 = B1). */
export type CustomFloor = { code: string; name: Row; above: number };
export type Levels = { floors: number; basements: number; mezzanine: boolean; customFloors: CustomFloor[] };
export type Building = Levels & { code: string; name: Row; use: BuildingUse };
export type CapacityRow = { building: string; floor: string; type: UnitType; count: number };
/** The project itself is also a set of levels: used by units that belong to no building. */
export type Structure = Partial<Levels> & { floors: number; buildings?: Building[] };

const LANGS = ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh'] as const;
const CODE_RE = /^[A-Z][A-Z0-9]{0,5}$/;
// A custom floor code must not read like a numbered floor or a unit number.
const RESERVED_FLOOR = /^(G|M|[FBU]\d+)$/;

const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '');

/** A name in seven languages; an empty language shows the English one. Null without an English name. */
export function nameRow(v: unknown, max = 80): Row | null {
  const n = (v && typeof v === 'object' ? v : {}) as Doc;
  const en = line(n.en, max);
  if (!en) return null;
  const [ar, fr, es, pt, ur, zh] = LANGS.slice(1).map((l) => line(n[l], max) || en);
  return r(en, ar, fr, es, pt, ur, zh);
}

const intIn = (v: unknown, min: number, max: number) => {
  const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

export type StructureError = 'floors' | 'basements' | 'custom_floor' | 'building' | 'capacity' | 'capacity_overlap';

export function parseLevels(o: Doc): { ok: true; levels: Levels } | { ok: false; error: StructureError } {
  const floors = intIn(o.floors, 0, MAX_FLOORS);
  if (floors === null) return { ok: false, error: 'floors' };
  const basements = intIn(o.basements ?? 0, 0, MAX_BASEMENTS);
  if (basements === null) return { ok: false, error: 'basements' };
  const list: unknown[] = Array.isArray(o.customFloors) ? o.customFloors : [];
  if (list.length > MAX_CUSTOM_FLOORS) return { ok: false, error: 'custom_floor' };
  const customFloors: CustomFloor[] = [];
  for (const raw of list) {
    const c = (raw && typeof raw === 'object' ? raw : {}) as Doc;
    const code = line(c.code, 10).toUpperCase();
    const name = nameRow(c.name, 60);
    const above = intIn(c.above, -basements, floors);
    if (!CODE_RE.test(code) || RESERVED_FLOOR.test(code) || !name || above === null || customFloors.some((x) => x.code === code)) return { ok: false, error: 'custom_floor' };
    customFloors.push({ code, name, above });
  }
  return { ok: true, levels: { floors, basements, mezzanine: o.mezzanine === true, customFloors } };
}

export function parseBuildings(v: unknown): { ok: true; buildings: Building[] } | { ok: false; error: StructureError } {
  const list: unknown[] = Array.isArray(v) ? v : [];
  if (list.length > MAX_BUILDINGS) return { ok: false, error: 'building' };
  const buildings: Building[] = [];
  for (const raw of list) {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Doc;
    const code = line(o.code, 10).toUpperCase();
    const name = nameRow(o.name);
    if (!CODE_RE.test(code) || !name || !BUILDING_USES.includes(o.use) || buildings.some((b) => b.code === code)) return { ok: false, error: 'building' };
    const levels = parseLevels(o);
    if (!levels.ok) return levels;
    buildings.push({ code, name, use: o.use, ...levels.levels });
  }
  return { ok: true, buildings };
}

export type Floor = { code: string; level: number; custom?: Row };

/** The level a floor sorts at: basements are negative, ground 0, mezzanine just above it. */
export function floorsOf(l: Partial<Levels> & { floors: number }): Floor[] {
  const out: Floor[] = [];
  for (let b = l.basements ?? 0; b >= 1; b--) out.push({ code: `B${b}`, level: -b });
  out.push({ code: 'G', level: 0 });
  if (l.mezzanine) out.push({ code: 'M', level: 0.4 });
  for (let n = 1; n <= l.floors; n++) out.push({ code: String(n), level: n });
  (l.customFloors ?? []).forEach((c, i) => out.push({ code: c.code, level: c.above + 0.5 + i / 1000, custom: c.name }));
  return out.sort((a, b) => a.level - b.level);
}

/** The levels of a building code ('' = the project itself), or null when the project has no such building. */
export function levelsOf(s: Structure, building: string): (Partial<Levels> & { floors: number }) | null {
  return building ? s.buildings?.find((b) => b.code === building) ?? null : s;
}

/** The one way a floor is written: "-1" and "B1" are B1, "0" and "F0" are G, "F12" is 12. */
export function normalizeFloor(input: string): string {
  const code = input.trim().toUpperCase();
  if (/^-\d+$/.test(code)) return Number(code) === 0 ? 'G' : `B${-Number(code)}`;
  if (/^F?\d+$/.test(code)) return String(Number(code.replace('F', ''))).replace(/^0$/, 'G');
  return code;
}

/** A floor as typed ("-1", "B1", "0", "G", "M", "12", "F12", "ROOF"), or null when that building has no such floor. */
export function readFloor(s: Structure, building: string, input: string): Floor | null {
  const levels = levelsOf(s, building);
  if (!levels) return null;
  const code = normalizeFloor(input);
  return floorsOf(levels).find((f) => f.code === code) ?? null;
}

/** "Floor 12", "B2", "G"… in the reader's language. */
const GROUND = r('Ground floor', 'الدور الأرضي', 'Rez-de-chaussée', 'Planta baja', 'Térreo', 'گراؤنڈ فلور', '底层');
const MEZZANINE = r('Mezzanine', 'الميزانين', 'Mezzanine', 'Entresuelo', 'Mezanino', 'میزانین', '夹层');
const FLOOR_N = r('Floor {n}', 'الدور {n}', 'Étage {n}', 'Planta {n}', 'Piso {n}', 'منزل {n}', '{n} 层');
const BASEMENT_N = r('Basement {n} (B{n})', 'البدروم {n} (B{n})', 'Sous-sol {n} (B{n})', 'Sótano {n} (B{n})', 'Subsolo {n} (B{n})', 'تہہ خانہ {n} (B{n})', '地下 {n} 层 (B{n})');

export function floorLabel(code: string, lang: keyof Row, custom?: Row): string {
  if (custom) return custom[lang];
  if (code === 'G') return GROUND[lang];
  if (code === 'M') return MEZZANINE[lang];
  if (/^B\d+$/.test(code)) return BASEMENT_N[lang].replaceAll('{n}', code.slice(1));
  return FLOOR_N[lang].replace('{n}', code);
}

/** The planned units. Rows of one type may not overlap (a whole building and one of its floors), so nothing is counted twice. */
export function parseCapacity(v: unknown, s: Structure): { ok: true; rows: CapacityRow[] } | { ok: false; error: StructureError } {
  const list: unknown[] = Array.isArray(v) ? v : [];
  if (list.length > MAX_CAPACITY_ROWS) return { ok: false, error: 'capacity' };
  const rows: CapacityRow[] = [];
  for (const raw of list) {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Doc;
    const building = line(o.building, 10).toUpperCase();
    const given = line(o.floor, 10);
    const count = intIn(o.count, 1, MAX_PLANNED);
    if (!UNIT_TYPES.includes(o.type) || count === null || !levelsOf(s, building)) return { ok: false, error: 'capacity' };
    let floor = '';
    if (given) {
      const f = readFloor(s, building, given);
      if (!f) return { ok: false, error: 'capacity' };
      floor = f.code;
    }
    const row: CapacityRow = { building, floor, type: o.type, count };
    // '' as a building means the whole project when it has buildings, and the project's own floors otherwise.
    const covers = (a: CapacityRow, b: CapacityRow) => (a.building === '' && a.floor === '') || (a.building === b.building && (a.floor === '' || a.floor === b.floor));
    if (rows.some((x) => x.type === row.type && (covers(x, row) || covers(row, x)))) return { ok: false, error: 'capacity_overlap' };
    rows.push(row);
  }
  return { ok: true, rows };
}

/** How many units exist in one place of one type. */
export type Tally = { building: string; floor: string; type: UnitType; n: number; last: number };

const inRow = (t: Tally, row: CapacityRow) =>
  t.type === row.type && ((row.building === '' && row.floor === '') || (t.building === row.building && (row.floor === '' || t.floor === row.floor)));

export type Counter = { planned: number; added: number; remaining: number };

/** Live counters: one per plan row, one per type, and the total. "Remaining" never goes below zero. */
export function countCapacity(plan: CapacityRow[], tally: Tally[]) {
  const rows = plan.map((row) => {
    const added = tally.filter((t) => inRow(t, row)).reduce((n, t) => n + t.n, 0);
    return { ...row, added, remaining: Math.max(0, row.count - added) };
  });
  const types = UNIT_TYPES.map((type) => ({
    type,
    planned: rows.filter((x) => x.type === type).reduce((n, x) => n + x.count, 0),
    added: tally.filter((t) => t.type === type).reduce((n, t) => n + t.n, 0),
    remaining: rows.filter((x) => x.type === type).reduce((n, x) => n + x.remaining, 0),
  })).filter((x) => x.planned || x.added);
  const total: Counter = types.reduce((a, x) => ({ planned: a.planned + x.planned, added: a.added + x.added, remaining: a.remaining + x.remaining }), { planned: 0, added: 0, remaining: 0 });
  return { rows, types, total };
}
