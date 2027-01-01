// A building project with many units. Every unit is an ordinary listing in `properties`, so payments, reservations,
// contracts, sections and the admin controls work on it unchanged. Pure rules: the project's fields, unit codes, CSV import
// and quick batches, the listing a unit becomes, its publish checks, and when a unit may not be written over.
import { parsePropertyInput } from './admin-property';
import { activeRanges, type Range } from './booking-rules';
import { COUNTRIES, isCountry } from './legal-profiles';
import { MAX_PARTNER_SHARES, MIN_SHARES, needsPiAmount, type Section } from './partner-listing';
import { MAX_PLANS, parsePlan, type Amenities, type InstallmentPlan, AMENITY_KEYS } from './partner-projects';
import { sectionOfType, SECTIONS, typeOfSection } from './property-control';
import {
  floorsOf, levelsOf, nameRow, normalizeFloor, parseBuildings, parseCapacity, parseLevels,
  type Building, type CapacityRow, type CustomFloor, type StructureError,
} from './project-structure';
import { countryName } from './seo-i18n';
import { liveHolds, type ShareHold } from './share-rules';
import { parseStayInfo, type StayInfo } from './stay-info';
import { parseVideoUrl } from './video-embed';
import { isSubtypeOf, r, unitKindName, UNIT_TYPES, type Row, type UnitSubtype, type UnitType } from './project-units-labels';

export { MAX_BASEMENTS, MAX_FLOORS } from './project-structure';

type Doc = Record<string, any>;

export const MAX_IMPORT_ROWS = 500;
export const MAX_CSV_CHARS = 200_000;
export const MAX_UNIT_NUMBER = 999;
export const MAX_PROJECT_IMAGES = 8;
export const PROJECT_STATUSES = ['draft', 'pending', 'approved', 'hidden'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
const SHORT_RE = /^[A-Z][A-Z0-9]{1,7}$/;
const LANGS = ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh'] as const;
type Lang = (typeof LANGS)[number];

export type ProjectTranslations = Partial<Record<Lang, { location?: string; description?: string }>>;

export type Project = {
  shortCode: string; name: Row; country: string; city: string; address: string; description: string; images: string[];
  floors: number; basements?: number; mezzanine?: boolean; customFloors?: CustomFloor[]; buildings?: Building[]; capacity?: CapacityRow[];
  translations?: ProjectTranslations; lat?: number | null; lng?: number | null;
  videoUrl?: string; vrUrl?: string; brochureUrl?: string; contractUrl?: string; customUrl?: string;
  amenities?: Partial<Amenities>; shariah?: boolean; featured?: boolean; progress?: number; stay?: StayInfo; installments?: InstallmentPlan[];
  owner: string; status: ProjectStatus; company?: string;
};

const text = (v: unknown, max: number, multiline = false) =>
  typeof v === 'string' ? (multiline ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '') : v.replace(/[\u0000-\u001f\u007f]+/g, ' ')).trim().slice(0, max) : '';
