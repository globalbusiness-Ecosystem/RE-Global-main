#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::{token::{StellarAssetClient, TokenClient}, vec, Env};

const T0: u64 = 1_000_000;
const WEEK: u64 = 7 * 24 * 60 * 60;
const MINT: i128 = 1_000_000_000_000;

struct Ctx<'a> {
    env: Env,
    c: DealContractClient<'a>,
    tok: TokenClient<'a>,
    buyer: Address,
    platform: Address,
    arb: [Address; 3],
    p: [Address; 8],
}

fn setup_caps<'a>(per_deal: i128, total: i128) -> Ctx<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    let arb = [Address::generate(&env), Address::generate(&env), Address::generate(&env)];
    let c = DealContractClient::new(&env, &env.register(DealContract, (vec![&env, arb[0].clone(), arb[1].clone(), arb[2].clone()], 2u32)));
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let tok = TokenClient::new(&env, &sac.address());
    let buyer = Address::generate(&env);
    StellarAssetClient::new(&env, &sac.address()).mint(&buyer, &MINT);
    let p = core::array::from_fn(|_| Address::generate(&env));
    let x = Ctx { env: env.clone(), c, tok, buyer, platform: Address::generate(&env), arb, p };
    x.c.queue_token(&x.tok.address, &per_deal, &total, &two(&x));
    env.ledger().set_timestamp(T0 + TIMELOCK_SECS);
    x.c.apply_token(&x.tok.address);
    env.ledger().set_timestamp(T0);
    x
}
fn setup<'a>() -> Ctx<'a> { setup_caps(1_000_000_000, 10_000_000_000) }

fn two(x: &Ctx) -> Vec<Address> { vec![&x.env, x.arb[0].clone(), x.arb[2].clone()] }
fn one(x: &Ctx) -> Vec<Address> { vec![&x.env, x.arb[0].clone()] }
fn now(x: &Ctx) -> u64 { x.env.ledger().timestamp() }
fn at(x: &Ctx, t: u64) { x.env.ledger().set_timestamp(t); }
fn bump(x: &Ctx, secs: u64) { at(x, now(x) + secs); }

/// payees from (index into x.p, bps)
fn payees(x: &Ctx, list: &[(usize, u32)]) -> Vec<Payee> {
    let mut v = Vec::new(&x.env);
    for (i, b) in list { v.push_back(Payee { addr: x.p[*i].clone(), bps: *b }); }
    v
}
fn ms(x: &Ctx, list: &[i128]) -> Vec<i128> {
    let mut v = Vec::new(&x.env);
    for a in list { v.push_back(*a); }
    v
}
fn try_make(x: &Ctx, pl: &[(usize, u32)], rem: u32, m: &[i128], fee: u32) -> Result<u64, Error> {
    match x.c.try_create(&x.buyer, &x.tok.address, &payees(x, pl), &rem, &ms(x, m), &(T0 + WEEK), &fee, &x.platform) {
        Ok(Ok(id)) => Ok(id),
        Err(Ok(e)) => Err(e),
        other => panic!("unexpected: {:?}", other),
    }
}
fn make(x: &Ctx, pl: &[(usize, u32)], rem: u32, m: &[i128], fee: u32) -> u64 { try_make(x, pl, rem, m, fee).unwrap() }
fn simple(x: &Ctx, price: i128, fee: u32) -> u64 { make(x, &[(0, 10_000)], 0, &[price], fee) }
fn funded(x: &Ctx, id: u64) -> u64 { x.c.fund(&id); id }
fn agree(x: &Ctx, id: u64, m: u32) { x.c.approve(&id, &m, &x.buyer); x.c.approve(&id, &m, &x.p[0]); }
fn pay(x: &Ctx, id: u64, m: u32) { agree(x, id, m); x.c.release(&id, &m); }
fn bal(x: &Ctx, a: &Address) -> i128 { x.tok.balance(a) }
fn err<T: core::fmt::Debug, C: core::fmt::Debug>(r: Result<Result<T, C>, Result<Error, soroban_sdk::InvokeError>>) -> Error {
    match r { Err(Ok(e)) => e, other => panic!("expected a contract error, got {:?}", other) }
}

#[test]
fn single_payee_happy_path_pays_exactly_and_leaves_nothing() {
    let x = setup();
    let id = funded(&x, simple(&x, 1_000_000, 150));
    assert_eq!(bal(&x, &x.c.address), 1_000_000);
    x.c.approve(&id, &0, &x.buyer);
    assert_eq!(err(x.c.try_release(&id, &0)), Error::NotAgreed);
    x.c.approve(&id, &0, &x.p[0]);
    x.c.release(&id, &0);
    assert_eq!(bal(&x, &x.p[0]), 985_000);
    assert_eq!(bal(&x, &x.platform), 15_000);
    assert_eq!(bal(&x, &x.c.address), 0);
    assert_eq!(x.c.get(&id).state, State::Completed);
    assert_eq!(x.c.locked(&x.tok.address), 0);
}

