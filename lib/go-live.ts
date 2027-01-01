import { contractChecks, labKindOf, pageState } from '@/lib/contract-lab';
import { expectedKind, isShareProperty, type PathProperty } from '@/lib/property-path';
import type { AuditRecord, LabReport, Scenario } from '@/lib/security-lab';
import type { DeployedContract } from '@/lib/deployed-contracts';
import { drillState, type DrillEntry } from '@/lib/drill';
import { reviewArbiters } from '@/lib/arbiter-review';
import { shortAddr, watchNotes } from '@/lib/queue-watch';
import type { Settings } from '@/lib/instance-state';
import { ttlVerdict, type TtlFact } from '@/lib/ttl';

// One page that answers "can we go live?": it gathers what the lab, the contract list and the properties already say and shows what is still missing.
// Pure: it reads facts the caller fetched and never touches the network, a key or the database.

export const ITEMS = ['report_open', 'report_received', 'contract_deal', 'contract_shares', 'arbiters_sound', 'chain_matches', 'storage_alive', 'hash_recorded', 'audit', 'drill_done', 'properties_tied', 'properties_proven'] as const;
export type ItemId = (typeof ITEMS)[number];
export type ItemState = 'ok' | 'bad' | 'warn' | 'na';
export type Item = { id: ItemId; state: ItemState; n?: number; of?: number; which?: string[] }; // which: the contracts that are not fine yet, short, so the page can name them

export type ReadinessInput = {
  reportConfigured: boolean; report: LabReport | null; audit: AuditRecord | null; cat: Scenario[];
  contracts: DeployedContract[]; properties: PathProperty[]; links: Record<string, string>;
  drills: DrillEntry[] | null; now: number; // the drill log (null when it could not be read) and the clock in ms
  chain: Record<string, Settings | null>; // what the network says about each contract of chainTargets (null or missing: it could not be read)
  code?: Record<string, string | null>; // the wasm hash each chainTargets contract runs (null: it could not be read)
  ttl: Record<string, TtlFact | null>; // what the network says about the storage of each live deal or shares contract (null or missing: it could not be read)
};

/** The contracts whose arbiters the network is compared with: public, live deal contracts that have arbiters in the registry. */
export const chainTargets = (contracts: DeployedContract[]): DeployedContract[] =>
  contracts.filter((c) => c.status !== 'retired' && c.kind === 'deal' && c.visibility === 'public' && c.arbiters.length > 0);