const HTTPS_RE = /^https:\/\/[^\s"'<>]{1,1990}$/;
// '' is an empty field; null is a value that is not a safe link.
const link = (v: unknown): string | null => { const s = text(v, 2000); return !s || HTTPS_RE.test(s) ? s : null; };

export type ProjectFields = Required<Omit<Project, 'shortCode' | 'owner' | 'status' | 'company'>>;
export type ProjectError = 'name' | 'country' | 'images' | 'coords' | 'video' | 'link' | 'progress' | 'stay' | 'plans' | StructureError;

/** The editable fields of a project. A language left empty in the name shows the English one. */
export function parseProjectInput(b: unknown): { ok: true; fields: ProjectFields } | { ok: false; error: ProjectError } {
  const o = (b && typeof b === 'object' ? b : {}) as Doc;
  const fail = (error: ProjectError) => ({ ok: false as const, error });
  const name = nameRow(o.name, 120);
  if (!name) return fail('name');
  if (!isCountry(o.country)) return fail('country');
  const levels = parseLevels(o);
  if (!levels.ok) return fail(levels.error);
  const built = parseBuildings(o.buildings);
  if (!built.ok) return fail(built.error);
  const structure = { ...levels.levels, buildings: built.buildings };
  const capacity = parseCapacity(o.capacity, structure);
  if (!capacity.ok) return fail(capacity.error);

  const images: unknown[] = Array.isArray(o.images) ? o.images : [];
  if (images.length > MAX_PROJECT_IMAGES || !images.every((u) => typeof u === 'string' && HTTPS_RE.test(u))) return fail('images');
  const given = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== '';
  const located = given(o.lat) || given(o.lng);
  const lat = located && given(o.lat) ? Number(o.lat) : NaN, lng = located && given(o.lng) ? Number(o.lng) : NaN;
  if (located && !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return fail('coords');
  const videoUrl = text(o.videoUrl, 600);
  if (videoUrl && !parseVideoUrl(videoUrl)) return fail('video');
  const [vrUrl, brochureUrl, contractUrl, customUrl] = [link(o.vrUrl), link(o.brochureUrl), link(o.contractUrl), link(o.customUrl)];
  if (vrUrl === null || brochureUrl === null || contractUrl === null || customUrl === null || customUrl.length > 480) return fail('link');
  const progress = Number(o.progress || 0);
  if (!Number.isInteger(progress) || progress < 0 || progress > 100) return fail('progress');
  const stay = parseStayInfo((o.stay && typeof o.stay === 'object' ? o.stay : {}) as Doc);
  if (!stay.ok) return fail('stay');
  const plansIn: unknown[] = Array.isArray(o.installments) ? o.installments : [];
  const plans = plansIn.map(parsePlan);
  if (plansIn.length > MAX_PLANS || plans.some((p) => !p)) return fail('plans');

  const translations: ProjectTranslations = {};
  for (const l of LANGS) {
    const src = (o.translations?.[l] ?? {}) as Doc;
    const location = text(src.location, 200), description = text(src.description, 5000, true);
    if (location || description) translations[l] = { ...(location ? { location } : {}), ...(description ? { description } : {}) };
  }
  const amenitiesIn = (o.amenities && typeof o.amenities === 'object' ? o.amenities : {}) as Doc;

  return {
    ok: true,
    fields: {
      name, country: o.country, city: text(o.city, 100), address: text(o.address, 200), description: text(o.description, 5000, true),
      images: images as string[], ...structure, capacity: capacity.rows, translations,
      lat: located ? lat : null, lng: located ? lng : null, videoUrl, vrUrl, brochureUrl, contractUrl, customUrl,
      amenities: Object.fromEntries(AMENITY_KEYS.map((k) => [k, amenitiesIn[k] === true])) as Amenities,
      shariah: o.shariah === true, featured: o.featured === true, progress, stay: stay.info, installments: plans as InstallmentPlan[],
    },
  };
}

export const isShortCode = (v: unknown): v is string => typeof v === 'string' && SHORT_RE.test(v);

/**
 * SHORT[-BUILDING]-FLOOR-U001. A numbered floor reads F12, a basement B2, the mezzanine M, a custom floor its own code.
 * The ground floor is G inside a building; a project without buildings keeps F0, so its existing codes stay the same.
 */
export function unitCodeOf(shortCode: string, floor: string | number, unitNumber: number, building = ''): string {
  const code = normalizeFloor(String(floor));
  const token = code === 'G' ? (building ? 'G' : 'F0') : /^\d+$/.test(code) ? `F${code}` : code;
  return [shortCode, building, token, `U${String(unitNumber).padStart(3, '0')}`].filter(Boolean).join('-');
}
export const unitIdOf = (projectId: string, unitCode: string) => `unit-${projectId}-${unitCode}`;

/** The building, floor and number inside a code of this project, or null when the code is not exactly in the project's format. */
export function parseUnitCode(shortCode: string, code: string): { building: string; floor: string; unitNumber: number } | null {
  const parts = code.split('-');
  if (parts.length !== 3 && parts.length !== 4) return null;
  const building = parts.length === 4 ? parts[1] : '';
  const token = parts[parts.length - 2], unit = /^U(\d{3})$/.exec(parts[parts.length - 1]);
  if (parts[0] !== shortCode || !unit || (parts.length === 4 && !/^[A-Z][A-Z0-9]{0,5}$/.test(building))) return null;
  if (!/^([A-Z][A-Z0-9]{0,5}|F\d{1,3})$/.test(token) || /^B0/.test(token)) return null;
  const floor = normalizeFloor(token), unitNumber = Number(unit[1]);
  return unitNumber >= 1 && unitCodeOf(shortCode, floor, unitNumber, building) === code ? { building, floor, unitNumber } : null;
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
  unitCode: string; building: string; floorCode: string; floor: number; unitNumber: number; unitType: UnitType; subtype?: UnitSubtype;
  areaSqm: number; price: number; currency: string; section: Section; bedrooms: number; bathrooms: number;
  payAmountPi?: number; totalShares?: number; cardPrice?: number; installments?: InstallmentPlan[];
};
export type RowError =
  | 'code_format' | 'code_mismatch' | 'building' | 'floor' | 'number' | 'type' | 'subtype' | 'area' | 'price' | 'currency' | 'section' | 'section_installment' | 'plan'
  | 'pay_pi' | 'shares' | 'bedrooms' | 'bathrooms' | 'card' | 'duplicate' | 'exists' | 'protected_sold' | 'protected_reserved' | 'protected_rented';
export type RowResult = { line: number; code: string; unit: Unit | null; errors: RowError[] };
export type FileError = 'empty' | 'too_big' | 'too_many' | 'bad_header';

const COLUMNS = ['code', 'building', 'floor', 'number', 'type', 'subtype', 'area', 'price', 'currency', 'section', 'bedrooms', 'bathrooms', 'payamountpi', 'totalshares', 'cardprice', 'downpct', 'months', 'extrapct'];
export const CURRENCIES = ['Pi', 'USD', 'EGP', 'EUR', 'GBP', 'AED', 'SAR'];
const whole = (v: string) => (/^\d+$/.test(v) ? Number(v) : NaN);
const positive = (v: string, max: number) => (/^\d+(\.\d+)?$/.test(v) && Number(v) > 0 && Number(v) <= max ? Number(v) : NaN);
const count = (v: string) => { const n = v ? whole(v) : 0; return n >= 0 && n <= 1000 ? n : NaN; };

type CsvProject = Pick<Project, 'shortCode' | 'floors' | 'basements' | 'mezzanine' | 'customFloors' | 'buildings' | 'installments'>;

/** Reads the units file of a project. Every row is checked on its own; a repeated code is an error on each later row. */
export function readUnitsCsv(input: string, project: CsvProject): { ok: true; rows: RowResult[] } | { ok: false; error: FileError } {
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
    let building = get('building').toUpperCase(), floorCode = get('floor') ? normalizeFloor(get('floor')) : '', unitNumber = whole(get('number'));
    const given = get('code').toUpperCase();
    if (given) {
      const p = parseUnitCode(project.shortCode, given);
      if (!p) errors.push('code_format');
      else {
        if ((building && building !== p.building) || (floorCode && floorCode !== p.floor) || (get('number') && unitNumber !== p.unitNumber)) errors.push('code_mismatch');
        ({ building, unitNumber } = p);
        floorCode = p.floor;
      }
    }
    const codeBroken = errors.includes('code_format');
    let floor = 0;
    if (!codeBroken) {
      // Once a project has buildings, a new unit says which one; a full code without one still reaches an earlier unit.
      const levels = levelsOf(project, building);
      if (!levels || (!building && !given && project.buildings?.length)) errors.push('building');
      if (levels) {
        const found = floorsOf(levels).find((f) => f.code === floorCode);
        if (found) floor = found.level;
        else errors.push('floor');
      }
      if (!(unitNumber >= 1 && unitNumber <= MAX_UNIT_NUMBER)) errors.push('number');
    }
    const unitType = get('type').toLowerCase() as UnitType;
    if (!UNIT_TYPES.includes(unitType)) errors.push('type');
    const subtype = get('subtype').toLowerCase();
    if (subtype && !isSubtypeOf(subtype, unitType)) errors.push('subtype');
    const areaSqm = positive(get('area'), 1e7);
    if (Number.isNaN(areaSqm)) errors.push('area');
    const price = positive(get('price'), 1e12);
    if (Number.isNaN(price)) errors.push('price');
    const currency = CURRENCIES.find((c) => c.toUpperCase() === get('currency').toUpperCase()) ?? '';
    if (!currency) errors.push('currency');
    const section = get('section').toLowerCase() as Section;
    if (!SECTIONS.includes(section)) errors.push('section');
    // A row may carry its own instalment plan; without one the project's plans apply.
    const planGiven = PLAN_SECTIONS.includes(section) && !!(get('months') || get('downpct') || get('extrapct'));
    const plan = planGiven ? parsePlan({ downPct: get('downpct'), months: get('months'), extraPct: get('extrapct') }) : null;
    if (planGiven && !plan) errors.push('plan');
    else if (section === 'installment' && !plan && !project.installments?.length) errors.push('section_installment');
    const bedrooms = count(get('bedrooms')), bathrooms = count(get('bathrooms'));
    if (Number.isNaN(bedrooms)) errors.push('bedrooms');
    if (Number.isNaN(bathrooms)) errors.push('bathrooms');
    const pay = get('payamountpi') ? positive(get('payamountpi'), 1e9) : undefined;
    if (Number.isNaN(pay) || (pay === undefined && section !== 'installment' && currency && needsPiAmount(currency === 'Pi' ? 'PI' : currency))) errors.push('pay_pi');
    const shares = section === 'tokenized' ? whole(get('totalshares')) : undefined;
    if (shares !== undefined && !(shares >= MIN_SHARES && shares <= MAX_PARTNER_SHARES)) errors.push('shares');
    const card = get('cardprice') ? positive(get('cardprice'), 1e9) : undefined;
    if (Number.isNaN(card)) errors.push('card');

    const code = given || (!floorCode || Number.isNaN(unitNumber) ? '' : unitCodeOf(project.shortCode, floorCode, unitNumber, building));
    if (code) {
      if (seen.has(code)) errors.push('duplicate');
      seen.add(code);
    }
    const unit: Unit | null = errors.length ? null : {
      unitCode: code, building, floorCode, floor, unitNumber, unitType, areaSqm, price, currency, section, bedrooms, bathrooms,
      ...(subtype ? { subtype: subtype as UnitSubtype } : {}),
      ...(pay !== undefined ? { payAmountPi: pay } : {}), ...(shares !== undefined ? { totalShares: shares } : {}), ...(card !== undefined ? { cardPrice: card } : {}),
      ...(plan ? { installments: [plan] } : {}),
    };
    return { line, code, unit, errors };
  });
  return { ok: true, rows };
}

