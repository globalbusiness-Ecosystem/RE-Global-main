import { useEffect, useState } from 'react';
import type { OnchainPublic } from '@/lib/onchain-link';

// The smart contract the owner chose to show: the one named on a platform contract, or else the platform's published one. Public data only.
export function useOnchainInfo(contractId?: string): OnchainPublic | null {
  const [info, setInfo] = useState<OnchainPublic | null>(null);
  useEffect(() => {
    let live = true;
    fetch(contractId ? `/api/onchain?id=${encodeURIComponent(contractId)}` : '/api/onchain', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (live) setInfo(d?.contract ?? null); })
      .catch(() => { if (live) setInfo(null); });
    return () => { live = false; };
  }, [contractId]);
  return info;
}