export function readiness(i: ReadinessInput): { items: Item[]; ready: boolean } {
  const live = i.contracts.filter((c) => c.status !== 'retired');
  const fit = (c: DeployedContract) => c.visibility === 'public' && pageState(contractChecks(c, i.report, i.audit, i.cat)) === 'ready';
  const items: Item[] = [];
  items.push({ id: 'report_open', state: i.reportConfigured ? 'ok' : 'bad' });
  items.push({ id: 'report_received', state: i.report ? 'ok' : 'bad' });
  items.push({ id: 'contract_deal', state: live.some((c) => c.kind === 'deal' && fit(c)) ? 'ok' : 'bad' });
  const needShares = i.properties.some((p) => isShareProperty(p.type));
  items.push({ id: 'contract_shares', state: !needShares ? 'na' : live.some((c) => c.kind === 'shares' && fit(c)) ? 'ok' : 'bad' });
  // The people who decide disputes and can pause the contract, for the contracts users can see: one or two arbiters is no real quorum (blocks); everyone having to sign,
  // a minority being enough, or one key on two contracts is a weakness to know about (warns).
  const pub = chainTargets(live);
  const found = reviewArbiters(pub);
  const weak = new Set(found.filter((f) => f.id === 'single' || f.id === 'few').map((f) => f.contractId));
  items.push({ id: 'arbiters_sound', state: pub.length === 0 ? 'na' : weak.size > 0 ? 'bad' : found.length > 0 ? 'warn' : 'ok', n: pub.length - weak.size, of: pub.length });
  // Does the network agree with our registry, and is nothing waiting to change who controls the contract? A difference or a waiting change blocks (the commands of the emergency
  // tab are built from the registry, and a change nobody expected applies by itself). A read that failed only warns: we can not tell.
  const verdicts = pub.map((c) => {
    const s = i.chain[c.contractId];
    const code = i.code?.[c.contractId];
    if (code && code !== c.wasmHash) return 'differs';
    if (!s || s.arbiters === null || s.threshold === null || (i.code && !code)) return 'unread';
    return watchNotes(s, { arbiters: c.arbiters, threshold: c.threshold }, Math.floor(i.now / 1000)).some((n) => n.id === 'drift' || n.id === 'queued_waiting' || n.id === 'queued_ready') ? 'differs' : 'same';
  });
  const agree = verdicts.filter((v) => v === 'same').length;
  items.push({ id: 'chain_matches', state: pub.length === 0 ? 'na' : verdicts.includes('differs') ? 'bad' : agree === pub.length ? 'ok' : 'warn', n: agree, of: pub.length, which: pub.filter((_, k) => verdicts[k] !== 'same').map((c) => shortAddr(c.contractId)) });
  // Does the storage of each live contract (its settings and its code) still have time? Nothing in the contract renews them: after the date they are archived and every call fails
  // until someone restores them. Under a week (or already archived) blocks, under a month or not readable only warns.
  const holders = live.filter((c) => c.kind === 'deal' || c.kind === 'shares');
  const lives = holders.map((c) => ttlVerdict(i.ttl[c.contractId]));
  items.push({ id: 'storage_alive', state: holders.length === 0 ? 'na' : lives.includes('bad') ? 'bad' : lives.every((v) => v === 'ok') ? 'ok' : 'warn', n: lives.filter((v) => v === 'ok').length, of: holders.length,
    which: holders.filter((_, k) => lives[k] !== 'ok').map((c) => { const f = i.ttl[c.contractId]; const d = f && f.read === 'ok' && f.instance ? Math.min(f.instance.days, f.code ? f.code.days : f.instance.days) : null; return `${shortAddr(c.contractId)} · ${f && f.read === 'not_found' ? 'archived' : d === null ? '?' : `${d}d`}`; }) });
  const tested = live.filter((c) => labKindOf(c.kind));
  const noHash = tested.filter((c) => !c.wasmHash).length;
  items.push({ id: 'hash_recorded', state: tested.length === 0 ? 'na' : noHash === 0 ? 'ok' : 'bad', n: tested.length - noHash, of: tested.length, which: tested.filter((c) => !c.wasmHash).map((c) => shortAddr(c.contractId)) });
  items.push({ id: 'audit', state: i.audit ? 'ok' : 'warn' }); // advice, not a blocker: the lab already gates the guarantee
  // A blocker: an emergency stop you never practised is a stop you will fumble, and the stop is the only safety net. null (log unreadable) counts as not practised.
  const drillable = live.filter((c) => c.kind === 'deal' || c.kind === 'shares');
  const drilled = i.drills ? drillable.filter((c) => drillState(i.drills!, c.contractId, i.now) === 'fresh').length : 0;
  items.push({ id: 'drill_done', state: drillable.length === 0 ? 'na' : drilled === drillable.length ? 'ok' : 'bad', n: drilled, of: drillable.length, which: drillable.filter((c) => !i.drills || drillState(i.drills, c.contractId, i.now) !== 'fresh').map((c) => shortAddr(c.contractId)) });
  const total = i.properties.length;
  const tied = i.properties.filter((p) => i.links[p.id]).length;
  items.push({ id: 'properties_tied', state: total === 0 ? 'na' : tied === total ? 'ok' : 'bad', n: tied, of: total });
  const proven = i.properties.filter((p) => {
    const c = live.find((x) => x.contractId === i.links[p.id]);
    return !!c && c.kind === expectedKind(p.type) && fit(c);
  }).length;
  items.push({ id: 'properties_proven', state: total === 0 ? 'na' : proven === total ? 'ok' : 'warn', n: proven, of: total });
  return { items, ready: items.every((x) => x.state !== 'bad') };
}

export type Summary = { total: number; ok: number; bad: ItemId[]; warn: ItemId[]; next: Item | null };

/** The short version for the top of the page: how many of the items that apply are done, which are red and orange, and the one to do next (the first red, else the first orange). */
export function summarize(items: Item[]): Summary {
  const counted = items.filter((x) => x.state !== 'na');
  return {
    total: counted.length,
    ok: counted.filter((x) => x.state === 'ok').length,
    bad: counted.filter((x) => x.state === 'bad').map((x) => x.id),
    warn: counted.filter((x) => x.state === 'warn').map((x) => x.id),
    next: counted.find((x) => x.state === 'bad') ?? counted.find((x) => x.state === 'warn') ?? null,
  };
}