export type Batch = {
  building: string; floors: string[]; type: UnitType; subtype: string; perFloor: number; start: number | null;
  area: string; price: string; currency: string; section: Section; bedrooms: string; bathrooms: string; payAmountPi: string; totalShares: string;
  downPct?: string; months?: string; extraPct?: string;
};

const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

/** Many similar units as a units file, so they pass the same checks and preview. `next` gives the first free number of a floor. */
export function batchCsv(b: Batch, next: (floor: string) => number): string {
  const head = ['building', 'floor', 'number', 'type', 'subtype', 'area', 'price', 'currency', 'section', 'bedrooms', 'bathrooms', 'payamountpi', 'totalshares'];
  const plan = b.months ? [b.downPct ?? '', b.months, b.extraPct ?? ''] : [];
  if (plan.length) head.push('downpct', 'months', 'extrapct');
  const rows = b.floors.flatMap((floor) => {
    const first = b.start ?? next(floor);
    return Array.from({ length: b.perFloor }, (_, i) =>
      [b.building, floor, String(first + i), b.type, b.subtype, b.area, b.price, b.currency, b.section, b.bedrooms, b.bathrooms, b.payAmountPi, b.totalShares, ...plan].map(cell).join(','));
  });
  return [head.join(','), ...rows].join('\n') + '\n';
}

