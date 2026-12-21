import 'server-only';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { readTtl } from '@/lib/ttl-server';
import { daysLeft, lowTtl } from '@/lib/ttl';

const MAX_CONTRACTS = 12;
const TIMEOUT_MS = 8000;

/** Read only. The remaining days of every active listed contract, for the admin alert. A contract the network did not answer for is skipped (that is not news); an archived one counts as 0 days. */
export async function contractTtlAlert() {
  const rows = (await listDeployed()).filter((c) => c.status !== 'retired').slice(0, MAX_CONTRACTS);
  const one = async (id: string): Promise<number | null> => {
    const r = await readTtl(id);
    if (r.read === 'unreachable') return null;
    if (r.read === 'not_found' || !r.instance) return 0;
    return Math.min(daysLeft(r.instance), ...(r.code ? [daysLeft(r.code)] : []));
  };
  const days: (number | null)[] = await Promise.race([
    Promise.all(rows.map((c) => one(c.contractId).catch(() => null))),
    new Promise<(number | null)[]>((res) => setTimeout(() => res([]), TIMEOUT_MS)),
  ]);
  return lowTtl(days.filter((d): d is number => typeof d === 'number'));
}