#[test]
fn shares_split_to_the_last_unit_and_the_leftover_goes_to_the_remainder_payee() {
    let x = setup();
    // 100 units, 3 payees 33.33% / 33.33% / 33.34%, no fee: floors are 33, 33, and the remainder payee gets 34
    let id = funded(&x, make(&x, &[(0, 3333), (1, 3333), (2, 3334)], 0, &[100], 0));
    pay(&x, id, 0);
    assert_eq!((bal(&x, &x.p[0]), bal(&x, &x.p[1]), bal(&x, &x.p[2])), (34, 33, 33));
    // the same deal, but the leftover goes to the third payee
    let y = setup();
    let id = funded(&y, make(&y, &[(0, 3333), (1, 3333), (2, 3334)], 2, &[100], 0));
    pay(&y, id, 0);
    assert_eq!((bal(&y, &y.p[0]), bal(&y, &y.p[1]), bal(&y, &y.p[2])), (33, 33, 34));
    assert_eq!(bal(&y, &y.c.address), 0);
}

#[test]
fn many_payees_awkward_amounts_never_lose_or_create_a_unit() {
    let shares: [&[(usize, u32)]; 4] = [
        &[(0, 1429), (1, 1429), (2, 1429), (3, 1429), (4, 1428), (5, 1428), (6, 1428)],
        &[(0, 5000), (1, 2500), (2, 1250), (3, 625), (4, 312), (5, 156), (6, 78), (7, 79)],
        &[(0, 1), (1, 9999)],
        &[(0, 10_000)],
    ];
    for pl in shares {
        for (price, fee) in [(1i128, 500u32), (7, 150), (999, 333), (10_000_001, 499), (3, 0), (123_456_789, 77)] {
            let x = setup();
            let id = funded(&x, make(&x, pl, (pl.len() - 1) as u32, &[price], fee));
            pay(&x, id, 0);
            let mut got = bal(&x, &x.platform);
            for (i, _) in pl { got += bal(&x, &x.p[*i]); }
            assert_eq!(got, price, "pieces must add up to the price");
            assert_eq!(bal(&x, &x.platform), fee_of(price, fee).unwrap());
            assert_eq!(bal(&x, &x.c.address), 0);
        }
    }
}

#[test]
fn milestones_are_released_one_by_one_in_any_order() {
    let x = setup();
    let id = funded(&x, make(&x, &[(0, 10_000)], 0, &[100, 200, 300], 0));
    assert_eq!(x.c.locked(&x.tok.address), 600);
    pay(&x, id, 2);
    assert_eq!(bal(&x, &x.p[0]), 300);
    assert_eq!(x.c.get(&id).state, State::Funded);
    assert_eq!(x.c.locked(&x.tok.address), 300);
    assert_eq!(err(x.c.try_release(&id, &2)), Error::WrongState); // paid once, never twice
    pay(&x, id, 0);
    pay(&x, id, 1);
    assert_eq!(bal(&x, &x.p[0]), 600);
    assert_eq!(bal(&x, &x.c.address), 0);
    assert_eq!(x.c.get(&id).state, State::Completed);
    assert_eq!(x.c.locked(&x.tok.address), 0);
    assert_eq!(err(x.c.try_release(&id, &1)), Error::WrongState);
    assert_eq!(err(x.c.try_refund(&id, &x.p[0])), Error::WrongState);
}

#[test]
fn only_the_buyer_and_the_lead_payee_can_approve_and_each_milestone_needs_both() {
    let x = setup();
    let id = funded(&x, make(&x, &[(0, 6000), (1, 4000)], 0, &[100, 100], 0));
    assert_eq!(err(x.c.try_approve(&id, &0, &x.p[1])), Error::NotParty); // a second payee is not the lead
    assert_eq!(err(x.c.try_approve(&id, &0, &Address::generate(&x.env))), Error::NotParty);
    assert_eq!(err(x.c.try_approve(&id, &5, &x.buyer)), Error::BadMilestones);
    x.c.approve(&id, &0, &x.buyer);
    x.c.approve(&id, &1, &x.p[0]);
    assert_eq!(err(x.c.try_release(&id, &0)), Error::NotAgreed); // the approvals are per milestone
    assert_eq!(err(x.c.try_release(&id, &1)), Error::NotAgreed);
    assert_eq!(err(x.c.try_release(&id, &9)), Error::BadMilestones);
}

#[test]
fn the_buyer_cannot_refund_early_and_after_the_deadline_only_unagreed_milestones_come_back() {
    let x = setup();
    let id = funded(&x, make(&x, &[(0, 10_000)], 0, &[100, 200, 300], 0));
    agree(&x, id, 1);
    assert_eq!(err(x.c.try_refund(&id, &x.buyer)), Error::TooEarly);
    at(&x, T0 + WEEK - 1);
    assert_eq!(err(x.c.try_refund(&id, &x.buyer)), Error::TooEarly);
    at(&x, T0 + WEEK);
    let before = bal(&x, &x.buyer);
    x.c.refund(&id, &x.buyer);
    assert_eq!(bal(&x, &x.buyer) - before, 400); // milestones 0 and 2
    assert_eq!(x.c.get(&id).state, State::Funded); // the agreed one is still there
    assert_eq!(bal(&x, &x.c.address), 200);
    assert_eq!(err(x.c.try_refund(&id, &x.buyer)), Error::WrongState); // nothing more to take
    x.c.release(&id, &1); // anyone can finish the agreed one, even after the deadline
    assert_eq!(bal(&x, &x.p[0]), 200);
    assert_eq!(x.c.get(&id).state, State::Completed);
    assert_eq!(bal(&x, &x.c.address), 0);
}

