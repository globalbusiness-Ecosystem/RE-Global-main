// Where an approved partner project is published, by the section the partner chose. Pure rules.
// Every section but instalments is a listing in the public catalogue. The instalments page shows partner projects with a payment plan
// straight from the showcase, so that section needs a plan and writes no listing.
import { COUNTRIES } from './legal-profiles';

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
const KEEP = ['createdAt', 'featured', 'sharesSold', 'soldTo', 'soldAt', 'soldPaymentId', 'lat', 'lng', 'shariah'];

type Doc = Record<string, any>;
export type PublishError = 'partner_inactive' | 'pay_pi_required' | 'shares_required' | 'has_sales';

/** The listing to write for an approved project, or why it cannot be published. `existing` is the listing from an earlier approval. */
export function buildListing(
  project: Doc,
  opts: { existing: Doc | null; partnerActive: boolean; payAmountPi?: number; now: unknown },
): { ok: true; doc: Doc } | { ok: false; error: PublishError } {
  const section = project.section as ListingSection;
  const prev = opts.existing;
  if (!opts.partnerActive) return { ok: false, error: 'partner_inactive' };
  const type = SECTION_TYPE[section];
  const pay = Number(opts.payAmountPi);
  const hasPay = Number.isFinite(pay) && pay > 0;
  if (needsPiAmount(project.currency) && !hasPay) return { ok: false, error: 'pay_pi_required' };
  const shares = Number(project.totalShares);
  if (section === 'tokenized' && !(Number.isInteger(shares) && shares >= MIN_SHARES)) return { ok: false, error: 'shares_required' };
  const sharesSold = Number(prev?.sharesSold) || 0;
  if (prev && (prev.status === 'sold' || sharesSold > 0) && prev.type !== type) return { ok: false, error: 'has_sales' };
  if (sharesSold > 0 && (section !== 'tokenized' || shares < sharesSold)) return { ok: false, error: 'has_sales' };

  const country = COUNTRIES[project.country as keyof typeof COUNTRIES];
  const images: string[] = Array.isArray(project.images) ? project.images : [];
  const doc: Doc = {
    title: String(project.title ?? ''),
    description: String(project.description ?? ''),
    location: [project.city, country?.en].filter(Boolean).join(', '),
    locationAr: [project.city, country?.ar].filter(Boolean).join('، '),
    country: project.country,
    price: Number(project.price) || 0,
    currency: project.currency === 'PI' ? 'Pi' : project.currency,
    ...(needsPiAmount(project.currency) ? { payAmountPi: pay } : {}),
    type,
    propertyType: PROPERTY_TYPE[project.kind] ?? 'apartment',
    status: prev?.status === 'sold' ? 'sold' : section === 'offplan' ? 'under_construction' : 'available',
    bedrooms: 0, bathrooms: 0, area: 0,
    image: images[0] ?? '',
    images,
    vrUrl: '', contractUrl: '',
    tokenized: section === 'tokenized',
    ...(section === 'tokenized' ? { totalShares: shares } : {}),
    amenities: { pool: false, gym: false, parking: false, security: false },
    featured: false,
    hidden: false,
    partner: { username: project.owner, company: project.company, projectId: project.projectId },
    createdAt: opts.now,
    updatedAt: opts.now,
  };
  for (const k of KEEP) if (prev?.[k] !== undefined) doc[k] = prev[k];
  return { ok: true, doc };
}

/** Why a listing was taken off the public pages. Only 'suspended' is undone by itself, when the partner is reinstated. */
export type HiddenBy = 'review' | 'owner' | 'suspended';
export const hidePatch = (by: HiddenBy, now: unknown) => ({ hidden: true, hiddenBy: by, updatedAt: now });
