// The admin's control over any listing: which section it is in, and what may stop a move. Pure rules.
import { MIN_SHARES, SECTIONS, type Section } from './partner-listing';

export { SECTIONS, type Section };

const TYPE_OF: Record<Section, string> = { sale: 'buy', rent: 'rent', tokenized: 'tokenized', hotel: 'hotel', offplan: 'offplan', installment: 'installment' };
export const typeOfSection = (s: Section) => TYPE_OF[s];
export const sectionOfType = (type: unknown): Section | null => SECTIONS.find((s) => TYPE_OF[s] === type) ?? null;

type Doc = Record<string, any>;
export type MoveError = 'has_sales' | 'shares_required' | 'plan_required';

/** Why a listing cannot be moved to a section, or null. A price means something else in each section, so a sold one never moves. */
export function moveBlocker(listing: Doc, section: Section): MoveError | null {
  const type = typeOfSection(section);
  if (listing.type !== type && (listing.status === 'sold' || Number(listing.sharesSold) > 0)) return 'has_sales';
  if (section === 'tokenized' && !(Number(listing.totalShares) >= MIN_SHARES)) return 'shares_required';
  if (section === 'installment' && !(Array.isArray(listing.installments) && listing.installments.length)) return 'plan_required';
  return null;
}

/** The fields a move changes on an admin listing. */
export function movePatch(listing: Doc, section: Section) {
  const status = listing.status === 'sold' ? 'sold' : section === 'offplan' ? 'under_construction' : listing.type === 'offplan' ? 'available' : listing.status || 'available';
  return { type: typeOfSection(section), status, tokenized: section === 'tokenized' };
}

// What the admin may set on a partner listing that a partner project has no field for. Kept on the project so the next approval keeps it.
const OVERRIDE = ['location', 'locationAr', 'propertyType', 'contractUrl', 'vrUrl', 'cardPrice', 'checkInTime', 'checkOutTime', 'maxGuests', 'minNights', 'maxNights', 'featured'];

/** A saved listing, written back onto its partner project. */
export function projectPatchFrom(doc: Doc): Doc {
  const section = sectionOfType(doc.type);
  const images = [doc.image, ...(Array.isArray(doc.images) ? doc.images : [])].filter((u, i, all) => !!u && all.indexOf(u) === i);
  return {
    title: doc.title, description: doc.description ?? '', price: Number(doc.price) || 0, currency: doc.currency === 'Pi' ? 'PI' : doc.currency,
    images, area: Number(doc.area) || 0, bedrooms: Number(doc.bedrooms) || 0, bathrooms: Number(doc.bathrooms) || 0,
    amenities: doc.amenities ?? {}, shariah: doc.shariah === true, installments: doc.installments ?? [], customUrl: doc.customUrl ?? '',
    totalShares: Number(doc.totalShares) || null, payAmountPi: Number(doc.payAmountPi) || null,
    condition: doc.status === 'under_construction' ? 'under_construction' : 'available',
    lat: doc.lat ?? null, lng: doc.lng ?? null, translations: doc.translations ?? null,
    ...(doc.country ? { country: doc.country } : {}),
    ...(section ? { section } : {}),
    adminOverride: Object.fromEntries(OVERRIDE.filter((k) => doc[k] !== undefined && doc[k] !== '').map((k) => [k, doc[k]])),
  };
}
