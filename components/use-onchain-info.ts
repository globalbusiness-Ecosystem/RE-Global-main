import { useEffect, useState } from 'react';
import type { OnchainPublic } from '@/lib/onchain-link';

// Public data only. Many cards on one screen ask the same thing, so an answer is kept for 30 seconds and shared.
const TTL = 30_000;
const cache = new Map<string, { at: number; p: Promise<OnchainPublic | null> }>();
function load(url: string): Promise<OnchainPublic | null> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit.p;
  const p = fetch(url, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => (d?.contract ?? null) as OnchainPublic | null)
    .catch(() => null);
  cache.set(url, { at: Date.now(), p });
  return p;
}
function useInfo(url: string | null): OnchainPublic | null {
  const [info, setInfo] = useState<OnchainPublic | null>(null);
  useEffect(() => {
    let live = true;
    if (!url) { setInfo(null); return; }
    load(url).then((c) => { if (live) setInfo(c); });
    return () => { live = false; };
  }, [url]);
  return info;
}

// The smart contract the owner chose to show: the one named on a platform contract, or else the platform's published one.
export function useOnchainInfo(contractId?: string): OnchainPublic | null {
  return useInfo(contractId ? `/api/onchain?id=${encodeURIComponent(contractId)}` : '/api/onchain');
}
// The contract that guards one property, or null when there is none to show.
export function useOnchainGuard(propertyId?: string): OnchainPublic | null {
  return useInfo(propertyId ? `/api/onchain?property=${encodeURIComponent(propertyId)}` : null);
}
