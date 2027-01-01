import { COUNTRIES } from './legal-profiles';
import { parseStayInfo, type StayInfo } from './stay-info';
import { hasValidCoords } from './map-focus';
import { MAX_PARTNER_SHARES, MIN_SHARES, isSection, type Section } from './partner-listing';

// A partner's own projects (their portfolio). A project is written by an approved partner, reviewed by the admin, and only then shown to everyone.
export const PROJECT_KINDS = ['apartment', 'villa', 'land', 'commercial', 'hotel', 'other'] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];
export const PROJECT_CURRENCIES = ['USD', 'EUR', 'GBP', 'EGP', 'AED', 'SAR', 'PI'] as const;
export type ProjectCurrency = (typeof PROJECT_CURRENCIES)[number];
export const PROJECT_STATUSES = ['draft', 'pending', 'needs_info', 'approved', 'rejected', 'hidden'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** What the partner may say about the property's state. Only the platform marks a sale. */
export const CONDITIONS = ['available', 'under_construction'] as const;
export type Condition = (typeof CONDITIONS)[number];
export const AMENITY_KEYS = ['pool', 'gym', 'parking', 'security', 'ac', 'elevator'] as const;
export type Amenities = Record<(typeof AMENITY_KEYS)[number], boolean>;

export const MAX_PROJECTS = 20;
export const MAX_IMAGES = 8;
export const MAX_PLANS = 3;

/** An instalment plan the partner offers: a share paid up front, the rest over `months`, with an optional extra charge on the financed part. */
export type InstallmentPlan = { label: string; downPct: number; months: number; extraPct: number };

export type ProjectInput = {
  title: string; description: string; section: Section; totalShares: number | null; kind: ProjectKind; country: string; city: string; price: number; currency: ProjectCurrency;
  images: string[]; contact: string; installments: InstallmentPlan[];
  address: string; area: number; bedrooms: number; bathrooms: number; condition: Condition; amenities: Amenities; shariah: boolean;
  tourUrl: string; brochureUrl: string; lat: number | null; lng: number | null; stay: StayInfo;
};
export type ProjectError = 'title' | 'description' | 'section' | 'shares' | 'plan_required' | 'kind' | 'country' | 'city' | 'price' | 'currency' | 'images' | 'contact' | 'plan' | 'specs' | 'condition' | 'tour' | 'brochure' | 'coords' | 'stay';

const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
// Free text keeps its line breaks (at most one empty line in a row).
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');
const num = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
export const round2 = (n: number) => Math.round(n * 100) / 100;

export const isKind = (v: unknown): v is ProjectKind => typeof v === 'string' && (PROJECT_KINDS as readonly string[]).includes(v);
export const isCurrency = (v: unknown): v is ProjectCurrency => typeof v === 'string' && (PROJECT_CURRENCIES as readonly string[]).includes(v);

export function parsePlan(raw: unknown): InstallmentPlan | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const downPct = num(r.downPct), months = num(r.months), extraPct = r.extraPct === undefined || r.extraPct === '' ? 0 : num(r.extraPct);
  if (!Number.isFinite(downPct) || downPct < 0 || downPct > 90) return null;
  if (!Number.isInteger(months) || months < 2 || months > 240) return null;
  if (!Number.isFinite(extraPct) || extraPct < 0 || extraPct > 100) return null;
  return { label: line(r.label, 40), downPct: round2(downPct), months, extraPct: round2(extraPct) };
}

