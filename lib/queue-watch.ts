import type { Settings } from '@/lib/instance-state';

// What to tell the owner about who controls a contract right now: a registry that no longer matches the network (the commands on the emergency tab are built from the
// registry, so they would carry the wrong signers) and a change of arbiters that is waiting out the timelock (it takes effect by itself unless the quorum cancels it).
// Pure.

export type NoteId = 'drift' | 'queued_waiting' | 'queued_ready' | 'adds' | 'removes' | 'threshold';
export type Note = { id: NoteId; vars: Record<string, string | number> };

export const shortAddr = (a: string) => `${a.slice(0, 5)}…${a.slice(-4)}`;
export const fmtEta = (secs: number) => new Date(secs * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

/** Who is in `next` and not in `current` (added), and who is in `current` and not in `next` (removed). */
export function diffSets(current: string[], next: string[]): { added: string[]; removed: string[] } {
  return { added: next.filter((a) => !current.includes(a)), removed: current.filter((a) => !next.includes(a)) };
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && diffSets(a, b).added.length === 0 && diffSets(a, b).removed.length === 0;

/** The notes for one contract: `live` is what the network holds, `registry` is what we have listed, `now` is unix seconds. */
export function watchNotes(live: Settings, registry: { arbiters: string[]; threshold: number }, now: number): Note[] {
  const notes: Note[] = [];
  if (live.arbiters && live.threshold !== null && (!sameSet(live.arbiters, registry.arbiters) || live.threshold !== registry.threshold)) notes.push({ id: 'drift', vars: {} });
  const q = live.queued;
  if (q) {
    notes.push({ id: q.eta <= now ? 'queued_ready' : 'queued_waiting', vars: { when: fmtEta(q.eta) } });
    const d = live.arbiters ? diffSets(live.arbiters, q.arbiters) : { added: q.arbiters, removed: [] };
    if (d.added.length) notes.push({ id: 'adds', vars: { list: d.added.map(shortAddr).join(', ') } });
    if (d.removed.length) notes.push({ id: 'removes', vars: { list: d.removed.map(shortAddr).join(', ') } });
    if (live.threshold !== null && q.threshold !== live.threshold) notes.push({ id: 'threshold', vars: { a: live.threshold, b: q.threshold } });
  }
  return notes;
}
