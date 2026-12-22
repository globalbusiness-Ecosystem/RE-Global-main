// Where a person stands on the way to earning as a partner: apply, review, activation, promoting. Pure: no network.
export type PartnerStatusLike = 'pending' | 'approved' | 'rejected' | 'suspended' | null | undefined;

/** 0 = not signed in yet; 1 apply; 2 under review; 3 approved, link not used yet; 4 promoting (at least one customer invited). */
export function partnerStep(o: { signedIn: boolean; status: PartnerStatusLike; invited?: number }): { current: 0 | 1 | 2 | 3 | 4; blocked: boolean } {
  if (!o.signedIn) return { current: 0, blocked: false };
  if (o.status === 'pending') return { current: 2, blocked: false };
  if (o.status === 'suspended') return { current: 3, blocked: true };
  if (o.status === 'approved') return { current: (o.invited ?? 0) > 0 ? 4 : 3, blocked: false };
  return { current: 1, blocked: false };
}