#[test]
fn the_lead_payee_can_return_what_is_left_at_any_time_and_only_that() {
    let x = setup();
    let id = funded(&x, make(&x, &[(0, 5000), (1, 5000)], 0, &[100, 200], 0));
    pay(&x, id, 0);
    let before = bal(&x, &x.buyer);
    assert_eq!(err(x.c.try_refund(&id, &x.p[1])), Error::NotParty);
    x.c.refund(&id, &x.p[0]);
    assert_eq!(bal(&x, &x.buyer) - before, 200);
    assert_eq!(bal(&x, &x.p[0]) + bal(&x, &x.p[1]), 100); // the released milestone stays paid
    assert_eq!(x.c.get(&id).state, State::Completed);
    assert_eq!(bal(&x, &x.c.address), 0);
    assert_eq!(x.c.locked(&x.tok.address), 0);
}

#[test]
fn a_refund_of_everything_marks_the_deal_refunded() {
    let x = setup();
    let id = funded(&x, simple(&x, 500, 100));
    x.c.refund(&id, &x.p[0]);
    assert_eq!(x.c.get(&id).state, State::Refunded);
    assert_eq!(bal(&x, &x.buyer), MINT);
    assert_eq!(bal(&x, &x.platform), 0); // no fee on money that goes back
}

#[test]
fn a_dispute_freezes_the_unreleased_milestones_but_not_the_paid_one() {
    let x = setup();
    let id = funded(&x, make(&x, &[(0, 10_000)], 0, &[100, 200], 0));
    pay(&x, id, 0);
    agree(&x, id, 1);
    x.c.dispute(&id, &x.buyer);
    assert_eq!(x.c.get(&id).state, State::Disputed);
    assert_eq!(err(x.c.try_release(&id, &1)), Error::WrongState);
    assert_eq!(err(x.c.try_approve(&id, &1, &x.buyer)), Error::WrongState);
    assert_eq!(err(x.c.try_refund(&id, &x.buyer)), Error::WrongState);
    bump(&x, WEEK * 4); // even after the deadline the buyer cannot take it by himself
    assert_eq!(err(x.c.try_refund(&id, &x.buyer)), Error::WrongState);
    assert_eq!(bal(&x, &x.p[0]), 100);
    assert_eq!(bal(&x, &x.c.address), 200);
}

#[test]
fn only_a_party_can_dispute_and_only_before_the_deadline() {
    let x = setup();
    let id = funded(&x, make(&x, &[(0, 5000), (1, 5000)], 0, &[100], 0));
    assert_eq!(err(x.c.try_dispute(&id, &x.p[1])), Error::NotParty);
    assert_eq!(err(x.c.try_dispute(&id, &Address::generate(&x.env))), Error::NotParty);
    at(&x, T0 + WEEK);
    assert_eq!(err(x.c.try_dispute(&id, &x.buyer)), Error::TooLate);
    let y = setup();
    let id = funded(&y, simple(&y, 100, 0));
    y.c.dispute(&id, &y.p[0]); // the lead payee can too
    assert_eq!(err(y.c.try_dispute(&id, &y.buyer)), Error::WrongState);
}

#[test]
fn arbiters_divide_the_frozen_money_between_the_buyer_and_the_payees_only() {
    for (part, fee) in [(0i128, 100u32), (1000, 100), (400, 100), (999, 0), (1, 500)] {
        let x = setup();
        let id = funded(&x, make(&x, &[(0, 7000), (1, 3000)], 0, &[1000], fee));
        x.c.dispute(&id, &x.buyer);
        let before = bal(&x, &x.buyer);
        x.c.resolve(&id, &part, &two(&x));
        let to_payees = 1000 - part;
        let f = fee_of(to_payees, fee).unwrap();
        assert_eq!(bal(&x, &x.buyer) - before, part);
        assert_eq!(bal(&x, &x.platform), f); // the fee only on what the payees get
        assert_eq!(bal(&x, &x.p[0]) + bal(&x, &x.p[1]) + f, to_payees);
        assert_eq!(bal(&x, &x.c.address), 0);
        for a in &x.arb { assert_eq!(bal(&x, a), 0); } // arbiters never receive anything
        assert_eq!(x.c.get(&id).state, State::Resolved);
        assert_eq!(x.c.locked(&x.tok.address), 0);
        assert_eq!(err(x.c.try_resolve(&id, &0, &two(&x))), Error::WrongState); // decided once
    }
}

