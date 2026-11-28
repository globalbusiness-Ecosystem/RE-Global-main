'use client';

import AttentionPanel from './attention-panel';
import ReadinessPanel from './readiness-panel';
import SubTabs from './sub-tabs';

// The "Alerts" tab: what needs the admin now, and whether the platform is ready to open to the public.
export default function AlertsTab({ onUnauthorized, goto }: { onUnauthorized: () => void; goto: (tab: string) => void }) {
  return (
    <SubTabs
      storeKey="alerts"
      tabs={[
        { id: 'attention', icon: '🔔', label: 'محتاج انتباهك', render: () => <AttentionPanel onUnauthorized={onUnauthorized} goto={goto} /> },
        { id: 'readiness', icon: '🚀', label: 'جاهزية الإطلاق', render: () => <ReadinessPanel onUnauthorized={onUnauthorized} /> },
      ]}
    />
  );
}
