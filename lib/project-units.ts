// A building project with many units. Every unit is an ordinary listing in `properties`, so payments, reservations,
// contracts, sections and the admin controls work on it unchanged. Pure rules: codes, CSV import, the listing a unit becomes,
// its publish checks, and when a unit may not be written over.
import { parsePropertyInput } from './admin-property';
import { activeRanges, type Range } from './booking-rules';
import { COUNTRIES, isCountry } from './legal-profiles';
import { MAX_PARTNER_SHARES, MIN_SHARES, SECTION_TYPE, isListingSection, needsPiAmount, type ListingSection } from './partner-listing';
import { liveHolds, type ShareHold } from './share-rules';
import { r, UNIT_TYPES, UNIT_TYPE_NAMES, type Row, type UnitType } from './project-units-labels';

type Doc = Record<string, any>;

export const MAX_IMPORT_ROWS = 500;
export const MAX_CSV_CHARS = 200_000;
export const MAX_FLOORS = 200;
export const MAX_BASEMENTS = 10;
export const MAX_UNIT_NUMBER = 999;
export const PROJECT_STATUSES = ['draft', 'pending', 'approved', 'hidden'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
const SHORT_RE = /^[A-Z][A-Z0-9]{1,7}$/;
const LANGS = ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh'] as const;

export type Project = {
  shortCode: string; name: Row; country: string; city: string; address: string; floors: number; basements?: number;
  description: string; images: string[]; owner: string; status: ProjectStatus; company?: string;
};

const text = (v: unknown, max: number, multiline = false) =>
  typeof v === 'string' ? (multiline ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '') : v.replace(/[\u0000-\u001f\u007f]+/g, ' ')).trim().slice(0, max) : '';

export type ProjectFields = Omit<Project, 'shortCode' | 'owner' | 'status' | 'company'>;
export type ProjectError = 'name' | 'country' | 'floors' | 'basements' | 'images';