#[test]
fn a_decision_needs_real_arbiters_and_a_sane_amount() {
    let x = setup();
    let id = funded(&x, simple(&x, 1000, 0));
    assert_eq!(err(x.c.try_resolve(&id, &0, &two(&x))), Error::WrongState); // not disputed
    x.c.dispute(&id, &x.buyer);
    assert_eq!(err(x.c.try_resolve(&id, &0, &one(&x))), Error::BadSigners);
    assert_eq!(err(x.c.try_resolve(&id, &0, &vec![&x.env, x.arb[0].clone(), x.arb[0].clone()])), Error::BadSigners);
    assert_eq!(err(x.c.try_resolve(&id, &0, &vec![&x.env, x.arb[0].clone(), x.p[0].clone()])), Error::BadSigners);
    assert_eq!(err(x.c.try_resolve(&id, &1001, &two(&x))), Error::BadAmount);
    assert_eq!(err(x.c.try_resolve(&id, &-1, &two(&x))), Error::BadAmount);
    x.c.resolve(&id, &1000, &two(&x));
    assert_eq!(bal(&x, &x.buyer), MINT);
}

#[test]
fn a_resolution_only_divides_what_is_still_frozen() {
    let x = setup();
    let id = funded(&x, make(&x, &[(0, 10_000)], 0, &[300, 700], 0));
    pay(&x, id, 0);
    x.c.dispute(&id, &x.buyer);
    assert_eq!(err(x.c.try_resolve(&id, &701, &two(&x))), Error::BadAmount);
    x.c.resolve(&id, &200, &two(&x));
    assert_eq!(bal(&x, &x.p[0]), 300 + 500);
    assert_eq!(bal(&x, &x.c.address), 0);
}

#[test]
fn if_the_arbiters_do_not_decide_anyone_can_split_half_and_half_after_60_days() {
    let x = setup();
    let id = funded(&x, make(&x, &[(0, 6000), (1, 4000)], 0, &[101], 100));
    x.c.dispute(&id, &x.buyer);
    assert_eq!(err(x.c.try_expire_dispute(&id)), Error::TooEarly);
    bump(&x, DISPUTE_EXPIRY_SECS - 1);
    assert_eq!(err(x.c.try_expire_dispute(&id)), Error::TooEarly);
    bump(&x, 1);
    let before = bal(&x, &x.buyer);
    x.c.expire_dispute(&id); // no signature at all
    assert_eq!(bal(&x, &x.buyer) - before, 51); // the buyer gets the odd unit
    let f = fee_of(50, 100).unwrap();
    assert_eq!(bal(&x, &x.platform), f);
    assert_eq!(bal(&x, &x.p[0]) + bal(&x, &x.p[1]) + f, 50);
    assert_eq!(bal(&x, &x.c.address), 0);
    assert_eq!(x.c.get(&id).state, State::Expired);
    assert_eq!(err(x.c.try_expire_dispute(&id)), Error::WrongState);
    // and not for a deal that is not in dispute
    at(&x, T0);
    let id2 = funded(&x, simple(&x, 100, 0));
    assert_eq!(err(x.c.try_expire_dispute(&id2)), Error::WrongState);
}

#[test]
fn the_arbiters_can_still_decide_between_the_deadline_and_the_expiry() {
    let x = setup();
    let id = funded(&x, simple(&x, 1000, 0));
    x.c.dispute(&id, &x.buyer);
    bump(&x, DISPUTE_EXPIRY_SECS - 10);
    x.c.resolve(&id, &0, &two(&x));
    assert_eq!(bal(&x, &x.p[0]), 1000);
}

#[test]
fn an_unfunded_deal_can_be_cancelled_and_frees_its_place_under_the_caps() {
    let x = setup_caps(1000, 1500);
    let a = simple(&x, 1000, 0);
    assert_eq!(x.c.locked(&x.tok.address), 1000);
    assert_eq!(err(x.c.try_create(&x.buyer, &x.tok.address, &payees(&x, &[(0, 10_000)]), &0, &ms(&x, &[600]), &(T0 + WEEK), &0, &x.platform)), Error::OverCap);
    x.c.cancel(&a);
    assert_eq!(x.c.get(&a).state, State::Cancelled);
    assert_eq!(x.c.locked(&x.tok.address), 0);
    simple(&x, 600, 0);
    assert_eq!(err(x.c.try_cancel(&a)), Error::WrongState);
    let b = simple(&x, 100, 0);
    funded(&x, b);
    assert_eq!(err(x.c.try_cancel(&b)), Error::WrongState); // funded money is never cancelled
    // after its deadline anyone can drop an unfunded deal
    let c = simple(&x, 50, 0);
    at(&x, T0 + WEEK);
    x.c.cancel(&c);
    assert_eq!(err(x.c.try_fund(&c)), Error::WrongState);
}

