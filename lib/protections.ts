// What a person is protected by, stated from the facts of the contract code. The numbers here are the limits written in the Rust contracts;
// tests/protections.test.ts reads contracts/deal/src/lib.rs and contracts/shares/src/lib.rs and fails if a number or a claim stops being true.
// Pure: no key, no network.

export const FACTS = { maxFeePct: 5, maxDeadlineDays: 180, timelockHours: 48, disputeExpiryDays: 60 } as const;

export type ProtectionId = 'locked' | 'refund' | 'dispute' | 'majority' | 'expiry' | 'fee' | 'immutable' | 'timelock' | 'supply';

/** The protections that are true for a contract of this kind, in the order they are shown. A single signer or a lone arbiter is not called a majority. */
export function protectionsFor(kind: string, required: number): ProtectionId[] {
  if (kind === 'deal') {
    const ids: ProtectionId[] = ['locked', 'refund', 'dispute'];
    if (required >= 2) ids.push('majority');
    ids.push('expiry', 'fee', 'immutable', 'timelock');
    return ids;
  }
  if (kind === 'shares') return ['immutable', 'supply', 'timelock'];
  return [];
}

/** The numbers a protection sentence needs. */
export const protectionVars = (required: number, total: number): Record<string, number> => ({
  days: FACTS.maxDeadlineDays, expiryDays: FACTS.disputeExpiryDays, pct: FACTS.maxFeePct, hours: FACTS.timelockHours, k: required, n: total,
});
