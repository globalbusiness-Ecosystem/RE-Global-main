import 'server-only';
import { adminDb } from '@/lib/firebase-admin';
import { toPublicUnit, type PublicUnit } from '@/lib/project-page';
import type { Row } from '@/lib/project-units-labels';
import type { Building, CustomFloor } from '@/lib/project-structure';
import type { ProjectTranslations } from '@/lib/project-units';
import type { Amenities, InstallmentPlan } from '@/lib/partner-projects';

type Doc = Record<string, any>;
export type PublicProject = {
  id: string; name: Row; country: string; city: string; address: string; description: string; images: string[]; company: string;
  translations: ProjectTranslations; lat: number | null; lng: number | null; videoUrl: string; vrUrl: string; brochureUrl: string;
  amenities: Partial<Amenities>; shariah: boolean; featured: boolean; progress: number; installments: InstallmentPlan[];
  buildings: { code: string; name: Row }[]; customFloors: Record<string, Row>;
  units: PublicUnit[];
};

const withTimeout = <T,>(p: Promise<T>) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000))]);

/** Units held for a buyer right now. A hold whose end cannot be read counts as still running. */
async function reservedIds(ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < ids.length; i += 300) {
    const refs = ids.slice(i, i + 300).map((id) => adminDb.collection('property_reservations').doc(id));
    for (const s of await withTimeout(adminDb.getAll(...refs))) {
      if (s.exists && ((s.data() as Doc).expiresAt?.toMillis?.() ?? Number.MAX_SAFE_INTEGER) > Date.now()) out.add(s.id);
    }
  }
  return out;
}

/** Custom floor names by "building|code". */
const customNames = (d: Doc) => Object.fromEntries(
  [{ code: '', customFloors: d.customFloors }, ...((d.buildings ?? []) as Building[])]
    .flatMap((b) => ((b.customFloors ?? []) as CustomFloor[]).map((c) => [`${b.code}|${c.code}`, c.name] as const)),
);

/** The project document when the public may see it: published, and its partner (when it has one) approved. */
async function visibleProject(id: string): Promise<Doc | null> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
  const s = await withTimeout(adminDb.collection('projects').doc(id).get());
  const d = s.exists ? (s.data() as Doc) : null;
  if (!d || d.status !== 'approved') return null;
  if (d.owner === 'admin') return d;
  const partner = await withTimeout(adminDb.collection('partners').doc(String(d.owner)).get());
  return partner.exists && (partner.data() as Doc).status === 'approved' ? d : null;
}

// Never throws, and fails closed: anything that cannot be read is not shown.
export async function getPublicProject(id: string): Promise<PublicProject | null> {
  try {
    const d = await visibleProject(id);
    if (!d) return null;
    const snap = await withTimeout(adminDb.collection('properties').where('projectId', '==', id).get());
    const held = await reservedIds(snap.docs.map((u: any) => u.id));
    const units = snap.docs.map((u: any) => toPublicUnit(u.id, u.data() as Doc, held.has(u.id))).filter((u: PublicUnit | null): u is PublicUnit => !!u);
    return {
      id, name: d.name, country: String(d.country ?? ''), city: String(d.city ?? ''), address: String(d.address ?? ''),
      description: String(d.description ?? ''), images: Array.isArray(d.images) ? d.images : [], company: d.owner === 'admin' ? '' : String(d.company ?? ''),
      translations: d.translations ?? {}, lat: typeof d.lat === 'number' ? d.lat : null, lng: typeof d.lng === 'number' ? d.lng : null,
      videoUrl: String(d.videoUrl ?? ''), vrUrl: String(d.vrUrl ?? ''), brochureUrl: String(d.brochureUrl ?? ''),
      amenities: d.amenities ?? {}, shariah: d.shariah === true, featured: d.featured === true, progress: Number(d.progress) || 0,
      installments: Array.isArray(d.installments) ? d.installments : [],
      buildings: ((d.buildings ?? []) as Building[]).map((b) => ({ code: b.code, name: b.name })), customFloors: customNames(d),
      units,
    };
  } catch {
    return null;
  }
}

/** The public project a unit belongs to, for the link on the unit's own page. */
export async function projectOfUnit(listingId: string): Promise<string | null> {
  if (!listingId.startsWith('unit-')) return null;
  try {
    const u = await withTimeout(adminDb.collection('properties').doc(listingId).get());
    const d = u.data() as Doc | undefined;
    if (!d || d.hidden === true || !d.projectId) return null;
    return (await visibleProject(String(d.projectId))) ? String(d.projectId) : null;
  } catch {
    return null;
  }
}

export async function listPublicProjectIds(max = 200): Promise<string[]> {
  try {
    const snap = await withTimeout(adminDb.collection('projects').where('status', '==', 'approved').limit(max).get());
    const seen = await Promise.all(snap.docs.map(async (p: any) => ((await visibleProject(p.id)) ? (p.id as string) : null)));
    return seen.filter((x: string | null): x is string => !!x);
  } catch {
    return [];
  }
}