const PLAN_SECTIONS: Section[] = ['sale', 'offplan', 'installment'];

/** The listing of a unit, checked by the same validator as any admin listing. Visibility is decided by the caller. */
export function buildUnitListing(project: Project, projectId: string, unit: Unit): { ok: true; doc: Doc } | { ok: false; error: string } {
  const country = COUNTRIES[project.country];
  const title = (l: Lang) => `${project.name[l]} · ${unitKindName(unit.unitType, unit.subtype, l)} ${unit.unitCode}`;
  const location = (l: Lang) => {
    const comma = l === 'ar' || l === 'ur' ? '، ' : ', ';
    const street = project.translations?.[l]?.location || [project.address, project.city].filter(Boolean).join(comma);
    const where = !country ? '' : l === 'en' || l === 'ar' ? country[l] : countryName(project.country, l, country.en);
    return [street, where].filter(Boolean).join(comma);
  };
  const description = (l: Lang) => project.translations?.[l]?.description || project.description;
  const stay = unit.section === 'rent' || unit.section === 'hotel' ? project.stay ?? {} : {};
  const parsed = parsePropertyInput({
    title: title('en'), titleAr: title('ar'), location: location('en'), locationAr: location('ar'),
    description: description('en'), descriptionAr: description('ar'),
    price: unit.price, currency: unit.currency, payAmountPi: unit.payAmountPi, totalShares: unit.totalShares, cardPrice: unit.cardPrice,
    type: typeOfSection(unit.section), propertyType: unit.unitType !== 'residential' ? 'commercial' : unit.subtype === 'penthouse' ? 'penthouse' : 'apartment',
    status: unit.section === 'offplan' ? 'under_construction' : 'available',
    bedrooms: unit.bedrooms, bathrooms: unit.bathrooms, area: unit.areaSqm,
    image: project.images[0] ?? '', images: project.images, country: project.country,
    tokenized: unit.section === 'tokenized',
    lat: project.lat ?? undefined, lng: project.lng ?? undefined,
    amenities: project.amenities, shariah: project.shariah, featured: project.featured,
    vrUrl: project.vrUrl, contractUrl: project.contractUrl, customUrl: project.customUrl,
    installments: unit.installments ?? (PLAN_SECTIONS.includes(unit.section) ? project.installments : []),
    ...stay,
    translations: Object.fromEntries(LANGS.map((l) => [l, { title: title(l), location: location(l), description: project.translations?.[l]?.description }])),
  });
  if (!parsed.ok) return parsed;
  return {
    ok: true,
    doc: {
      ...parsed.doc,
      ...(project.videoUrl ? { videoUrl: project.videoUrl } : {}),
      ...(project.brochureUrl ? { brochureUrl: project.brochureUrl } : {}),
      projectId, unitCode: unit.unitCode, unitType: unit.unitType, ...(unit.subtype ? { unitSubtype: unit.subtype } : {}),
      building: unit.building, floorCode: unit.floorCode, floor: unit.floor, unitNumber: unit.unitNumber, areaSqm: unit.areaSqm,
      featuredByProject: project.featured === true,
      ...(unit.installments ? { ownPlans: true } : {}),
      ...(project.owner !== 'admin' ? { partner: { username: project.owner, company: project.company ?? '', projectId } } : {}),
    },
  };
}

