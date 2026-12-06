import { isContractId } from '@/lib/escrow-config';

// The link between a platform contract (the one a person sees in "My contracts") and a smart contract on the chain.
// Pure and shared by the pages, the API and the tests. It holds no key, sends nothing, and shows no arbiter address.
//
// Two levels, so the same shape grows without a change:
//  1. general: the platform's published guarantee contract is shown on every contract (no deal is tied to it yet).
//  2. linked: a platform contract carries onchain: { contractId, dealId } and the proof names that exact deal.

export const PROOF_SCHEMA = 're-onchain-proof/1';
export const TEST_NOTICE = 'This refers to a smart contract on the Pi test network. It holds and moves no real money and is not yet active for payments.';

/** What a person is allowed to know about a smart contract. The arbiters themselves are not listed, only how many must sign. */
export interface OnchainPublic {
  contractId: string; network: string; kind: string; status: string;
  required: number; total: number; wasmHash: string; label: string;
}
/** The tie stored on a platform contract once a deal is opened for it on the chain. */
export interface OnchainRef { contractId: string; dealId?: string }

type RowLike = { contractId: string; network: string; kind: string; status: string; visibility: string; arbiters: string[]; threshold: number; wasmHash: string; label: string };

/** The public view of a listed contract, or null when it is hidden or retired. */
export function toPublic(r: RowLike): OnchainPublic | null {
  if (r.visibility !== 'public' || r.status === 'retired') return null;
  return { contractId: r.contractId, network: r.network, kind: r.kind, status: r.status, required: r.threshold, total: r.arbiters.length, wasmHash: r.wasmHash, label: r.label };
}

/** The contract shown to everyone when a platform contract has no deal of its own: public deal contracts, a candidate before a test, then the newest. */
export function pickFeatured(rows: RowLike[]): OnchainPublic | null {
  const pubs = rows.filter((r) => r.kind === 'deal' && toPublic(r));
  const best = pubs.find((r) => r.status === 'candidate') ?? pubs[0];
  return best ? toPublic(best) : null;
}

export function parseRef(x: unknown): OnchainRef | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (!isContractId(o.contractId)) return null;
  const deal = o.dealId === undefined || o.dealId === null || o.dealId === '' ? undefined : String(o.dealId);
  if (deal !== undefined && !/^[0-9]{1,20}$/.test(deal)) return null;
  return deal === undefined ? { contractId: o.contractId as string } : { contractId: o.contractId as string, dealId: deal };
}

export const verifyChainPath = (contractId: string, dealId?: string): string => `/verify/chain/${contractId}${dealId ? `?deal=${dealId}` : ''}`;
export const proofPath = (platformContractId: string): string => `/api/onchain/proof?contract=${encodeURIComponent(platformContractId)}`;
export const proofFileName = (platformContractId: string): string => `re-contract-${platformContractId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40)}-onchain.json`;
export const isPlatformId = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s);

export interface PlatformPublic { id: string; propertyTitle: string; type: string; contractHash: string; txid: string; signedAt: string | null }

/** The file a person downloads. Its keys come in a fixed order, so the same inputs always give the same bytes. */
export function buildProof(a: { platform: PlatformPublic; info: OnchainPublic; ref: OnchainRef | null; origin: string; generatedAt: string }) {
  const linked = !!(a.ref && a.ref.contractId === a.info.contractId);
  const dealId = linked ? a.ref?.dealId ?? null : null;
  return {
    schema: PROOF_SCHEMA,
    generatedAt: a.generatedAt,
    notice: TEST_NOTICE,
    platformContract: { id: a.platform.id, title: a.platform.propertyTitle, type: a.platform.type, contractHash: a.platform.contractHash, txid: a.platform.txid, signedAt: a.platform.signedAt },
    onchain: {
      network: a.info.network, contractId: a.info.contractId, kind: a.info.kind, status: a.info.status,
      signaturesRequired: a.info.required, arbiters: a.info.total, wasmHash: a.info.wasmHash,
      linkedToThisContract: linked, dealId,
    },
    verifyUrl: a.origin + verifyChainPath(a.info.contractId, dealId ?? undefined),
  };
}
