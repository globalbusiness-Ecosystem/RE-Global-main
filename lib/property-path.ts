import type { DeployedContract } from '@/lib/deployed-contracts';
import { isContractId } from '@/lib/escrow-config';

// The road of one property from "the host added it" to "people use it", in six stages. Pure: no React, no database.
// The admin reads the facts (the property, whether an owner is recorded, the contract it is tied to, what the lab proved) and this
// file says where the property stands and what the next step is. It changes nothing and holds no key.

export const STAGES = ['listed', 'contract', 'lab', 'published', 'offering', 'use'] as const;
export type StageId = (typeof STAGES)[number];
export type StageState = 'done' | 'todo' | 'bad' | 'wait';
export type Reason =
  | 'no_owner' | 'no_price' | 'no_link' | 'missing' | 'retired' | 'wrong_kind'
  | 'lab_problem' | 'lab_unproven' | 'private' | 'no_shares' | 'not_available' | 'no_activity';

export type PathProperty = { id: string; title: string; type: string; status: string; price: number; totalShares: number; sharesSold: number };
export type LabState = 'ready' | 'problem' | 'unproven';
export type PathInput = {
  property: PathProperty;
  hasOwner: boolean;
  linkedContractId: string | null;
  contract: Pick<DeployedContract, 'kind' | 'status' | 'visibility'> | null;
  lab: LabState | null; // what the lab says about the tied contract, null when there is none
};
export type Stage = { id: StageId; state: StageState; reason?: Reason };
export type PropertyPath = { stages: Stage[]; current: StageId | 'complete'; blocked: boolean };

const SHARE_TYPES = ['invest', 'tokenized'];
export const isShareProperty = (type: string): boolean => SHARE_TYPES.includes(type);

/** The kind of contract a property needs: shares for investment listings, the deal (escrow with arbiters) for everything else. */
export const expectedKind = (type: string): 'shares' | 'deal' => (isShareProperty(type) ? 'shares' : 'deal');

/** Cleans what the admin sends when tying a property to a contract. null contractId = remove the tie. */
export function parseLink(x: unknown): { ok: true; propertyId: string; contractId: string | null } | { ok: false } {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const propertyId = typeof o.propertyId === 'string' ? o.propertyId : '';
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(propertyId)) return { ok: false };
  if (o.contractId === null || o.contractId === '') return { ok: true, propertyId, contractId: null };
  if (!isContractId(o.contractId)) return { ok: false };
  return { ok: true, propertyId, contractId: o.contractId as string };
}

export function propertyPath(i: PathInput): PropertyPath {
  const p = i.property;
  const stages: Stage[] = [];
  const done = (id: StageId): Stage => ({ id, state: 'done' });
  const make = (id: StageId, state: StageState, reason?: Reason): Stage => ({ id, state, ...(reason ? { reason } : {}) });
  const ok = (id: StageId) => stages.find((s) => s.id === id)?.state === 'done';

  // 1. The host added the property: an owner is on record and it has a price.
  stages.push(!i.hasOwner ? make('listed', 'todo', 'no_owner') : !(p.price > 0) ? make('listed', 'todo', 'no_price') : done('listed'));

  // 2. A contract on the chain is tied to it, of the right kind, and not retired.
  if (!i.linkedContractId) stages.push(make('contract', 'todo', 'no_link'));
  else if (!i.contract) stages.push(make('contract', 'bad', 'missing'));
  else if (i.contract.status === 'retired') stages.push(make('contract', 'bad', 'retired'));
  else if (i.contract.kind !== expectedKind(p.type)) stages.push(make('contract', 'bad', 'wrong_kind'));
  else stages.push(done('contract'));

  // 3. The lab: the code on the chain is what the lab tested and the auditor reviewed.
  if (!ok('contract')) stages.push(make('lab', 'wait'));
  else if (i.lab === 'ready') stages.push(done('lab'));
  else if (i.lab === 'problem') stages.push(make('lab', 'bad', 'lab_problem'));
  else stages.push(make('lab', 'todo', 'lab_unproven'));

  // 4. Published: people may see the contract.
  if (!ok('lab')) stages.push(make('published', 'wait'));
  else stages.push(i.contract?.visibility === 'public' ? done('published') : make('published', 'todo', 'private'));

  // 5. On offer: shares left to buy, or the property still available.
  if (!ok('published')) stages.push(make('offering', 'wait'));
  else if (isShareProperty(p.type)) {
    stages.push(p.totalShares > 0 ? done('offering') : make('offering', 'todo', 'no_shares'));
  } else {
    stages.push(p.status === 'available' || p.status === 'sold' ? done('offering') : make('offering', 'todo', 'not_available'));
  }

  // 6. In use: someone bought shares, or the property was sold.
  if (!ok('offering')) stages.push(make('use', 'wait'));
  else {
    const used = isShareProperty(p.type) ? p.sharesSold > 0 : p.status === 'sold';
    stages.push(used ? done('use') : make('use', 'todo', 'no_activity'));
  }

  const first = stages.find((s) => s.state !== 'done');
  return { stages, current: first ? first.id : 'complete', blocked: stages.some((s) => s.state === 'bad') };
}
