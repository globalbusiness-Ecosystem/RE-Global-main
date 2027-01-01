import 'server-only';
import { Timestamp, type Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { BUYER_RECORDS, hasBuyerRecords } from '@/lib/listing-records-server';
import { hidePatch } from '@/lib/partner-listing';
import {
  buildUnitListing, isShortCode, parseProjectInput, readUnitsCsv, unitIdOf, unitProtection, unitPublishBlockers,
  type FileError, type Project, type RowResult, type Unit, type UnitState,
} from '@/lib/project-units';

type Doc = Record<string, any>;
type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

const projects = () => adminDb.collection('projects');
const properties = () => adminDb.collection('properties');
const partnerRef = (username: string) => adminDb.collection('partners').doc(username);
const okId = (id: string) => /^[A-Za-z0-9_-]{1,64}$/.test(id);
// A unit hidden for one of these reasons is shown again when its project is published; an admin freeze stays.
const PUBLISHABLE = ['project', 'suspended'];

async function getProject(id: string): Promise<Project | null> {
  if (!okId(id)) return null;
  const s = await projects().doc(id).get();
  return s.exists ? (s.data() as Project) : null;
}

/** An admin-owned project is always active; a partner's only while the partner is approved. A failed read throws (fails closed). */
async function ownerActive(owner: string, tx?: Transaction): Promise<boolean> {
  if (owner === 'admin') return true;
  const ref = partnerRef(owner);
  const s = tx ? await tx.get(ref) : await ref.get();
  return s.exists && (s.data() as Doc).status === 'approved';
}

export async function listProjects() {
  const [p, u] = await Promise.all([projects().limit(200).get(), properties().where('projectId', '!=', null).get()]);
  const units = u.docs.map((d: any) => d.data() as Doc);
  return p.docs.map((d: any) => {
    const x = d.data() as Doc;
    const mine = units.filter((n: Doc) => n.projectId === d.id);
    return {
      id: d.id, shortCode: x.shortCode, name: x.name, country: x.country, city: x.city ?? '', address: x.address ?? '', floors: x.floors, basements: x.basements ?? 0,
      description: x.description ?? '', images: x.images ?? [], owner: x.owner, status: x.status,
      units: mine.length, visible: mine.filter((n: Doc) => n.hidden !== true).length, sold: mine.filter((n: Doc) => n.status === 'sold').length,
    };
  });
}

/** Creates a project and claims its short code in one transaction, so two projects never share unit codes. */
export async function createProject(body: unknown): Promise<{ ok: true; id: string } | Fail> {
  const b = (body && typeof body === 'object' ? body : {}) as Doc;
  const parsed = parseProjectInput(b);
  if (!parsed.ok) return fail(400, parsed.error);
  const shortCode = typeof b.shortCode === 'string' ? b.shortCode.trim().toUpperCase() : '';
  if (!isShortCode(shortCode)) return fail(400, 'short_code');
  const owner = typeof b.owner === 'string' && b.owner.trim() ? b.owner.trim().replace(/^@/, '') : 'admin';
  if (owner.includes('/') || owner.length > 128) return fail(400, 'owner');
  const ref = projects().doc();
  const codeRef = adminDb.collection('projectCodes').doc(shortCode);
  return adminDb.runTransaction(async (tx: Transaction): Promise<{ ok: true; id: string } | Fail> => {
    const taken = await tx.get(codeRef);
    let company = '';
    if (owner !== 'admin') {
      const p = await tx.get(partnerRef(owner));
      if (!p.exists || (p.data() as Doc).status !== 'approved') return fail(409, 'partner_inactive');
      company = String((p.data() as Doc).company ?? '');
    }
    if (taken.exists) return fail(409, 'short_code_taken');
    const now = Timestamp.now();
    tx.set(codeRef, { projectId: ref.id });
    tx.set(ref, { ...parsed.fields, shortCode, owner, company, status: owner === 'admin' ? 'draft' : 'pending', createdAt: now, updatedAt: now });
    return { ok: true, id: ref.id };
  });
}

/** Edits the project itself. The short code and the owner never change. Units take the new details at their next import. */
export async function editProject(id: string, body: unknown): Promise<{ ok: true } | Fail> {
  const parsed = parseProjectInput(body);
  if (!parsed.ok) return fail(400, parsed.error);
  if (!(await getProject(id))) return fail(404, 'Not found');
  await projects().doc(id).update({ ...parsed.fields, updatedAt: Timestamp.now() });
  return { ok: true };
}

/** Publishes the project (every unit passes the publish checks on its own) or takes all its units off the site. Safe to repeat. */
export async function setProjectVisible(id: string, visible: boolean): Promise<{ ok: true; changed: number; blocked: { code: string; reasons: string[] }[] } | Fail> {
  const project = await getProject(id);
  if (!project) return fail(404, 'Not found');
  if (visible && !(await ownerActive(project.owner))) return fail(409, 'partner_inactive');
  // The status goes first: while it is not 'approved', the properties screen refuses to show a unit.
  await projects().doc(id).update({ status: visible ? 'approved' : 'hidden', updatedAt: Timestamp.now(), ...(visible ? { approvedAt: Timestamp.now() } : {}) });
  const units = await properties().where('projectId', '==', id).get();
  let changed = 0;
  const blocked: { code: string; reasons: string[] }[] = [];
  await inGroups(units.docs, async (d: any) => {
    await adminDb.runTransaction(async (tx: Transaction) => {
      const cur = (await tx.get(properties().doc(d.id))).data() as Doc | undefined;
      if (!cur) return;
      if (!visible) {
        if (cur.hidden !== true) { tx.update(properties().doc(d.id), hideForProject()); changed++; }
        return;
      }
      if (cur.hidden !== true || !PUBLISHABLE.includes(cur.hiddenBy)) return;
      const reasons = unitPublishBlockers(cur, await ownerActive(project.owner, tx));
      if (reasons.length) { blocked.push({ code: String(cur.unitCode), reasons }); return; }
      tx.update(properties().doc(d.id), { hidden: false, hiddenBy: null, updatedAt: Timestamp.now() });
      changed++;
    });
  });
  return { ok: true, changed, blocked };
}

const hideForProject = () => ({ hidden: true, hiddenBy: 'project', updatedAt: Timestamp.now() });

async function inGroups<T>(items: T[], run: (item: T) => Promise<void>, size = 10): Promise<void> {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(run));
}

