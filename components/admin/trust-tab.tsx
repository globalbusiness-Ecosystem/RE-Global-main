'use client';

import KycPanel from './kyc-panel';
import CompliancePanel from './compliance-panel';
import SubTabs from './sub-tabs';

// Identity and compliance, a section of its own: who is verified, and the register of legal deadlines. It used to be a group inside Payments;
// the compliance and reviewer roles now open this section instead of a Payments section most of whose screens they cannot use.
export default function TrustTab({ onUnauthorized }: { onUnauthorized: () => void }) {
  const u = onUnauthorized;
  return (
    <SubTabs
      storeKey="trust"
      tabs={[
        { id: 'kyc', icon: '🪪', label: 'التحقق من الهوية', render: () => <KycPanel onUnauthorized={u} /> },
        { id: 'compliance', icon: '🛡️', label: 'سجل الامتثال', render: () => <CompliancePanel onUnauthorized={u} /> },
      ]}
    />
  );
}
