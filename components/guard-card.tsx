'use client';

import { cv } from '@/lib/contract-view-labels';
import { verifyChainPath, type OnchainPublic } from '@/lib/onchain-link';
import { useOnchainGuard } from '@/components/use-onchain-info';
import { ProtectionList } from '@/components/protection-list';

const RTL = ['ar', 'ur'];

// "This property is guarded by a smart contract": how many signatures release the money, the test-network note, and the public page.
// pay = the one-line form used next to the payment. Shows no signer address, only how many must sign.
export function GuardCard({ info, language, pay }: { info: OnchainPublic; language: string; pay?: boolean }) {
  const dir = RTL.includes(language) ? 'rtl' : 'ltr';
  if (pay) {
    return (
      <p dir={dir} className="text-xs text-amber-300" data-testid="guard-pay">
        🛡️ {cv('guardPay', language)}{' '}
        <a href={verifyChainPath(info.contractId)} className="underline">{cv('chainOpen', language)}</a>
      </p>
    );
  }
  return (
    <div dir={dir} className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs" data-testid="guard-card">
      <p className="font-semibold text-amber-300">🛡️ {cv('guardTitle', language)}</p>
      <p className="mt-1">{cv('chainSigners', language, { k: info.required, n: info.total })}</p>
      <p className="mt-0.5 opacity-70">{cv('chainTest', language)}</p>
      <ProtectionList info={info} language={language} />
      <a href={verifyChainPath(info.contractId)} className="mt-1 inline-block text-accent underline">{cv('chainOpen', language)}</a>
    </div>
  );
}

/** The card for one property on a screen; nothing at all when there is no contract to show. */
export function PropertyGuard({ propertyId, language, pay }: { propertyId: string; language: string; pay?: boolean }) {
  const info = useOnchainGuard(propertyId);
  return info ? <GuardCard info={info} language={language} pay={pay} /> : null;
}
