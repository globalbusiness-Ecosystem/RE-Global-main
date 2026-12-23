'use client';

import PartnerApplicationsPanel from './partner-applications-panel';
import PartnerProgramSettings from './partner-program-settings';
import PartnerCommissionsPanel from './partner-commissions-panel';
import PartnerReferralsPanel from './partner-referrals-panel';
import PartnerProjectsPanel from './partner-projects-panel';
import SubTabs from './sub-tabs';

// The partner program has its own section: who applied and their projects, what they earned, the rates and levels, and who was referred by whom.
export default function PartnersTab({ onUnauthorized }: { onUnauthorized: () => void }) {
  const u = onUnauthorized;
  return (
    <SubTabs
      storeKey="partners"
      tabs={[
        {
          id: 'requests', icon: '📥', label: 'الطلبات والمشاريع',
          render: () => (
            <>
              <PartnerApplicationsPanel onUnauthorized={u} />
              <div className="mt-4"><PartnerProjectsPanel onUnauthorized={u} /></div>
            </>
          ),
        },
        { id: 'commissions', icon: '💰', label: 'العمولات', render: () => <PartnerCommissionsPanel onUnauthorized={u} /> },
        { id: 'program', icon: '⚙️', label: 'النسب والمستويات', render: () => <PartnerProgramSettings onUnauthorized={u} /> },
        { id: 'referrals', icon: '🔗', label: 'الإحالات', render: () => <PartnerReferralsPanel onUnauthorized={u} /> },
      ]}
    />
  );
}
