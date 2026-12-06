'use client';

import PayoutsPanel from './payouts-panel';
import DistributionsPanel from './distributions-panel';
import CardOrdersPanel from './card-orders-panel';
import KycPanel from './kyc-panel';
import CompliancePanel from './compliance-panel';
import MarketFeeSettings from './market-fee-settings';
import MarketAdminPanel from './market-admin-panel';
import BookingsPanel from './bookings-panel';
import BlockDates from './block-dates';
import ReviewsPanel from './reviews-panel';
import ReviewStats from './review-stats';
import NotifyPanel from './notify-panel';
import CancellationSettings from './cancellation-settings';
import OccupancyPanel from './occupancy-panel';
import ArrivalsPanel from './arrivals-panel';
import HoldingsPanel from './holdings-panel';
import PaymentsList from './payments-list';
import PartnerApplicationsPanel from './partner-applications-panel';
import PartnerProgramSettings from './partner-program-settings';
import PartnerCommissionsPanel from './partner-commissions-panel';
import PartnerReferralsPanel from './partner-referrals-panel';
import PartnerProjectsPanel from './partner-projects-panel';
import MoneyPlanPanel from './money-plan-panel';
import EscrowConfigPanel from './escrow-config-panel';
import DeployedContractsPanel from './deployed-contracts-panel';
import SecurityLabPanel from './security-lab-panel';
import SharesDeployPanel from './shares-deploy-panel';
import SubTabs from './sub-tabs';

// Three groups, each in one run: money (payments, card orders, payouts, income, shares, partners),
// identity and compliance, and stays (bookings, reviews and policies).
export default function PaymentsTab({ onUnauthorized }: { onUnauthorized: () => void }) {
  const u = onUnauthorized;
  return (
    <SubTabs
      storeKey="payments"
      tabs={[
        { id: 'payments', icon: '💳', label: 'المدفوعات', group: 'money', render: () => <PaymentsList onUnauthorized={u} /> },
        { id: 'card-orders', icon: '🧾', label: 'طلبات البطاقة', group: 'money', render: () => <CardOrdersPanel onUnauthorized={u} /> },
        { id: 'payouts', icon: '💸', label: 'التحويلات والاستردادات', group: 'money', render: () => <PayoutsPanel onUnauthorized={u} /> },
        { id: 'distributions', icon: '📊', label: 'توزيع العوائد', group: 'money', render: () => <DistributionsPanel onUnauthorized={u} /> },
        { id: 'money-plan', icon: '🌍', label: 'الخطة المالية', group: 'money', render: () => <MoneyPlanPanel onUnauthorized={u} /> },
        { id: 'escrow', icon: '🔏', label: 'عقد الضمان', group: 'money', render: () => (<><EscrowConfigPanel onUnauthorized={u} /><div className="mt-4"><DeployedContractsPanel onUnauthorized={u} /></div><div className="mt-4"><SharesDeployPanel onUnauthorized={u} /></div><div className="mt-4"><SecurityLabPanel onUnauthorized={u} /></div></>) },
        {
          id: 'shares', icon: '🧩', label: 'سوق الحصص', group: 'money',
          render: () => (
            <>
              <HoldingsPanel onUnauthorized={u} />
              <MarketAdminPanel onUnauthorized={u} />
              <MarketFeeSettings onUnauthorized={u} />
            </>
          ),
        },
        { id: 'partners', icon: '🤝', label: 'الشركاء', group: 'money', render: () => (<><PartnerApplicationsPanel onUnauthorized={u} /><div className="mt-4"><PartnerProjectsPanel onUnauthorized={u} /></div><div className="mt-4"><PartnerProgramSettings onUnauthorized={u} /></div><div className="mt-4"><PartnerCommissionsPanel onUnauthorized={u} /></div><div className="mt-4"><PartnerReferralsPanel onUnauthorized={u} /></div></>) },
        { id: 'kyc', icon: '🪪', label: 'التحقق من الهوية', group: 'trust', render: () => <KycPanel onUnauthorized={u} /> },
        { id: 'compliance', icon: '🛡️', label: 'سجل الامتثال', group: 'trust', render: () => <CompliancePanel onUnauthorized={u} /> },
        {
          id: 'bookings', icon: '🛏️', label: 'الحجوزات', group: 'stays',
          render: () => (
            <>
              <BookingsPanel onUnauthorized={u} />
              <ArrivalsPanel onUnauthorized={u} />
              <OccupancyPanel onUnauthorized={u} />
              <BlockDates onUnauthorized={u} />
            </>
          ),
        },
        {
          id: 'policies', icon: '⭐', label: 'التقييمات والسياسات', group: 'stays',
          render: () => (
            <>
              <ReviewStats onUnauthorized={u} />
              <ReviewsPanel onUnauthorized={u} />
              <CancellationSettings onUnauthorized={u} />
              <NotifyPanel onUnauthorized={u} />
            </>
          ),
        },
      ]}
    />
  );
}
