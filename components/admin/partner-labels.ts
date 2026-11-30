import type { PartnerStatus, CommissionStatus } from '@/lib/partners';

// Only the badge colors live here; the words come from the translated panels (PARTNERS in lib/admin-panels-i18n).
export const PARTNER_STATUS_TONE: Record<PartnerStatus, 'gold' | 'green' | 'red' | 'gray'> = {
  pending: 'gold', approved: 'green', rejected: 'red', suspended: 'gray',
};
export const COMMISSION_STATUS_TONE: Record<CommissionStatus, 'gold' | 'green' | 'red'> = {
  accrued: 'gold', paid: 'green', void: 'red',
};