/** The editable fields of a project. A language left empty shows the English name. */
export function parseProjectInput(b: unknown): { ok: true; fields: ProjectFields } | { ok: false; error: ProjectError } {
  const o = (b && typeof b === 'object' ? b : {}) as Doc;
  const n = (o.name && typeof o.name === 'object' ? o.name : {}) as Doc;
  const en = text(n.en, 120);
  if (!en) return { ok: false, error: 'name' };
  const [ar, fr, es, pt, ur, zh] = LANGS.slice(1).map((l) => text(n[l], 120) || en);
  if (!isCountry(o.country)) return { ok: false, error: 'country' };
  const floors = Number(o.floors);
  if (!Number.isInteger(floors) || floors < 0 || floors > MAX_FLOORS) return { ok: false, error: 'floors' };
  const basements = Number(o.basements ?? 0);
  if (!Number.isInteger(basements) || basements < 0 || basements > MAX_BASEMENTS) return { ok: false, error: 'basements' };
  const images: unknown[] = Array.isArray(o.images) ? o.images : [];
  if (images.length > 30 || !images.every((u) => typeof u === 'string' && /^https:\/\/[^\s"'<>]{1,1990}$/.test(u))) return { ok: false, error: 'images' };
  return { ok: true, fields: { name: r(en, ar, fr, es, pt, ur, zh), country: o.country, city: text(o.city, 100), address: text(o.address, 200), floors, basements, description: text(o.description, 5000, true), images: images as string[] } };
}

export const isShortCode = (v: unknown): v is string => typeof v === 'string' && SHORT_RE.test(v);

/** Floor 0 is the ground floor; a floor below ground is negative and reads B1, B2… in the code. */
export const unitCodeOf = (shortCode: string, floor: number, unitNumber: number) => `${shortCode}-${floor < 0 ? `B${-floor}` : `F${floor}`}-U${String(unitNumber).padStart(3, '0')}`;
export const unitIdOf = (projectId: string, unitCode: string) => `unit-${projectId}-${unitCode}`;

/** The floor and number inside a code of this project, or null when the code is not exactly in the project's format. */
export function parseUnitCode(shortCode: string, code: string): { floor: number; unitNumber: number } | null {
  const m = /^([A-Z][A-Z0-9]{1,7})-([FB])(\d{1,3})-U(\d{3})$/.exec(code);
  if (!m || m[1] !== shortCode) return null;
  const floor = m[2] === 'B' ? -Number(m[3]) : Number(m[3]), unitNumber = Number(m[4]);
  return unitNumber >= 1 && unitCodeOf(shortCode, floor, unitNumber) === code ? { floor, unitNumber } : null;
}

/** CSV with quoted cells ("a, b", doubled quotes) and either line ending. Empty lines are dropped, each row keeps its line number. */
export function parseCsv(input: string): { line: number; cells: string[] }[] {
  const s = input.replace(/^\uFEFF/, '');
  const out: { line: number; cells: string[] }[] = [];
  let cells: string[] = [], cell = '', quoted = false, line = 1, start = 1;
  const end = () => {
    cells.push(cell.trim());
    if (cells.some((c) => c !== '')) out.push({ line: start, cells });
    cells = []; cell = '';
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\n') line++;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell.trim() === '') { quoted = true; cell = ''; }
    else if (c === ',') { cells.push(cell.trim()); cell = ''; }
    else if (c === '\n') { end(); start = line; }
    else cell += c;
  }
  end();
  return out;
}

export type Unit = {
  unitCode: string; floor: number; unitNumber: number; unitType: UnitType; areaSqm: number; price: number; currency: string;
  section: ListingSection; bedrooms: number; payAmountPi?: number; totalShares?: number;
};
export type RowError =
  | 'code_format' | 'code_mismatch' | 'floor' | 'number' | 'type' | 'area' | 'price' | 'currency' | 'section' | 'section_installment'
  | 'pay_pi' | 'shares' | 'bedrooms' | 'duplicate' | 'protected_sold' | 'protected_reserved' | 'protected_rented';
export type RowResult = { line: number; code: string; unit: Unit | null; errors: RowError[] };
export type FileError = 'empty' | 'too_big' | 'too_many' | 'bad_header';

const COLUMNS = ['code', 'floor', 'number', 'type', 'area', 'price', 'currency', 'section', 'bedrooms', 'payamountpi', 'totalshares'];
const CURRENCIES = ['Pi', 'USD', 'EGP', 'EUR', 'GBP', 'AED', 'SAR'];
const whole = (v: string) => (/^\d+$/.test(v) ? Number(v) : NaN);
const positive = (v: string, max: number) => (/^\d+(\.\d+)?$/.test(v) && Number(v) > 0 && Number(v) <= max ? Number(v) : NaN);

/** Reads the units file of a project. Every row is checked on its own; a repeated code is an error on each later row. */
export function readUnitsCsv(input: string, project: { shortCode: string; floors: number; basements?: number }): { ok: true; rows: RowResult[] } | { ok: false; error: FileError } {
  if (input.length > MAX_CSV_CHARS) return { ok: false, error: 'too_big' };
  const [head, ...body] = parseCsv(input);
  if (!head || !body.length) return { ok: false, error: 'empty' };
  const names = head.cells.map((c) => c.toLowerCase());
  const has = (n: string) => names.includes(n);
  if (names.some((n) => !COLUMNS.includes(n)) || new Set(names).size !== names.length
    || !['type', 'area', 'price', 'currency', 'section'].every(has) || !(has('code') || (has('floor') && has('number')))) return { ok: false, error: 'bad_header' };
  if (body.length > MAX_IMPORT_ROWS) return { ok: false, error: 'too_many' };

  const seen = new Set<string>();
  const rows = body.map(({ line, cells }): RowResult => {
    const get = (n: string) => (has(n) ? cells[names.indexOf(n)] ?? '' : '');
    const errors: RowError[] = [];
    let floor = /^-?\d+$/.test(get('floor')) ? Number(get('floor')) : NaN, unitNumber = whole(get('number'));
    const given = get('code').toUpperCase();
    if (given) {
      const p = parseUnitCode(project.shortCode, given);
      if (!p) errors.push('code_format');
      else {
        if ((get('floor') && floor !== p.floor) || (get('number') && unitNumber !== p.unitNumber)) errors.push('code_mismatch');
        floor = p.floor; unitNumber = p.unitNumber;
      }
    }
    const codeBroken = errors.includes('code_format');
    if (!codeBroken && !(floor >= -(project.basements ?? 0) && floor <= project.floors)) errors.push('floor');
    if (!codeBroken && !(unitNumber >= 1 && unitNumber <= MAX_UNIT_NUMBER)) errors.push('number');
    const unitType = get('type').toLowerCase() as UnitType;
    if (!UNIT_TYPES.includes(unitType)) errors.push('type');
    const areaSqm = positive(get('area'), 1e7);
    if (Number.isNaN(areaSqm)) errors.push('area');
    const price = positive(get('price'), 1e12);
    if (Number.isNaN(price)) errors.push('price');
    const currency = CURRENCIES.find((c) => c.toUpperCase() === get('currency').toUpperCase()) ?? '';
    if (!currency) errors.push('currency');
    const section = get('section').toLowerCase();
    if (section === 'installment') errors.push('section_installment');
    else if (!isListingSection(section)) errors.push('section');
    const bedrooms = get('bedrooms') ? whole(get('bedrooms')) : 0;
    if (!(bedrooms >= 0 && bedrooms <= 1000)) errors.push('bedrooms');
    const pay = get('payamountpi') ? positive(get('payamountpi'), 1e9) : undefined;
    if (Number.isNaN(pay) || (pay === undefined && currency && needsPiAmount(currency === 'Pi' ? 'PI' : currency))) errors.push('pay_pi');
    const shares = section === 'tokenized' ? whole(get('totalshares')) : undefined;
    if (shares !== undefined && !(shares >= MIN_SHARES && shares <= MAX_PARTNER_SHARES)) errors.push('shares');

    const code = given || (Number.isNaN(floor) || Number.isNaN(unitNumber) ? '' : unitCodeOf(project.shortCode, floor, unitNumber));
    if (code) {
      if (seen.has(code)) errors.push('duplicate');
      seen.add(code);
    }
    const unit: Unit | null = errors.length ? null : {
      unitCode: code, floor, unitNumber, unitType, areaSqm, price, currency, section: section as ListingSection, bedrooms,
      ...(pay !== undefined ? { payAmountPi: pay } : {}), ...(shares !== undefined ? { totalShares: shares } : {}),
    };
    return { line, code, unit, errors };
  });
  return { ok: true, rows };
}

/** The listing of a unit, checked by the same validator as any admin listing. Visibility is decided by the caller. */
export function buildUnitListing(project: Project, projectId: string, unit: Unit): { ok: true; doc: Doc } | { ok: false; error: string } {
  const country = COUNTRIES[project.country as keyof typeof COUNTRIES];
  const title = (l: (typeof LANGS)[number]) => `${project.name[l]} · ${UNIT_TYPE_NAMES[unit.unitType][l]} ${unit.unitCode}`;
  const location = [project.address, project.city, country?.en].filter(Boolean).join(', ');
  const locationAr = [project.address, project.city, country?.ar].filter(Boolean).join('، ');
  const parsed = parsePropertyInput({
    title: title('en'), titleAr: title('ar'), location, locationAr, description: project.description,
    price: unit.price, currency: unit.currency, payAmountPi: unit.payAmountPi, totalShares: unit.totalShares,
    type: SECTION_TYPE[unit.section], propertyType: unit.unitType === 'residential' ? 'apartment' : 'commercial',
    status: unit.section === 'offplan' ? 'under_construction' : 'available',
    bedrooms: unit.bedrooms, bathrooms: 0, area: unit.areaSqm,
    image: project.images[0] ?? '', images: project.images, country: project.country,
    tokenized: unit.section === 'tokenized',
    translations: Object.fromEntries(LANGS.map((l) => [l, { title: title(l) }])),
  });
  if (!parsed.ok) return parsed;
  return {
    ok: true,
    doc: {
      ...parsed.doc,
      projectId, unitCode: unit.unitCode, unitType: unit.unitType, floor: unit.floor, unitNumber: unit.unitNumber, areaSqm: unit.areaSqm,
      ...(project.owner !== 'admin' ? { partner: { username: project.owner, company: project.company ?? '', projectId } } : {}),
    },
  };
}

/** What still keeps a unit from being shown to the public. */
export function unitPublishBlockers(doc: Doc, partnerActive: boolean): ('partner_inactive' | 'price' | 'pay_pi' | 'shares')[] {
  const out: ('partner_inactive' | 'price' | 'pay_pi' | 'shares')[] = [];
  if (!partnerActive) out.push('partner_inactive');
  if (!(Number(doc.price) > 0)) out.push('price');
  if (needsPiAmount(doc.currency === 'Pi' ? 'PI' : doc.currency) && !(Number(doc.payAmountPi) > 0)) out.push('pay_pi');
  if (doc.type === 'tokenized' && !(Number(doc.totalShares) >= MIN_SHARES)) out.push('shares');
  return out;
}

export type UnitState = {
  listing: Doc;
  reservationExpiresAtMs: number | null;
  shareHolds: ShareHold[];
  dates: Range[];
  /** Records of buyers that were not cancelled, by collection. */
  records: { ownerships: boolean; share_holdings: boolean; bookings: boolean };
};

/** Why an existing unit must not be written over, or null. */
export function unitProtection(s: UnitState, nowMs: number): 'protected_sold' | 'protected_reserved' | 'protected_rented' | null {
  const l = s.listing;
  if (l.status === 'sold' || l.soldPaymentId || Number(l.sharesSold) > 0 || s.records.ownerships || s.records.share_holdings) return 'protected_sold';
  if (s.records.bookings) return 'protected_rented';
  if ((s.reservationExpiresAtMs ?? 0) > nowMs || liveHolds(s.shareHolds, nowMs).length || activeRanges(s.dates, nowMs).length) return 'protected_reserved';
  return null;
}
