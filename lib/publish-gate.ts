// Before a contract is shown to users, it must be fit to be shown. Pure: no network.
export type PublishBlocker = 'retired' | 'no_hash' | 'few_arbiters' | 'bad_threshold' | 'low_ttl';

export const PUBLISH_MIN_ARBITERS = 3;
export const PUBLISH_MIN_THRESHOLD = 2;
export const PUBLISH_MIN_DAYS = 30;

const TEXT: Record<PublishBlocker, string> = {
  retired: 'it is retired',
  no_hash: 'its code fingerprint (wasm hash) is not recorded yet: press "read hash" first',
  few_arbiters: 'a deal contract needs at least 3 different arbiters recorded',
  bad_threshold: 'the arbiter threshold must be at least 2 and not more than the number of arbiters',
  low_ttl: 'its storage has under 30 days left: extend it first',
};

export type PublishInput = { kind: string; status: string; wasmHash: string; arbiters: readonly string[]; threshold: number };

/** Why this contract must not be made public yet (empty = fine). daysLeft is null when the network did not answer, which does not block. */
export function publishBlockers(c: PublishInput, daysLeft: number | null): PublishBlocker[] {
  const out: PublishBlocker[] = [];
  if (c.status === 'retired') out.push('retired');
  if (!c.wasmHash.trim()) out.push('no_hash');
  if (c.kind === 'deal') {
    const n = new Set(c.arbiters.map((a) => a.trim()).filter(Boolean)).size;
    if (n < PUBLISH_MIN_ARBITERS) out.push('few_arbiters');
    if (!(c.threshold >= PUBLISH_MIN_THRESHOLD && c.threshold <= n)) out.push('bad_threshold');
  }
  if (daysLeft !== null && daysLeft < PUBLISH_MIN_DAYS) out.push('low_ttl');
  return out;
}

export const blockerText = (b: readonly PublishBlocker[]): string => 'Not ready to publish: ' + b.map((x) => TEXT[x]).join('; ') + '.';
