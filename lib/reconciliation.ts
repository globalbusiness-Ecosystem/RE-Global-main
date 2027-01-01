// The daily comparison of what we sent and recorded with what the network shows. Pure: the rules of the report and of its alerts.
import { worst, type DealState, type Finding } from '@/lib/deal-snapshot';

/** A sent transaction the network has not answered for after this long needs a look. */
export const STALE_AFTER_MS = 15 * 60 * 1000;
/** Unresolved and failed transactions raise an alert for this long; the report keeps showing the unresolved ones. */
export const ALERT_FOR_MS = 14 * 24 * 60 * 60 * 1000;

export type DealRow = { platformId: string; contractId: string; dealId: string; propertyTitle: string; state: DealState | ''; findings: Finding[]; checkedMs: number; triedMs: number };
export type TxRow = { hash: string; fn: string; contractId: string; atMs: number; error: string };
export type Report = { atMs: number; deals: DealRow[]; orphans: number; stale: TxRow[]; failed: TxRow[]; settled: number };

/** What needs a person now, as counts. A report is never read as "all good" for a deal it could not check. */
export function problemsOf(r: Report, now: number) {
  const levels = r.deals.map((d) => worst(d.findings));
  const bad = levels.filter((l) => l === 'bad').length;
  const recent = (t: TxRow) => now - t.atMs < ALERT_FOR_MS;
  return { deals: bad + levels.filter((l) => l === 'warn').length + r.orphans, dealsBad: bad, stale: r.stale.filter(recent).length, failed: r.failed.filter(recent).length };
}

/** The least recently tried first, so a run that stops on time never leaves the same ones behind. */
export const oldestFirst = <T,>(list: readonly T[], tried: (x: T) => number): T[] => [...list].sort((a, b) => tried(a) - tried(b));