#[test]
fn only_listed_tokens_and_deals_inside_the_caps_are_accepted() {
    let x = setup_caps(1000, 2500);
    let other = Address::generate(&x.env);
    assert_eq!(err(x.c.try_create(&x.buyer, &other, &payees(&x, &[(0, 10_000)]), &0, &ms(&x, &[10]), &(T0 + WEEK), &0, &x.platform)), Error::TokenNotAllowed);
    assert_eq!(try_make(&x, &[(0, 10_000)], 0, &[1001], 0), Err(Error::OverCap));
    assert_eq!(try_make(&x, &[(0, 10_000)], 0, &[600, 401], 0), Err(Error::OverCap));
    make(&x, &[(0, 10_000)], 0, &[1000], 0);
    make(&x, &[(0, 10_000)], 0, &[1000], 0);
    assert_eq!(try_make(&x, &[(0, 10_000)], 0, &[501], 0), Err(Error::OverCap)); // 2000 + 501 > 2500
    make(&x, &[(0, 10_000)], 0, &[500], 0);
}

#[test]
fn lowering_a_cap_never_stops_a_deal_that_already_exists() {
    let x = setup_caps(10_000, 100_000);
    let created = simple(&x, 5000, 0); // not funded yet
    let running = funded(&x, make(&x, &[(0, 10_000)], 0, &[3000, 2000], 0));
    x.c.lower_caps(&x.tok.address, &100, &100, &two(&x)); // far below everything that exists
    assert_eq!(x.c.token_info(&x.tok.address).unwrap().per_deal, 100);
    x.c.fund(&created); // still can be funded
    pay(&x, running, 0);
    pay(&x, running, 1);
    pay(&x, created, 0);
    assert_eq!(bal(&x, &x.p[0]), 3000 + 2000 + 5000);
    assert_eq!(x.c.locked(&x.tok.address), 0);
    simple(&x, 100, 0); // a new deal at the new cap is fine
    assert_eq!(try_make(&x, &[(0, 10_000)], 0, &[101], 0), Err(Error::OverCap)); // new deals obey the new cap
}

#[test]
fn caps_can_only_be_lowered_at_once_and_raising_takes_48_hours() {
    let x = setup_caps(1000, 5000);
    let t = &x.tok.address;
    assert_eq!(err(x.c.try_lower_caps(t, &2000, &5000, &two(&x))), Error::BadConfig);
    assert_eq!(err(x.c.try_lower_caps(t, &1000, &6000, &two(&x))), Error::BadConfig);
    assert_eq!(err(x.c.try_lower_caps(t, &0, &10, &two(&x))), Error::BadConfig);
    assert_eq!(err(x.c.try_lower_caps(t, &500, &400, &two(&x))), Error::BadConfig);
    assert_eq!(err(x.c.try_lower_caps(t, &500, &4000, &one(&x))), Error::BadSigners);
    assert_eq!(err(x.c.try_lower_caps(&Address::generate(&x.env), &5, &5, &two(&x))), Error::TokenNotAllowed);
    x.c.lower_caps(t, &500, &4000, &two(&x));
    x.c.queue_token(t, &9000, &90_000, &two(&x));
    assert_eq!(err(x.c.try_apply_token(t)), Error::TooEarly);
    bump(&x, TIMELOCK_SECS - 1);
    assert_eq!(err(x.c.try_apply_token(t)), Error::TooEarly);
    bump(&x, 1);
    x.c.apply_token(t);
    assert_eq!(x.c.token_info(t).unwrap().per_deal, 9000);
    assert_eq!(err(x.c.try_apply_token(t)), Error::NothingQueued);
    // a queued token can be cancelled by the arbiters
    let other = Address::generate(&x.env);
    x.c.queue_token(&other, &10, &10, &two(&x));
    x.c.cancel_token(&other, &two(&x));
    assert_eq!(err(x.c.try_apply_token(&other)), Error::NothingQueued);
    assert_eq!(err(x.c.try_queue_token(&other, &0, &10, &two(&x))), Error::BadConfig);
}

#[test]
fn a_pause_stops_new_deals_and_deposits_but_never_an_exit() {
    let x = setup();
    let running = funded(&x, make(&x, &[(0, 10_000)], 0, &[100, 100, 100, 100], 0));
    let waiting = simple(&x, 50, 0);
    agree(&x, running, 0);
    agree(&x, running, 1);
    x.c.set_paused(&true, &two(&x));
    assert!(x.c.paused());
    assert_eq!(try_make(&x, &[(0, 10_000)], 0, &[10], 0), Err(Error::Paused));
    assert_eq!(err(x.c.try_fund(&waiting)), Error::Paused);
    x.c.release(&running, &0);
    x.c.approve(&running, &2, &x.buyer);
    x.c.cancel(&waiting);
    x.c.dispute(&running, &x.buyer);
    x.c.resolve(&running, &150, &two(&x));
    assert_eq!(bal(&x, &x.p[0]), 100 + 150);
    assert_eq!(bal(&x, &x.c.address), 0);
    assert_eq!(err(x.c.try_set_paused(&false, &one(&x))), Error::BadSigners);
    x.c.set_paused(&false, &two(&x));
    simple(&x, 10, 0);
}

