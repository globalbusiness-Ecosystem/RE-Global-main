// Where an approved partner project is published, by the section the partner chose. Pure rules.
// Every section but instalments is a listing in the public catalogue. The instalments page shows partner projects with a payment plan
// straight from the showcase, so that section needs a plan and writes no listing.
import { COUNTRIES } from './legal-profiles';
import { parseVideoUrl } from './video-embed';

export const SECTIONS = ['sale', 'rent', 'tokenized', 'hotel', 'offplan', 'installment'] as const;
export type Section = (typeof SECTIONS)[number];
export type ListingSection = Exclude<Section, 'installment'>;
export const isSection = (v: unknown): v is Section => typeof v === 'string' && (SECTIONS as readonly string[]).includes(v);
export const isListingSection = (v: unknown): v is ListingSection => isSection(v) && v !== 'installment';

/** The listing `type` each section page shows. */
export const SECTION_TYPE: Record<ListingSection, 'buy' | 'rent' | 'tokenized' | 'hotel' | 'offplan'> = { sale: 'buy', rent: 'rent', tokenized: 'tokenized', hotel: 'hotel', offplan: 'offplan' };

export const MIN_SHARES = 2;
export const MAX_PARTNER_SHARES = 1_000_000;

/** One listing per project, so approving again updates the same listing and never makes a second one. */
export const listingIdFor = (projectId: string) => `partner-${projectId}`;

// The platform can work out a Pi amount from Pi and USD. Any other currency needs the admin to set the amount.
export const needsPiAmount = (currency: unknown) => currency !== 'PI' && currency !== 'USD';

const PROPERTY_TYPE: Record<string, string> = { apartment: 'apartment', villa: 'villa', commercial: 'commercial', hotel: 'commercial', land: 'commercial', other: 'apartment' };
// Set by sales, or by the team on the listing itself: a new approval must not erase them.
const KEEP = ['createdAt', 'featured', 'sharesSold', 'soldTo', 'soldAt', 'soldPaymentId'];

type Doc = Record<string, any>;
export type PublishError = 'partner_inactive' | 'pay_pi_required' | 'shares_required' | 'has_sales';

/** The listing to write for an approved project, or why it cannot be published. `existing` is the listing from an earlier approval. */
export function buildListing(
  project: Doc,
  // preview: what the admin's full edit opens with, before the project is publishable.
  opts: { existing: Doc | null; partnerActive: boolean; payAmountPi?: number; now: unknown; preview?: boolean },
): { ok: true; doc: Doc } | { ok: false; error: PublishError } {
  const section = project.section as ListingSection;
  const prev = opts.existing;
  const check = !opts.preview;
  if (check && !opts.partnerActive) return { ok: false, error: 'partner_inactive' };
  const type = SECTION_TYPE[section] ?? 'installment';
  const pay = Number(opts.payAmountPi);
  const hasPay = Number.isFinite(pay) && pay > 0;
  if (check && needsPiAmount(project.currency) && !hasPay) return { ok: false, error: 'pay_pi_required' };
  const shares = Number(project.totalShares);
  if (check && section === 'tokenized' && !(Number.isInteger(shares) && shares >= MIN_SHARES)) return { ok: false, error: 'shares_required' };
  const sharesSold = Number(prev?.sharesSold) || 0;
  if (check && prev && (prev.status === 'sold' || sharesSold > 0) && prev.type !== type) return { ok: false, error: 'has_sales' };
  if (check && sharesSold > 0 && (section !== 'tokenized' || shares !== Number(prev?.totalShares))) return { ok: false, error: 'has_sales' };

  const country = COUNTRIES[project.country as keyof typeof COUNTRIES];
  const images: string[] = Array.isArray(project.images) ? project.images : [];
  const tr: Record<string, Doc> = project.translations ?? {};
  const location = [project.address, project.city, country?.en].filter(Boolean).join(', ');
  const locationAr = [project.address, project.city, country?.ar].filter(Boolean).join('، ');
  // A video link plays as a video; any other link is a 360 panorama.
  const tour = String(project.tourUrl ?? '');
  const video = parseVideoUrl(tour);
  const lat = project.lat ?? prev?.lat, lng = project.lng ?? prev?.lng;
  const doc: Doc = {
    title: tr.en?.title || String(project.title ?? ''),
    description: tr.en?.description || String(project.description ?? ''),
    location: tr.en?.location || location,
    locationAr: tr.ar?.location || locationAr,
    ...(tr.ar?.title ? { titleAr: tr.ar.title } : {}),
    ...(tr.ar?.description ? { descriptionAr: tr.ar.description } : {}),
    ...(Object.keys(tr).length ? { translations: tr } : {}),
    ...(lat !== undefined && lat !== null && lng !== undefined && lng !== null ? { lat, lng } : {}),
    ...(project.shariah === true ? { shariah: true } : {}),
    ...(project.brochureUrl ? { brochureUrl: project.brochureUrl } : {}),
    ...(video ? { videoUrl: tour } : {}),
    ...(section === 'hotel' || section === 'rent' ? project.stay ?? {} : {}),
    country: project.country,
    price: Number(project.price) || 0,
    currency: project.currency === 'PI' ? 'Pi' : project.currency,
    ...(hasPay ? { payAmountPi: pay } : {}),
    type,
    propertyType: PROPERTY_TYPE[project.kind] ?? 'apartment',
    status: prev?.status === 'sold' ? 'sold' : section === 'offplan' || project.condition === 'under_construction' ? 'under_construction' : 'available',
    bedrooms: Number(project.bedrooms) || 0, bathrooms: Number(project.bathrooms) || 0, area: Number(project.area) || 0,
    image: images[0] ?? '',
    images,
    vrUrl: video ? '' : tour, contractUrl: '',
    tokenized: section === 'tokenized',
    ...(section === 'tokenized' ? { totalShares: shares } : {}),
    amenities: { pool: false, gym: false, parking: false, security: false, ac: false, elevator: false, ...(project.amenities ?? {}) },
    featured: false,
    hidden: false,
    partner: { username: project.owner, company: project.company, projectId: project.projectId },
    ...(project.installments?.length ? { installments: project.installments } : {}),
    ...(project.customUrl ? { customUrl: project.customUrl } : {}),
    createdAt: opts.now,
    updatedAt: opts.now,
  };
  Object.assign(doc, project.adminOverride ?? {});
  for (const k of KEEP) if (prev?.[k] !== undefined) doc[k] = prev[k];
  return { ok: true, doc };
}

/** Why a listing was taken off the public pages. Only 'suspended' is undone by itself, when the partner is reinstated. */
export type HiddenBy = 'review' | 'owner' | 'suspended' | 'admin' | 'installment';
export const hidePatch = (by: HiddenBy, now: unknown) => ({ hidden: true, hiddenBy: by, updatedAt: now });
