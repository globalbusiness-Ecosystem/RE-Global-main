import 'server-only';
import { Timestamp, type Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { buildListing, hidePatch, isListingSection, listingIdFor } from '@/lib/partner-listing';
import { moveBlocker, movePatch, projectPatchFrom, type Section } from '@/lib/property-control';

type Doc = Record<string, any>;
export type ControlResult = { ok: true } | { ok: false; status: number; error: string };
const fail = (status: number, error: string): ControlResult => ({ ok: false, status, error });

const projectRef = (id: string) => adminDb.collection('partnerProjects').doc(id);
const listingRef = (id: string) => adminDb.collection('properties').doc(id);
export const projectIdOf = (listingId: string): string | null => (listingId.startsWith('partner-') ? listingId.slice('partner-'.length) : null);
// Only a reviewed project follows the listing. A version waiting for review is the partner's, and is never written over.
const follows = (status: unknown) => status === 'approved' || status === 'hidden';

/** Changes a partner project on the admin's behalf and brings its public listing in line, in one transaction. */
export async function changePartnerProject(id: string, change: (project: Doc, listing: Doc | null) => Doc): Promise<ControlResult> {
  const ref = projectRef(id);
  const lRef = listingRef(listingIdFor(id));
  return adminDb.runTransaction(async (tx: Transaction): Promise<ControlResult> => {
    const cur = (await tx.get(ref)).data() as Doc | undefined;
    if (!cur) return fail(404, 'Not found');
    const lSnap = await tx.get(lRef);
    const listing: Doc | null = lSnap.exists ? (lSnap.data() as Doc) : null;
    const patch = change(cur, listing);
    const next: Doc = { ...cur, ...patch, projectId: id };
    const now = Timestamp.now();
    if (listing && next.section && moveBlocker(listing, next.section) === 'has_sales') return fail(409, 'has_sales');
    if (next.section === 'installment' && !next.installments?.length) return fail(409, 'plan_required');
    if (follows(cur.status)) {
      if (isListingSection(next.section)) {
        const partner = (await tx.get(adminDb.collection('partners').doc(String(cur.owner)))).data() as Doc | undefined;
        const built = buildListing(next, { existing: listing, partnerActive: partner?.status === 'approved', payAmountPi: next.payAmountPi, now });
        if (!built.ok) return fail(409, built.error);
        // Frozen stays frozen. Coming back from instalments, the listing shows again if the project is public.
        const frozen = cur.status === 'hidden' || (listing?.hidden === true && listing.hiddenBy !== 'installment');
        tx.set(lRef, { ...built.doc, hidden: frozen, ...(frozen ? { hiddenBy: listing?.hiddenBy ?? 'admin' } : {}) });
      } else if (listing) {
        tx.update(lRef, hidePatch('installment', now));
      }
    }
    tx.update(ref, { ...patch, adminEditedAt: now });
    return { ok: true };
  });
}

/** Moves any listing to another section. A partner listing is moved through its project. */
export async function moveListing(listingId: string, section: Section): Promise<ControlResult> {
  const pid = projectIdOf(listingId);
  if (pid) {
    const p = (await projectRef(pid).get()).data() as Doc | undefined;
    if (p && follows(p.status)) return changePartnerProject(pid, () => ({ section }));
    if (p) return fail(409, 'review_pending');
  }
  const ref = listingRef(listingId);
  return adminDb.runTransaction(async (tx: Transaction): Promise<ControlResult> => {
    const snap = await tx.get(ref);
    if (!snap.exists) return fail(404, 'Not found');
    const cur = snap.data() as Doc;
    const blocked = moveBlocker(cur, section);
    if (blocked) return fail(409, blocked);
    tx.update(ref, { ...movePatch(cur, section), updatedAt: Timestamp.now() });
    return { ok: true };
  });
}

/** A partner property offered in instalments shows through its project; its old listing stays off and is not edited on its own. */
export async function isInstalmentProject(listingId: string): Promise<boolean> {
  const pid = projectIdOf(listingId);
  return !!pid && ((await projectRef(pid).get()).data() as Doc | undefined)?.section === 'installment';
}

/** After the admin saved a partner listing from the properties screen: the project takes the same content. */
export async function syncProjectFromListing(listingId: string, doc: Doc, wasHidden: boolean): Promise<void> {
  const pid = projectIdOf(listingId);
  if (!pid) return;
  const ref = projectRef(pid);
  const cur = (await ref.get()).data() as Doc | undefined;
  if (!cur || !follows(cur.status)) return;
  // Only a freeze or unfreeze made in this save changes the project: a listing hidden for another reason says nothing about it.
  const hidden = doc.hidden === true;
  await ref.update({ ...projectPatchFrom(doc), ...(hidden !== wasHidden ? { status: hidden ? 'hidden' : 'approved' } : {}), adminEditedAt: Timestamp.now() });
}

/** After a quick switch (freeze, feature, sold) on a partner listing. */
export async function syncProjectToggle(listingId: string, toggle: Doc): Promise<void> {
  const pid = projectIdOf(listingId);
  if (!pid) return;
  const ref = projectRef(pid);
  const cur = (await ref.get()).data() as Doc | undefined;
  if (!cur || !follows(cur.status)) return;
  const patch: Doc = {};
  if (typeof toggle.hidden === 'boolean') patch.status = toggle.hidden ? 'hidden' : 'approved';
  if (typeof toggle.featured === 'boolean') patch.adminOverride = { ...(cur.adminOverride ?? {}), featured: toggle.featured };
  if (Object.keys(patch).length) await ref.update(patch);
}