/** What an existing unit had that a rebuild keeps when the project itself says nothing about it. */
export function keptFromUnit(prev: Doc, built: Doc): Doc {
  const out: Doc = { featured: built.featured === true || (prev.featured === true && prev.featuredByProject !== true) };
  for (const k of ['vrUrl', 'contractUrl', 'customUrl'] as const) out[k] = built[k] || prev[k] || '';
  for (const k of ['installments', 'checkInTime', 'checkOutTime', 'maxGuests', 'minNights', 'maxNights', 'lat', 'lng'] as const) {
    if (built[k] === undefined && prev[k] !== undefined) out[k] = prev[k];
  }
  // Photos or a plan set on this one unit are not replaced by the project's.
  if (prev.ownImages === true) { out.image = prev.image ?? ''; out.images = prev.images ?? []; }
  if (prev.ownPlans === true && built.ownPlans !== true) out.installments = prev.installments ?? [];
  return out;
}

// What a project says about its units beyond their own price, size and offer.
const CONTENT_KEYS = [
  'title', 'titleAr', 'location', 'locationAr', 'description', 'descriptionAr', 'translations', 'image', 'images', 'country', 'lat', 'lng',
  'amenities', 'shariah', 'featured', 'featuredByProject', 'videoUrl', 'brochureUrl', 'vrUrl', 'contractUrl', 'customUrl', 'installments',
  'checkInTime', 'checkOutTime', 'maxGuests', 'minNights', 'maxNights',
];