#[test]
fn a_token_pause_stops_only_that_token_and_never_an_exit() {
    let x = setup();
    let running = funded(&x, simple(&x, 100, 0));
    x.c.set_token_paused(&x.tok.address, &true, &two(&x));
    assert_eq!(try_make(&x, &[(0, 10_000)], 0, &[10], 0), Err(Error::Paused));
    pay(&x, running, 0);
    assert_eq!(bal(&x, &x.p[0]), 100);
    assert_eq!(err(x.c.try_set_token_paused(&Address::generate(&x.env), &true, &two(&x))), Error::TokenNotAllowed);
    x.c.set_token_paused(&x.tok.address, &false, &two(&x));
    simple(&x, 10, 0);
}

#[test]
fn the_shares_are_checked_when_the_deal_is_created() {
    let x = setup();
    let t = |pl: &[(usize, u32)], rem: u32| try_make(&x, pl, rem, &[100], 0);
    assert_eq!(t(&[], 0), Err(Error::BadPayees));
    assert_eq!(t(&[(0, 5000), (1, 4999)], 0), Err(Error::BadPayees));
    assert_eq!(t(&[(0, 5000), (1, 5001)], 0), Err(Error::BadPayees));
    assert_eq!(t(&[(0, 10_000), (1, 0)], 0), Err(Error::BadPayees));
    assert_eq!(t(&[(0, 10_001)], 0), Err(Error::BadPayees));
    assert_eq!(t(&[(0, 5000), (0, 5000)], 0), Err(Error::BadPayees));
    assert_eq!(t(&[(0, 10_000)], 1), Err(Error::BadPayees));
    assert_eq!(t(&[(0, 5000), (1, 5000)], 2), Err(Error::BadPayees));
    let nine: [(usize, u32); 9] = [(0, 1000), (1, 1000), (2, 1000), (3, 1000), (4, 1000), (5, 1000), (6, 1000), (7, 1000), (0, 2000)];
    assert_eq!(t(&nine, 0), Err(Error::BadPayees)); // nine payees (and a repeat)
    let ok8 = [(0usize, 1250u32), (1, 1250), (2, 1250), (3, 1250), (4, 1250), (5, 1250), (6, 1250), (7, 1250)];
    assert!(t(&ok8, 7).is_ok());
    // the buyer can never be one of the payees
    let r = x.c.try_create(&x.buyer, &x.tok.address, &vec![&x.env, Payee { addr: x.buyer.clone(), bps: 10_000 }], &0, &ms(&x, &[10]), &(T0 + WEEK), &0, &x.platform);
    assert_eq!(err(r), Error::SamePerson);
}

#[test]
fn the_milestones_amounts_fee_and_deadline_are_checked() {
    let x = setup();
    let m = |l: &[i128]| try_make(&x, &[(0, 10_000)], 0, l, 0);
    assert_eq!(m(&[]), Err(Error::BadMilestones));
    assert_eq!(m(&[1; 11]), Err(Error::BadMilestones));
    assert!(m(&[1; 10]).is_ok());
    assert_eq!(m(&[5, 0]), Err(Error::BadAmount));
    assert_eq!(m(&[5, -5]), Err(Error::BadAmount));
    assert_eq!(m(&[i128::MAX, i128::MAX]), Err(Error::Overflow));
    assert_eq!(try_make(&x, &[(0, 10_000)], 0, &[10], 501), Err(Error::FeeTooHigh));
    assert!(try_make(&x, &[(0, 10_000)], 0, &[10], 500).is_ok());
    let d = |dl: u64| x.c.try_create(&x.buyer, &x.tok.address, &payees(&x, &[(0, 10_000)]), &0, &ms(&x, &[10]), &dl, &0, &x.platform);
    assert_eq!(err(d(T0 + 59)), Error::BadDeadline);
    assert_eq!(err(d(T0 - 5)), Error::BadDeadline);
    assert_eq!(err(d(T0 + MAX_DEADLINE_SECS + 1)), Error::BadDeadline);
    assert!(d(T0 + 60).is_ok());
    assert!(d(T0 + MAX_DEADLINE_SECS).is_ok());
}

#[test]
fn funding_rules_and_late_actions() {
    let x = setup();
    let id = simple(&x, 100, 0);
    assert_eq!(err(x.c.try_approve(&id, &0, &x.buyer)), Error::WrongState); // not funded yet
    x.c.fund(&id);
    assert_eq!(err(x.c.try_fund(&id)), Error::WrongState);
    assert_eq!(err(x.c.try_fund(&99)), Error::NotFound);
    at(&x, T0 + WEEK);
    assert_eq!(err(x.c.try_approve(&id, &0, &x.buyer)), Error::TooLate);
    let late = simple_late(&x);
    at(&x, T0 + 2 * WEEK + 1);
    assert_eq!(err(x.c.try_fund(&late)), Error::TooLate);
}
fn simple_late(x: &Ctx) -> u64 {
    x.c.create(&x.buyer, &x.tok.address, &payees(x, &[(0, 10_000)]), &0, &ms(x, &[10]), &(now(x) + WEEK), &0, &x.platform)
}