export function parseProject(raw: unknown): { ok: true; value: ProjectInput } | { ok: false; error: ProjectError } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const title = line(r.title, 100);
  if (title.length < 3) return { ok: false, error: 'title' };
  const description = text(r.description, 2000);
  if (description.length < 20) return { ok: false, error: 'description' };
  if (!isSection(r.section)) return { ok: false, error: 'section' };
  const shares = r.section === 'tokenized' ? num(r.totalShares) : null;
  if (shares !== null && !(Number.isInteger(shares) && shares >= MIN_SHARES && shares <= MAX_PARTNER_SHARES)) return { ok: false, error: 'shares' };
  if (!isKind(r.kind)) return { ok: false, error: 'kind' };
  const country = typeof r.country === 'string' ? r.country.trim().toUpperCase() : '';
  if (!Object.prototype.hasOwnProperty.call(COUNTRIES, country)) return { ok: false, error: 'country' };
  const city = line(r.city, 60);
  if (city.length < 2) return { ok: false, error: 'city' };
  const price = num(r.price);
  if (!Number.isFinite(price) || price <= 0 || price > 1e10) return { ok: false, error: 'price' };
  if (!isCurrency(r.currency)) return { ok: false, error: 'currency' };
  const imagesRaw = Array.isArray(r.images) ? r.images : [];
  const images = imagesRaw.filter((u): u is string => typeof u === 'string' && /^https:\/\/[^\s]{4,480}$/.test(u));
  if (images.length !== imagesRaw.length || images.length > MAX_IMAGES) return { ok: false, error: 'images' };
  const contact = line(r.contact, 80);
  if (contact && !/^(\+?[0-9 ]{7,20}|[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)$/.test(contact)) return { ok: false, error: 'contact' };
  const plansRaw = Array.isArray(r.installments) ? r.installments : [];
  if (plansRaw.length > MAX_PLANS) return { ok: false, error: 'plan' };
  const installments: InstallmentPlan[] = [];
  for (const p of plansRaw) {
    const plan = parsePlan(p);
    if (!plan) return { ok: false, error: 'plan' };
    installments.push(plan);
  }
  if (r.section === 'installment' && installments.length === 0) return { ok: false, error: 'plan_required' };
  // Everything below is optional, so projects saved before these fields existed stay valid.
  const count = (v: unknown, max: number, whole: boolean): number | null => {
    if (v === undefined || v === null || v === '') return 0;
    const n = num(v);
    return Number.isFinite(n) && n >= 0 && n <= max && (!whole || Number.isInteger(n)) ? n : null;
  };
  const area = count(r.area, 1e7, false), bedrooms = count(r.bedrooms, 1000, true), bathrooms = count(r.bathrooms, 1000, true);
  if (area === null || bedrooms === null || bathrooms === null) return { ok: false, error: 'specs' };
  const condition = r.condition === undefined || r.condition === '' ? 'available' : (r.condition as Condition);
  if (!CONDITIONS.includes(condition)) return { ok: false, error: 'condition' };
  const am = (r.amenities && typeof r.amenities === 'object' ? r.amenities : {}) as Record<string, unknown>;
  const amenities = Object.fromEntries(AMENITY_KEYS.map((k) => [k, am[k] === true])) as Amenities;
  const link = (v: unknown): string | null => {
    const s = typeof v === 'string' ? v.trim() : '';
    return !s || /^https:\/\/[^\s"'<>]{4,480}$/.test(s) ? s : null;
  };
  const tourUrl = link(r.tourUrl);
  if (tourUrl === null) return { ok: false, error: 'tour' };
  const brochureUrl = link(r.brochureUrl);
  if (brochureUrl === null) return { ok: false, error: 'brochure' };
  const blank = (v: unknown) => v === undefined || v === null || v === '';
  const located = !blank(r.lat) || !blank(r.lng);
  if (located && !hasValidCoords(r.lat, r.lng)) return { ok: false, error: 'coords' };
  // Stay facts only mean something for places that are booked by date.
  const stayIn = r.section === 'hotel' || r.section === 'rent' ? parseStayInfo(r.stay) : null;
  if (stayIn && !stayIn.ok) return { ok: false, error: 'stay' };
  const stay: StayInfo = stayIn?.ok ? { ...stayIn.info } : {};
  if (r.section !== 'hotel') { delete stay.minNights; delete stay.maxNights; }
  const extra = {
    address: line(r.address, 120), area: round2(area), bedrooms, bathrooms, condition, amenities, shariah: r.shariah === true,
    tourUrl, brochureUrl, lat: located ? Number(r.lat) : null, lng: located ? Number(r.lng) : null, stay,
  };
  return { ok: true, value: { ...extra, title, description, section: r.section, totalShares: shares, kind: r.kind, country, city, price: round2(price), currency: r.currency, images, contact, installments } };
}

/** What a plan means in money: the up-front part, the financed part, the monthly payment and the total the buyer pays. */
export function installmentSchedule(price: number, plan: InstallmentPlan) {
  const down = round2((price * plan.downPct) / 100);
  const financed = round2(price - down);
  const financedWithExtra = round2(financed * (1 + plan.extraPct / 100));
  return { down, financed, monthly: round2(financedWithExtra / plan.months), months: plan.months, total: round2(down + financedWithExtra), extra: round2(financedWithExtra - financed) };
}

/** The cheapest monthly payment among the plans (for the "from X / month" tag), or null when there are none. */
export function lowestMonthly(price: number, plans: InstallmentPlan[]): number | null {
  return plans.length ? Math.min(...plans.map((p) => installmentSchedule(price, p).monthly)) : null;
}

/** Which statuses the owner may edit, and which status a saved project gets: an approved project goes back to review when changed. */
export function statusAfterSave(current: ProjectStatus | null, submit: boolean): ProjectStatus | null {
  if (current === 'hidden') return null; // hidden by the team: only the team can bring it back
  if (submit) return 'pending';
  if (current === 'approved' || current === 'pending') return 'pending';
  if (current === 'needs_info') return 'needs_info'; // the team's note stays visible until it is sent again
  return 'draft';
}

/** Only images that this platform stored for partners may be shown. */
export const isPartnerImage = (url: string, storageBase: string): boolean => !!storageBase && url.startsWith(`${storageBase.replace(/\/+$/, '')}/storage/v1/object/public/`) && /\/partners\/[^/]+\//.test(url);