/** Everything that says a unit is taken, read inside the caller's transaction. */
async function unitState(tx: Transaction, id: string, listing: Doc): Promise<UnitState> {
  const [res, holds, cal] = await Promise.all(['property_reservations', 'share_holds', 'booking_calendars'].map((c) => tx.get(adminDb.collection(c).doc(id))));
  const records = { ownerships: false, share_holdings: false, bookings: false };
  for (const c of BUYER_RECORDS) records[c as keyof typeof records] = await hasBuyerRecords(tx, id, [c]);
  const expires = res.data()?.expiresAt;
  return {
    listing, records,
    reservationExpiresAtMs: res.exists ? expires?.toMillis?.() ?? Number.MAX_SAFE_INTEGER : null, // unreadable expiry: still held
    shareHolds: holds.data()?.holds ?? [],
    dates: cal.data()?.ranges ?? [],
  };
}

export type ImportRow = RowResult & { action: 'create' | 'update' | 'skip' };
export type ImportResult =
  | { ok: true; rows: ImportRow[]; created: number; updated: number; skipped: number; written: boolean }
  | Fail;

/** One unit, written in its own transaction. The document id carries the code, so a code can only ever be one unit. */
async function writeUnit(project: Project, projectId: string, unit: Unit, opts: { write: boolean; hidden: boolean }): Promise<{ action: ImportRow['action']; error?: RowResult['errors'][number] }> {
  const id = unitIdOf(projectId, unit.unitCode);
  const ref = properties().doc(id);
  const built = buildUnitListing(project, projectId, unit);
  if (!built.ok) throw new Error(`unit ${unit.unitCode}: ${built.error}`);
  return adminDb.runTransaction(async (tx: Transaction) => {
    const snap = await tx.get(ref);
    const prev = snap.exists ? (snap.data() as Doc) : null;
    if (prev) {
      const why = unitProtection(await unitState(tx, id, prev), Date.now());
      if (why) return { action: 'skip' as const, error: why };
    }
    const action = prev ? ('update' as const) : ('create' as const);
    if (!opts.write) return { action };
    const cur = (await tx.get(projects().doc(projectId))).data() as Project | undefined;
    const active = await ownerActive(project.owner, tx);
    const now = Timestamp.now();
    // An existing unit keeps its visibility and what the team added to it; a new one is hidden unless the project is public.
    const show = cur?.status === 'approved' && active && (prev ? prev.hidden !== true : !opts.hidden);
    const hiddenBy = prev?.hidden === true ? prev.hiddenBy ?? 'admin' : !active && !opts.hidden ? 'suspended' : 'project';
    const kept: Doc = { ...(prev ?? {}) };
    delete kept.payAmountPi;
    delete kept.totalShares;
    const visibility = show ? { hidden: false, hiddenBy: null } : { hidden: true, hiddenBy };
    tx.set(ref, {
      ...kept, ...built.doc,
      ...(prev ? { featured: prev.featured === true, vrUrl: prev.vrUrl ?? '', contractUrl: prev.contractUrl ?? '' } : {}),
      ...visibility, createdAt: prev?.createdAt ?? now, updatedAt: now,
    });
    return { action };
  });
}