/** An existing unit with the project's current texts, media and features; price, size, offer and status stay. Null when it cannot be rebuilt. */
export function refreshUnit(project: Project, projectId: string, prev: Doc): Doc | null {
  const section = sectionOfType(prev.type);
  if (!section || typeof prev.unitCode !== 'string' || !UNIT_TYPES.includes(prev.unitType)) return null;
  const built = buildUnitListing(project, projectId, {
    unitCode: prev.unitCode, building: prev.building ?? '', floorCode: prev.floorCode ?? normalizeFloor(String(prev.floor ?? 0)),
    floor: Number(prev.floor) || 0, unitNumber: Number(prev.unitNumber) || 0, unitType: prev.unitType, subtype: prev.unitSubtype,
    areaSqm: Number(prev.areaSqm) || 0, price: Number(prev.price) || 0, currency: prev.currency, section,
    bedrooms: Number(prev.bedrooms) || 0, bathrooms: Number(prev.bathrooms) || 0,
    payAmountPi: prev.payAmountPi, totalShares: prev.totalShares, cardPrice: prev.cardPrice,
    ...(prev.ownPlans === true ? { installments: prev.installments ?? [] } : {}),
  });
  if (!built.ok) return null;
  const next: Doc = { ...prev };
  const fresh: Doc = { ...built.doc, ...keptFromUnit(prev, built.doc) };
  for (const k of CONTENT_KEYS) {
    if (fresh[k] === undefined) delete next[k];
    else next[k] = fresh[k];
  }
  return next;
}

/** What still keeps a unit from being shown to the public. */
export function unitPublishBlockers(doc: Doc, partnerActive: boolean): ('partner_inactive' | 'price' | 'pay_pi' | 'shares')[] {
  const out: ('partner_inactive' | 'price' | 'pay_pi' | 'shares')[] = [];
  if (!partnerActive) out.push('partner_inactive');
  if (!(Number(doc.price) > 0)) out.push('price');
  if (doc.type !== 'installment' && needsPiAmount(doc.currency === 'Pi' ? 'PI' : doc.currency) && !(Number(doc.payAmountPi) > 0)) out.push('pay_pi');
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

export type UnitRef = { projectId: string; code: string; number: number; floorCode: string; building: string };

/** Which unit a listing is, as written on a purchase record; null for a listing that is not a unit. */
export function unitRefOf(listing: Doc | undefined): UnitRef | null {
  if (!listing || typeof listing.projectId !== 'string' || typeof listing.unitCode !== 'string') return null;
  return {
    projectId: listing.projectId, code: listing.unitCode, number: Number(listing.unitNumber) || 0,
    floorCode: String(listing.floorCode ?? normalizeFloor(String(listing.floor ?? 0))), building: String(listing.building ?? ''),
  };
}
