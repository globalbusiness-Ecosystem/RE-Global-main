'use client';

import KycPanel from './kyc-panel';
import CardOrdersPanel from './card-orders-panel';
import CompliancePanel from './compliance-panel';
import SubTabs from './sub-tabs';
import type { AdminRole } from '@/lib/admin-roles';
import { trustSectionsFor } from '@/lib/trust-sections';

// Identity and compliance, a section of its own. Two groups, each in one run:
// identity and cards (who is verified, and the card sales that wait for hand-over, because the card buyer is the verified person),
// and compliance (the register of legal deadlines). Each role sees only the screens it can use.
export default function TrustTab({ onUnauthorized, role = 'owner' }: { onUnauthorized: () => void; role?: AdminRole }) {
  const u = onUnauthorized;
  const all = [
    { id: 'kyc', icon: '🪪', label: 'التحقق من الهوية', group: 'identity', render: () => <KycPanel onUnauthorized={u} /> },
    { id: 'card-orders', icon: '🧾', label: 'طلبات البطاقة', group: 'identity', render: () => <CardOrdersPanel onUnauthorized={u} /> },
    { id: 'compliance', icon: '🛡️', label: 'سجل الامتثال', group: 'compliance', render: () => <CompliancePanel onUnauthorized={u} /> },
  ];
  const mine = trustSectionsFor(role);
  return <SubTabs storeKey="trust" tabs={all.filter((t) => mine.includes(t.id))} />;
}