/** Without `confirm` this is the dry run: it reads and reports, and writes nothing. With it, the file is checked again from the start. */
export async function importUnits(projectId: string, csv: string, opts: { confirm: boolean; hidden: boolean }): Promise<ImportResult> {
  const project = await getProject(projectId);
  if (!project) return fail(404, 'Not found');
  const read = readUnitsCsv(csv, project);
  if (!read.ok) return fail(400, read.error satisfies FileError);
  const rows: ImportRow[] = read.rows.map((x) => ({ ...x, action: 'skip' }));
  await inGroups(rows.filter((x) => x.unit), async (row) => {
    const done = await writeUnit(project, projectId, row.unit!, { write: opts.confirm, hidden: opts.hidden });
    row.action = done.action;
    if (done.error) row.errors = [done.error];
  });
  const count = (a: ImportRow['action']) => rows.filter((x) => x.action === a).length;
  return { ok: true, rows, created: count('create'), updated: count('update'), skipped: count('skip'), written: opts.confirm };
}

/** A unit may only be shown while its project is public and its owner approved. Listings that are not units always pass. */
export async function unitMayShow(listingId: string): Promise<boolean> {
  if (!listingId.startsWith('unit-')) return true;
  const projectId = (await properties().doc(listingId).get()).data()?.projectId;
  if (!projectId) return true;
  const project = await getProject(String(projectId));
  return project?.status === 'approved' && (await ownerActive(project.owner));
}

/** Takes a suspended partner's units off the site, or puts back the ones the suspension hid. */
export async function setUnitListingsSuspended(username: string, suspended: boolean): Promise<void> {
  const owned = await projects().where('owner', '==', username).get();
  for (const p of owned.docs) {
    const units = await properties().where('projectId', '==', p.id).get();
    const live = (p.data() as Doc).status === 'approved';
    await inGroups(units.docs, async (d: any) => {
      const cur = d.data() as Doc;
      if (suspended && cur.hidden !== true) await d.ref.update(hidePatch('suspended', Timestamp.now()));
      else if (!suspended && cur.hiddenBy === 'suspended' && live) await d.ref.update({ hidden: false, hiddenBy: null, updatedAt: Timestamp.now() });
    });
  }
}
