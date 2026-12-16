import type { AdminRole } from '@/lib/admin-roles';

// Which screens of the Identity and compliance section each role opens. The server enforces the real limits (card orders are money,
// so they stay behind the finance grant); this only keeps a role from opening a screen that would be refused.
export const TRUST_SECTIONS: Record<AdminRole, string[]> = {
  owner: ['kyc', 'card-orders', 'compliance'],
  compliance: ['kyc', 'compliance'],
  reviewer: ['kyc', 'compliance'],
  finance: ['card-orders'],
  content: [],
  viewer: [],
};

export const trustSectionsFor = (role: AdminRole): string[] => TRUST_SECTIONS[role] ?? [];
