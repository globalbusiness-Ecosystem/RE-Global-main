// Is this deal on the chain really the deal of that platform contract? A tie is permanent, so it is refused unless the buyer,
// the amount, the token and the state all agree. Pure: it compares what the caller read from our records, Pi and the chain.
import { TOKEN_DECIMALS, viewDeal, fmtUnits, type DealView } from '@/lib/chain-deal-view';

export const PROBLEMS = ['contract_not_completed', 'contract_not_pi', 'no_pi_payment', 'payment_not_completed', 'payment_amount', 'buyer_unknown', 'deal_unreadable', 'buyer', 'amount', 'token', 'not_funded', 'cancelled'] as const;
export type Problem = (typeof PROBLEMS)[number];

export type PlatformContract = { status?: unknown; amount?: unknown; currency?: unknown };
export type PiFacts = { amount?: unknown; from_address?: unknown; status?: { developer_completed?: boolean; transaction_verified?: boolean; cancelled?: boolean; user_cancelled?: boolean } } | null;

export type DealFacts = { buyer: string; payer: string; amount: string; paid: string; state: string };
export type BindingCheck = { problems: Problem[]; facts: DealFacts };

const units = (n: unknown): bigint | null => {
  const x = Number(n);
  return Number.isFinite(x) && x > 0 ? BigInt(Math.round(x * 10 ** TOKEN_DECIMALS)) : null;
};

/** `native` is the deal as the chain stores it; `payment` the Pi payment the platform contract was signed for (null: there is none). */
export function checkBinding(contract: PlatformContract, payment: PiFacts, native: unknown, piToken: string): BindingCheck {
  const problems: Problem[] = [];
  const deal: DealView | null = viewDeal(native);
  const buyer = String((native as { buyer?: unknown } | null)?.buyer ?? '');
  const payer = String(payment?.from_address ?? '');
  const paid = units(contract.amount);

  if (contract.status !== 'completed') problems.push('contract_not_completed');
  if (contract.currency !== 'Pi') problems.push('contract_not_pi');
  if (!payment) problems.push('no_pi_payment');
  else {
    const s = payment.status ?? {};
    if (!s.developer_completed || !s.transaction_verified || s.cancelled || s.user_cancelled) problems.push('payment_not_completed');
    if (units(payment.amount) !== paid) problems.push('payment_amount');
    // The wallet that paid on Pi is the only buyer wallet the platform knows for certain.
    if (!payer) problems.push('buyer_unknown');
  }
  if (!deal || !buyer) problems.push('deal_unreadable');
  else {
    if (payer && buyer !== payer) problems.push('buyer');
    if (paid === null || deal.price !== paid) problems.push('amount');
    // The amounts are comparable only when the deal is in Pi itself.
    if (deal.token !== piToken) problems.push('token');
    if (deal.state === 'Created') problems.push('not_funded');
    if (deal.state === 'Cancelled') problems.push('cancelled');
  }
  return { problems, facts: { buyer, payer, amount: deal ? fmtUnits(deal.price) : '', paid: paid === null ? '' : fmtUnits(paid), state: deal?.state ?? '' } };
}
