import 'server-only';
import { listDeployed } from '@/lib/deployed-contracts-server';
import { pickFeatured, toPublic, type OnchainPublic } from '@/lib/onchain-link';

/** What anyone may see: only contracts the owner chose to show, never the arbiter addresses. */
export async function publicById(contractId: string): Promise<OnchainPublic | null> {
  const r = (await listDeployed()).find((x) => x.contractId === contractId);
  return r ? toPublic(r) : null;
}
export async function featuredPublic(): Promise<OnchainPublic | null> {
  return pickFeatured(await listDeployed());
}
