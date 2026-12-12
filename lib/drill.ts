import { isContractId } from '@/lib/escrow-config';

// The log of emergency stop drills: the owner writes down that the arbiters really paused and resumed a contract, and when. A pause you have never practised is a
// pause you will fumble on the day, so the go-live list asks for a recent drill for every live contract. The log is the owner's own word, not proof from the network.
// Pure: it cleans and reads the log and touches nothing else.

export const MAX_DRILLS = 100;
export const MAX_NOTE = 200;
export const MAX_MINUTES = 1440;
/** A drill older than this no longer counts: people, devices and keys change. */
export const FRESH_DAYS = 90;

export type DrillEntry = { contractId: string; by: string; at: string; minutes: number | null; note: string };
export type DrillState = 'never' | 'stale' | 'fresh';

const noControl = (s: string): string => Array.from(s, (c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? ' ' : c)).join('');
export const cleanNote = (v: unknown): string => (typeof v === 'string' ? noControl(v).replace(/ +/g, ' ').trim().slice(0, MAX_NOTE) : '');
/** Whole minutes from 1 to a day, or null when empty or not that. */
export const cleanMinutes = (v: unknown): number | null => {
  const n = typeof v === 'string' && /^[0-9]{1,4}$/.test(v.trim()) ? Number(v.trim()) : typeof v === 'number' ? v : NaN;
  return Number.isInteger(n) && n >= 1 && n <= MAX_MINUTES ? n : null;
};

/** The log as stored, keeping only well formed entries (the newest MAX_DRILLS). */
export function cleanDrills(raw: unknown): DrillEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: DrillEntry[] = [];
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    if (typeof o.contractId !== 'string' || !isContractId(o.contractId) || typeof o.by !== 'string' || !o.by.trim() || typeof o.at !== 'string' || !Number.isFinite(Date.parse(o.at))) continue;
    out.push({ contractId: o.contractId, by: o.by.trim().slice(0, 60), at: new Date(Date.parse(o.at)).toISOString(), minutes: cleanMinutes(o.minutes), note: cleanNote(o.note) });
  }
  return out.slice(-MAX_DRILLS);
}

/** The newest drill of a contract, or null. */
export function lastDrill(drills: DrillEntry[], contractId: string): DrillEntry | null {
  let best: DrillEntry | null = null;
  for (const d of drills) if (d.contractId === contractId && (!best || Date.parse(d.at) > Date.parse(best.at))) best = d;
  return best;
}

/** Whole days since the newest drill of the contract (0 for today), or null when there is none. `nowMs` is the clock the caller reads. */
export function drillAgeDays(drills: DrillEntry[], contractId: string, nowMs: number): number | null {
  const d = lastDrill(drills, contractId);
  return d ? Math.max(0, Math.floor((nowMs - Date.parse(d.at)) / 86_400_000)) : null;
}

export function drillState(drills: DrillEntry[], contractId: string, nowMs: number): DrillState {
  const age = drillAgeDays(drills, contractId, nowMs);
  return age === null ? 'never' : age <= FRESH_DAYS ? 'fresh' : 'stale';
}