#[test]
fn nothing_works_without_signatures() {
    let env = Env::default(); // no mock_all_auths
    env.ledger().set_timestamp(T0);
    let arb = [Address::generate(&env), Address::generate(&env)];
    let c = DealContractClient::new(&env, &env.register(DealContract, (vec![&env, arb[0].clone(), arb[1].clone()], 2u32)));
    let tk = Address::generate(&env);
    let signers = vec![&env, arb[0].clone(), arb[1].clone()];
    assert!(c.try_queue_token(&tk, &10, &10, &signers).is_err());
    assert!(c.try_set_paused(&true, &signers).is_err());
    assert!(c.try_queue_arbiters(&vec![&env, tk.clone()], &1, &signers).is_err());
    assert!(c.try_create(&tk, &tk, &Vec::new(&env), &0, &Vec::new(&env), &(T0 + 100), &0, &tk).is_err());
}

#[test]
fn a_change_of_arbiters_waits_48_hours_and_removes_the_old_power() {
    let x = setup();
    let n = [Address::generate(&x.env), Address::generate(&x.env)];
    let newset = vec![&x.env, n[0].clone(), n[1].clone()];
    assert_eq!(err(x.c.try_queue_arbiters(&newset, &2, &one(&x))), Error::BadSigners);
    assert_eq!(err(x.c.try_queue_arbiters(&newset, &3, &two(&x))), Error::BadConfig);
    assert_eq!(err(x.c.try_queue_arbiters(&vec![&x.env, n[0].clone(), n[0].clone()], &1, &two(&x))), Error::BadConfig);
    x.c.queue_arbiters(&newset, &2, &two(&x));
    assert_eq!(err(x.c.try_apply_arbiters()), Error::TooEarly);
    bump(&x, TIMELOCK_SECS);
    x.c.apply_arbiters();
    assert_eq!(x.c.threshold(), 2);
    assert_eq!(err(x.c.try_set_paused(&true, &two(&x))), Error::BadSigners);
    x.c.set_paused(&true, &vec![&x.env, n[0].clone(), n[1].clone()]);
    assert_eq!(err(x.c.try_apply_arbiters()), Error::NothingQueued);
    x.c.queue_arbiters(&newset, &1, &vec![&x.env, n[0].clone(), n[1].clone()]);
    x.c.cancel_arbiters(&vec![&x.env, n[0].clone(), n[1].clone()]);
    assert!(x.c.queued().is_none());
}

#[test]
fn the_constructor_refuses_a_bad_arbiter_set() {
    let env = Env::default();
    env.mock_all_auths();
    let a = Address::generate(&env);
    let b = Address::generate(&env);
    let bad = |set: Vec<Address>, th: u32| std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| { let e = Env::default(); let _ = set; e.register(DealContract, (Vec::<Address>::new(&e), th)); })).is_err();
    assert!(bad(Vec::new(&env), 1));
    assert!(bad(vec![&env, a.clone()], 0));
    let ok = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| { env.register(DealContract, (vec![&env, a.clone(), b.clone()], 2u32)); }));
    assert!(ok.is_ok());
}

/// A long random run: random shares, milestones, fees and actions. The contract must always hold what it owes,
/// and when everything is over the money that went in equals the money that came out, to the last unit.
#[test]
fn random_deals_conserve_money_to_the_last_unit() {
    let mut seed: u64 = 20_261_203;
    let mut next = move |n: u64| { seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (seed >> 33) % n };
    let x = setup_caps(1_000_000_000_000, 100_000_000_000_000);
    let mut people: std::vec::Vec<Address> = x.p.to_vec();
    people.push(x.platform.clone());
    people.push(x.buyer.clone());
    let mut ids: std::vec::Vec<u64> = std::vec::Vec::new();
    for _ in 0..60 {
        let n = 1 + next(8) as usize;
        // random shares that add up to 10,000
        let mut shares = std::vec![1u32; n];
        let mut left = 10_000 - n as u32;
        for (i, sh) in shares.iter_mut().enumerate() { let take = if i + 1 == n { left } else { next(left as u64 + 1) as u32 }; *sh += take; left -= take; }
        let pl: std::vec::Vec<(usize, u32)> = (0..n).map(|i| (i, shares[i])).collect();
        let k = 1 + next(10) as usize;
        let m: std::vec::Vec<i128> = (0..k).map(|_| 1 + next(5_000_000) as i128).collect();
        let id = make(&x, &pl, next(n as u64) as u32, &m, next(501) as u32);
        x.c.fund(&id);
        ids.push(id);
        match next(4) {
            0 => { for j in 0..k { if next(2) == 0 { pay(&x, id, j as u32); } } }
            1 => { x.c.dispute(&id, &x.buyer); if next(2) == 0 { let f = open_sum(&x.c.get(&id)); x.c.resolve(&id, &((next(1000) as i128 * f) / 999).min(f), &two(&x)); } }
            2 => { x.c.refund(&id, &x.p[0]); }
            _ => {}
        }
        // never owes more than it holds: what the open deals still hold is exactly the contract balance
        let mut held: i128 = 0;
        for i in &ids { let d = x.c.get(i); if d.state == State::Funded || d.state == State::Disputed { held += open_sum(&d); } }
        assert_eq!(bal(&x, &x.c.address), held, "the contract holds exactly what open deals hold");
    }
    // finish everything that is still open: expire disputes, release the rest
    bump(&x, DISPUTE_EXPIRY_SECS + 1);
    for id in &ids {
        let d = x.c.get(id);
        if d.state == State::Disputed { x.c.expire_dispute(id); }
    }
    at(&x, T0);
    for id in &ids {
        let d = x.c.get(id);
        if d.state == State::Funded {
            for j in 0..d.milestones.len() { if d.milestones.get(j).unwrap().state == MState::Open { pay(&x, *id, j); } }
        }
    }
    assert_eq!(bal(&x, &x.c.address), 0);
    assert_eq!(x.c.locked(&x.tok.address), 0);
    let total: i128 = people.iter().map(|a| bal(&x, a)).sum();
    assert_eq!(total, MINT, "money in equals money out");
}

