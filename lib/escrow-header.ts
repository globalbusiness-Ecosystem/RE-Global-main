import { registryStats } from '@/lib/registry-overview';
import { NETWORKS } from '@/lib/escrow-config';

// What the top banner of the Escrow section shows. Pure: it counts the rows the section already loaded; it reads no network and holds no key.

type Row = Parameters<typeof registryStats>[0][number] & { network?: string };

export type Banner = { live: number; retired: number; visible: number; hidden: number; noHash: number; allMustSign: number; networks: string[]; testnetOnly: boolean };

export function bannerStats(rows: Row[]): Banner {
  const live = rows.filter((r) => r.status !== 'retired');
  const s = registryStats(live);
  const networks = [...new Set(rows.map((r) => r.network ?? 'pi-testnet'))].filter((n) => n in NETWORKS);
  return { live: live.length, retired: rows.length - live.length, visible: s.visible, hidden: s.hidden, noHash: s.noHash, allMustSign: s.allMustSign, networks, testnetOnly: networks.every((n) => n === 'pi-testnet') };
}

// Quick jumps: the tab ids of the section that the owner opens most (they must exist in escrow-tab.tsx).
export const QUICK = [
  { id: 'ready', icon: '🚦' },
  { id: 'registry', icon: '📋' },
  { id: 'ttl', icon: '⏳' },
  { id: 'emergency', icon: '🛑' },
  { id: 'lab', icon: '🧪' },
] as const;

/** The one thing to look at first, chosen from the counts (most urgent first); null when there is nothing to flag. */
export function firstConcern(b: Banner): 'noLive' | 'allMustSign' | 'noHash' | 'hiddenOnly' | null {
  if (b.live === 0) return 'noLive';
  if (b.allMustSign > 0) return 'allMustSign';
  if (b.noHash > 0) return 'noHash';
  if (b.visible === 0) return 'hiddenOnly';
  return null;
}
