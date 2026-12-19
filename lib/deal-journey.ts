// Where a deal stands and what can happen next, read only from the deal's own data and the clock, following the contract's rules (contracts/deal/src/lib.rs):
// who may do each step, and when. Pure: no network, no key. The screen shows it; the steps are then prepared and signed elsewhere (phases 405 and 406).
import type { DealRecord } from '@/lib/contract-record';
import { isOpenState } from '@/lib/deal-wallets';
import type { StepId } from '@/lib/tx-steps';

export const DISPUTE_EXPIRY_SECS = 60 * 24 * 60 * 60;
export type Role = 'buyer' | 'lead' | 'anyone' | 'arbiters';
export type Why = 'fund' | 'cancel_buyer' | 'cancel_expired' | 'approve_buyer' | 'approve_lead' | 'release' | 'dispute' | 'refund_lead' | 'refund_buyer_late' | 'resolve' | 'expire';
export type Action = { step: StepId; role: Role; why: Why; milestone: number | null; who: string; input: Record<string, string> };
export type Later = { step: StepId; why: 'expire'; atSec: number };
export type Journey = {
  open: boolean; state: string; late: boolean;
  actions: Action[]; later: Later[]; waitingFor: Role[];
  progress: { total: number; open: number; released: number; refunded: number; settled: number };
};

const leadOf = (d: DealRecord): string => d.payees[0]?.addr ?? '';
const ROLE_ORDER: Role[] = ['buyer', 'lead', 'arbiters', 'anyone'];

/** What the deal needs now. `nowSec` is the clock the caller reads. A step is listed only when the contract would accept it at this moment. */
export function journeyOf(d: DealRecord, nowSec: number): Journey {
  const lead = leadOf(d);
  const late = nowSec >= d.deadline;
  const progress = { total: d.milestones.length, open: 0, released: 0, refunded: 0, settled: 0 };
  for (const m of d.milestones) { if (m.state === 'Open') progress.open++; else if (m.state === 'Released') progress.released++; else if (m.state === 'Refunded') progress.refunded++; else if (m.state === 'Settled') progress.settled++; }
  const actions: Action[] = [];
  const later: Later[] = [];
  const add = (step: StepId, role: Role, why: Why, milestone: number | null, who: string, extra: Record<string, string> = {}) => {
    const input: Record<string, string> = { deal: d.id, ...extra };
    if (milestone !== null) input.milestone = String(milestone);
    if (step === 'approve' || step === 'dispute' || step === 'refund') input.who = who;
    actions.push({ step, role, why, milestone, who, input });
  };
  if (d.state === 'Created') {
    if (!late) { add('fund', 'buyer', 'fund', null, d.buyer); add('cancel', 'buyer', 'cancel_buyer', null, d.buyer); }
    else add('cancel', 'anyone', 'cancel_expired', null, '');
  } else if (d.state === 'Funded') {
    d.milestones.forEach((m, i) => {
      if (m.state !== 'Open') return;
      if (m.buyerOk && m.leadOk) { add('release', 'anyone', 'release', i, ''); return; }
      if (late) return;
      if (!m.buyerOk) add('approve', 'buyer', 'approve_buyer', i, d.buyer);
      if (!m.leadOk) add('approve', 'lead', 'approve_lead', i, lead);
    });
    if (!late) { add('dispute', 'buyer', 'dispute', null, d.buyer); add('dispute', 'lead', 'dispute', null, lead); }
    add('refund', 'lead', 'refund_lead', null, lead);
    if (late && d.milestones.some((m) => m.state === 'Open' && !(m.buyerOk && m.leadOk))) add('refund', 'buyer', 'refund_buyer_late', null, d.buyer);
  } else if (d.state === 'Disputed') {
    add('resolve', 'arbiters', 'resolve', null, '');
    add('refund', 'lead', 'refund_lead', null, lead);
    const at = d.disputedAt + DISPUTE_EXPIRY_SECS;
    if (nowSec >= at) add('expire_dispute', 'anyone', 'expire', null, ''); else later.push({ step: 'expire_dispute', why: 'expire', atSec: at });
  }
  // who the deal is waiting for: the steps that move it forward (a dispute, a refund or a cancel are choices, not waiting)
  const roles = new Set<Role>(actions.filter((a) => a.step !== 'refund' && a.step !== 'cancel' && a.step !== 'dispute').map((a) => a.role));
  if (!roles.size) for (const a of actions) roles.add(a.role);
  return { open: isOpenState(d.state), state: d.state, late, actions, later, waitingFor: ROLE_ORDER.filter((r) => roles.has(r)), progress };
}
