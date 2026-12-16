'use client';

import PayoutsPanel from './payouts-panel';
import DistributionsPanel from './distributions-panel';
import PricingSettings from './pricing-settings';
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
import SubTabs from './sub-tabs';

// Two groups, each in one run: money (payments, payouts, income, the Pi rate, shares, partners) and stays (bookings, reviews and policies).
// Identity, compliance and card orders have their own section now (trust-tab.tsx).
export default function PaymentsTab({ onUnauthorized }: { onUnauthorized: () => void }) {
  const u = onUnauthorized;
  return (
    <SubTabs
      storeKey="payments"
      tabs={[
        { id: 'payments', icon: '💳', label: 'المدفوعات', group: 'money', render: () => <PaymentsList onUnauthorized={u} /> },
        { id: 'payouts', icon: '💸', label: 'التحويلات والاستردادات', group: 'money', render: () => <PayoutsPanel onUnauthorized={u} /> },
        { id: 'distributions', icon: '📊', label: 'توزيع العوائد', group: 'money', render: () => <DistributionsPanel onUnauthorized={u} /> },
        { id: 'money-plan', icon: '🌍', label: 'الخطة المالية', group: 'money', render: () => <MoneyPlanPanel onUnauthorized={u} /> },
        { id: 'pricing', icon: '💱', label: 'سعر Pi', group: 'money', render: () => <PricingSettings onUnauthorized={u} /> },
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