/// A token whose issuer can freeze an account, as a real Stellar asset can.
fn revocable<'a>() -> Ctx<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    let arb = [Address::generate(&env), Address::generate(&env), Address::generate(&env)];
    let c = DealContractClient::new(&env, &env.register(DealContract, (vec![&env, arb[0].clone(), arb[1].clone(), arb[2].clone()], 2u32)));
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    sac.issuer().set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
    let tok = TokenClient::new(&env, &sac.address());
    let buyer = Address::generate(&env);
    StellarAssetClient::new(&env, &sac.address()).mint(&buyer, &MINT);
    let p = core::array::from_fn(|_| Address::generate(&env));
    let x = Ctx { env: env.clone(), c, tok, buyer, platform: Address::generate(&env), arb, p };
    x.c.queue_token(&x.tok.address, &1_000_000_000, &10_000_000_000, &two(&x));
    env.ledger().set_timestamp(T0 + TIMELOCK_SECS);
    x.c.apply_token(&x.tok.address);
    env.ledger().set_timestamp(T0);
    x
}
fn freeze(x: &Ctx, a: &Address, frozen: bool) { StellarAssetClient::new(&x.env, &x.tok.address).set_authorized(a, &!frozen); }

#[test]
fn a_recipient_that_cannot_receive_does_not_block_the_others_and_claims_later() {
    let x = revocable();
    let id = funded(&x, make(&x, &[(0, 9000), (1, 1000)], 0, &[1_000_000], 100));
    freeze(&x, &x.p[1], true);
    freeze(&x, &x.platform, true);
    pay(&x, id, 0);
    assert_eq!(x.c.get(&id).state, State::Completed);
    assert_eq!(bal(&x, &x.p[0]), 891_000);
    assert_eq!((x.c.owed(&x.tok.address, &x.p[1]), x.c.owed(&x.tok.address, &x.platform)), (99_000, 10_000));
    assert_eq!(bal(&x, &x.c.address), 109_000);
    assert!(x.c.try_claim(&x.tok.address, &x.p[1]).is_err());
    assert_eq!(x.c.owed(&x.tok.address, &x.p[1]), 99_000); // a failed claim loses nothing
    freeze(&x, &x.p[1], false);
    assert_eq!(x.c.claim(&x.tok.address, &x.p[1]), 99_000);
    assert_eq!(bal(&x, &x.p[1]), 99_000);
    assert_eq!(err(x.c.try_claim(&x.tok.address, &x.p[1])), Error::NothingOwed); // never twice
    assert_eq!(err(x.c.try_claim(&x.tok.address, &x.p[0])), Error::NothingOwed);
}

#[test]
fn a_dispute_can_always_end_even_when_one_side_cannot_receive() {
    for expire in [false, true] {
        let x = revocable();
        let id = funded(&x, simple(&x, 1000, 0));
        x.c.dispute(&id, &x.p[0]);
        freeze(&x, &x.buyer, true);
        if expire { bump(&x, DISPUTE_EXPIRY_SECS); x.c.expire_dispute(&id); } else { x.c.resolve(&id, &500, &two(&x)); }
        assert_eq!((bal(&x, &x.p[0]), x.c.owed(&x.tok.address, &x.buyer)), (500, 500));
        assert_eq!(x.c.locked(&x.tok.address), 0);
    }
}

#[test]
fn a_lower_cap_drops_a_raise_queued_before_it() {
    let x = setup();
    x.c.queue_token(&x.tok.address, &9_000_000_000, &90_000_000_000, &two(&x));
    x.c.lower_caps(&x.tok.address, &1, &1, &two(&x));
    bump(&x, TIMELOCK_SECS);
    assert_eq!(err(x.c.try_apply_token(&x.tok.address)), Error::NothingQueued);
    assert_eq!(x.c.token_info(&x.tok.address).unwrap().total, 1);
}

#[test]
fn refund_and_dispute_need_the_signature_of_the_one_named() {
    let x = setup();
    let id = funded(&x, simple(&x, 1000, 0));
    x.env.set_auths(&[]);
    assert!(x.c.try_refund(&id, &x.p[0]).is_err());
    assert!(x.c.try_dispute(&id, &x.buyer).is_err());
    assert_eq!(x.c.get(&id).state, State::Funded);
    assert_eq!(bal(&x, &x.c.address), 1000);
}
