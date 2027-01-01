import 'server-only';
import { adminDb } from '@/lib/firebase-admin';
import { toPublicUnit, type PublicUnit } from '@/lib/project-page';
import type { Row } from '@/lib/project-units-labels';

type Doc = Record<string, any>;
export type PublicProject = {
  id: string; name: Row; country: string; city: string; address: string; description: string; images: string[]; company: string;
  units: PublicUnit[];
};

const withTimeout = <T,>(p: Promise<T>) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000))]);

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
    const units = snap.docs.map((u: any) => toPublicUnit(u.id, u.data() as Doc)).filter((u: PublicUnit | null): u is PublicUnit => !!u);
    return {
      id, name: d.name, country: String(d.country ?? ''), city: String(d.city ?? ''), address: String(d.address ?? ''),
      description: String(d.description ?? ''), images: Array.isArray(d.images) ? d.images : [], company: d.owner === 'admin' ? '' : String(d.company ?? ''),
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
