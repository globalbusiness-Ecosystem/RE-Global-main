#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::{token::{StellarAssetClient, TokenClient}, vec, Env};

const T0: u64 = 1_000_000;
const WEEK: u64 = 7 * 24 * 60 * 60;

struct Ctx<'a> {
    env: Env,
    c: EscrowClient<'a>,
    tok: TokenClient<'a>,
    buyer: Address,
    seller: Address,
    platform: Address,
    arb: [Address; 3],
}

fn setup<'a>() -> Ctx<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    let arb = [Address::generate(&env), Address::generate(&env), Address::generate(&env)];
    let c = EscrowClient::new(&env, &env.register(Escrow, (vec![&env, arb[0].clone(), arb[1].clone(), arb[2].clone()], 2u32)));
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let tok = TokenClient::new(&env, &sac.address());
    let buyer = Address::generate(&env);
    StellarAssetClient::new(&env, &sac.address()).mint(&buyer, &1_000_000_000);
    Ctx { env: env.clone(), c, tok, buyer, seller: Address::generate(&env), platform: Address::generate(&env), arb }
}

fn deal(x: &Ctx, price: i128, bps: u32) -> u64 {
    x.c.create(&x.buyer, &x.seller, &x.tok.address, &price, &(T0 + WEEK), &bps, &x.platform)
}
fn funded(x: &Ctx, price: i128, bps: u32) -> u64 {
    let id = deal(x, price, bps);
    x.c.fund(&id);
    id
}
fn two(x: &Ctx) -> Vec<Address> { vec![&x.env, x.arb[0].clone(), x.arb[2].clone()] }
fn one(x: &Ctx) -> Vec<Address> { vec![&x.env, x.arb[0].clone()] }

#[test]
fn happy_path_pays_seller_and_fee_and_nothing_stays() {
    let x = setup();
    let id = funded(&x, 1_000_000, 150);
    assert_eq!(x.tok.balance(&x.c.address), 1_000_000);
    x.c.approve_release(&id, &x.buyer);
    assert!(x.c.try_release(&id).is_err()); // seller has not agreed yet
    x.c.approve_release(&id, &x.seller);
    x.c.release(&id);
    assert_eq!(x.tok.balance(&x.seller), 985_000);
    assert_eq!(x.tok.balance(&x.platform), 15_000);
    assert_eq!(x.tok.balance(&x.c.address), 0);
    assert_eq!(x.c.get(&id).state, State::Released);
}

#[test]
fn rounding_never_loses_or_creates_money() {
    for (price, bps) in [(1i128, 500u32), (7, 150), (999, 333), (10_000_001, 499), (3, 0)] {
        let x = setup();
        let id = funded(&x, price, bps);
        x.c.approve_release(&id, &x.buyer);
        x.c.approve_release(&id, &x.seller);
        x.c.release(&id);
        assert_eq!(x.tok.balance(&x.seller) + x.tok.balance(&x.platform), price);
        assert_eq!(x.tok.balance(&x.platform), fee_of(price, bps).unwrap());
        assert_eq!(x.tok.balance(&x.c.address), 0);
    }
}

#[test]
fn final_deals_never_change() {
    let x = setup();
    let id = funded(&x, 1000, 100);
    x.c.approve_release(&id, &x.buyer);
    x.c.approve_release(&id, &x.seller);
    x.c.release(&id);
    assert!(x.c.try_release(&id).is_err());
    assert!(x.c.try_refund(&id, &x.seller).is_err());
    assert!(x.c.try_dispute(&id, &x.buyer).is_err());
    assert!(x.c.try_resolve(&id, &false, &two(&x)).is_err());
    let id2 = funded(&x, 1000, 100);
    x.c.refund(&id2, &x.seller);
    assert!(x.c.try_refund(&id2, &x.seller).is_err());
    assert!(x.c.try_approve_release(&id2, &x.buyer).is_err());
}

#[test]
fn seller_can_refund_any_time() {
    let x = setup();
    let before = x.tok.balance(&x.buyer);
    let id = funded(&x, 5000, 100);
    x.c.refund(&id, &x.seller);
    assert_eq!(x.tok.balance(&x.buyer), before);
    assert_eq!(x.c.get(&id).state, State::Refunded);
}

#[test]
fn buyer_refund_only_after_deadline() {
    let x = setup();
    let before = x.tok.balance(&x.buyer);
    let id = funded(&x, 5000, 100);
    assert_eq!(x.c.try_refund(&id, &x.buyer).err().unwrap().unwrap(), Error::TooEarly);
    x.env.ledger().set_timestamp(T0 + WEEK - 1);
    assert!(x.c.try_refund(&id, &x.buyer).is_err());
    x.env.ledger().set_timestamp(T0 + WEEK);
    x.c.refund(&id, &x.buyer);
    assert_eq!(x.tok.balance(&x.buyer), before);
}

#[test]
fn deadline_refund_blocked_when_both_agreed() {
    let x = setup();
    let id = funded(&x, 5000, 100);
    x.c.approve_release(&id, &x.buyer);
    x.c.approve_release(&id, &x.seller);
    x.env.ledger().set_timestamp(T0 + WEEK + 5);
    assert!(x.c.try_refund(&id, &x.buyer).is_err());
    x.c.release(&id);
}

#[test]
fn nobody_else_can_act() {
    let x = setup();
    let id = funded(&x, 5000, 100);
    let stranger = Address::generate(&x.env);
    assert_eq!(x.c.try_approve_release(&id, &stranger).err().unwrap().unwrap(), Error::NotParty);
    assert_eq!(x.c.try_refund(&id, &stranger).err().unwrap().unwrap(), Error::NotParty);
    assert_eq!(x.c.try_dispute(&id, &stranger).err().unwrap().unwrap(), Error::NotParty);
}

#[test]
fn dispute_then_arbiters_decide() {
    let x = setup();
    let id = funded(&x, 10_000, 100);
    x.c.approve_release(&id, &x.buyer);
    x.c.dispute(&id, &x.seller);
    assert_eq!(x.c.get(&id).state, State::Disputed);
    assert!(x.c.try_approve_release(&id, &x.seller).is_err());
    assert!(x.c.try_release(&id).is_err());
    assert!(x.c.try_refund(&id, &x.buyer).is_err());
    x.env.ledger().set_timestamp(T0 + 10 * WEEK);
    assert!(x.c.try_refund(&id, &x.buyer).is_err()); // still frozen after the deadline
    assert_eq!(x.c.try_resolve(&id, &true, &one(&x)).err().unwrap().unwrap(), Error::BadSigners);
    let dup = vec![&x.env, x.arb[0].clone(), x.arb[0].clone()];
    assert_eq!(x.c.try_resolve(&id, &true, &dup).err().unwrap().unwrap(), Error::BadSigners);
    let outsider = vec![&x.env, x.arb[0].clone(), Address::generate(&x.env)];
    assert_eq!(x.c.try_resolve(&id, &true, &outsider).err().unwrap().unwrap(), Error::BadSigners);
    x.c.resolve(&id, &true, &two(&x));
    assert_eq!(x.tok.balance(&x.seller), 9_900);
    assert_eq!(x.tok.balance(&x.platform), 100);
    assert_eq!(x.tok.balance(&x.c.address), 0);
}

#[test]
fn dispute_resolved_to_buyer() {
    let x = setup();
    let before = x.tok.balance(&x.buyer);
    let id = funded(&x, 10_000, 100);
    x.c.dispute(&id, &x.buyer);
    x.c.resolve(&id, &false, &two(&x));
    assert_eq!(x.tok.balance(&x.buyer), before);
}

#[test]
fn dispute_only_before_the_deadline() {
    let x = setup();
    let id = funded(&x, 10_000, 100);
    x.env.ledger().set_timestamp(T0 + WEEK);
    assert_eq!(x.c.try_dispute(&id, &x.buyer).err().unwrap().unwrap(), Error::TooLate);
}

#[test]
fn bad_terms_are_rejected() {
    let x = setup();
    let c = |price: i128, dl: u64, bps: u32, buyer: &Address, seller: &Address| {
        x.c.try_create(buyer, seller, &x.tok.address, &price, &dl, &bps, &x.platform)
    };
    assert_eq!(c(0, T0 + WEEK, 100, &x.buyer, &x.seller).err().unwrap().unwrap(), Error::BadAmount);
    assert_eq!(c(-5, T0 + WEEK, 100, &x.buyer, &x.seller).err().unwrap().unwrap(), Error::BadAmount);
    assert_eq!(c(100, T0 + WEEK, MAX_FEE_BPS + 1, &x.buyer, &x.seller).err().unwrap().unwrap(), Error::FeeTooHigh);
    assert!(c(100, T0 + WEEK, MAX_FEE_BPS, &x.buyer, &x.seller).is_ok());
    assert_eq!(c(100, T0, 100, &x.buyer, &x.seller).err().unwrap().unwrap(), Error::BadDeadline);
    assert_eq!(c(100, T0 + MAX_DEADLINE_SECS + 1, 100, &x.buyer, &x.seller).err().unwrap().unwrap(), Error::BadDeadline);
    assert!(c(100, T0 + MAX_DEADLINE_SECS, 100, &x.buyer, &x.seller).is_ok());
    assert_eq!(c(100, T0 + WEEK, 100, &x.buyer, &x.buyer).err().unwrap().unwrap(), Error::SamePerson);
    assert!(c(i128::MAX, T0 + WEEK, 100, &x.buyer, &x.seller).is_err()); // overflow in the fee
}

#[test]
fn fund_rules() {
    let x = setup();
    let id = deal(&x, 1000, 100);
    x.c.fund(&id);
    assert_eq!(x.c.try_fund(&id).err().unwrap().unwrap(), Error::WrongState);
    let late = deal(&x, 1000, 100);
    x.env.ledger().set_timestamp(T0 + WEEK);
    assert_eq!(x.c.try_fund(&late).err().unwrap().unwrap(), Error::TooLate);
    assert_eq!(x.c.try_approve_release(&late, &x.buyer).err().unwrap().unwrap(), Error::WrongState);
}

#[test]
fn approving_after_the_deadline_is_refused() {
    let x = setup();
    let id = funded(&x, 1000, 100);
    x.env.ledger().set_timestamp(T0 + WEEK);
    assert_eq!(x.c.try_approve_release(&id, &x.buyer).err().unwrap().unwrap(), Error::TooLate);
}

#[test]
fn pause_blocks_new_deals_but_never_traps_money() {
    let x = setup();
    let id = funded(&x, 2000, 100);
    let id2 = deal(&x, 2000, 100);
    assert_eq!(x.c.try_set_paused(&true, &one(&x)).err().unwrap().unwrap(), Error::BadSigners);
    x.c.set_paused(&true, &two(&x));
    assert!(x.c.paused());
    assert_eq!(x.c.try_create(&x.buyer, &x.seller, &x.tok.address, &10, &(T0 + WEEK), &1, &x.platform).err().unwrap().unwrap(), Error::Paused);
    assert_eq!(x.c.try_fund(&id2).err().unwrap().unwrap(), Error::Paused);
    x.c.approve_release(&id, &x.buyer);
    x.c.approve_release(&id, &x.seller);
    x.c.release(&id);
    let id3 = {
        x.c.set_paused(&false, &two(&x));
        funded(&x, 2000, 100)
    };
    x.c.set_paused(&true, &two(&x));
    x.c.dispute(&id3, &x.buyer);
    x.c.resolve(&id3, &false, &two(&x));
    assert_eq!(x.tok.balance(&x.c.address), 0);
}

#[test]
fn arbiter_change_waits_for_the_timelock() {
    let x = setup();
    let n = [Address::generate(&x.env), Address::generate(&x.env)];
    let new_set = vec![&x.env, n[0].clone(), n[1].clone()];
    assert!(x.c.try_queue_arbiters(&new_set, &2, &one(&x)).is_err());
    assert!(x.c.try_queue_arbiters(&new_set, &3, &two(&x)).is_err()); // threshold above the size
    assert!(x.c.try_queue_arbiters(&vec![&x.env, n[0].clone(), n[0].clone()], &1, &two(&x)).is_err());
    assert_eq!(x.c.try_apply_arbiters().err().unwrap().unwrap(), Error::NothingQueued);
    x.c.queue_arbiters(&new_set, &2, &two(&x));
    assert_eq!(x.c.try_apply_arbiters().err().unwrap().unwrap(), Error::TooEarly);
    assert_eq!(x.c.arbiters().len(), 3);
    x.env.ledger().set_timestamp(T0 + TIMELOCK_SECS - 1);
    assert!(x.c.try_apply_arbiters().is_err());
    x.env.ledger().set_timestamp(T0 + TIMELOCK_SECS);
    x.c.apply_arbiters();
    assert_eq!(x.c.arbiters(), new_set);
    assert_eq!(x.c.threshold(), 2);
    assert!(x.c.queued().is_none());
    // the old arbiters no longer count
    assert!(x.c.try_set_paused(&true, &two(&x)).is_err());
}

#[test]
fn queued_change_can_be_cancelled() {
    let x = setup();
    let new_set = vec![&x.env, Address::generate(&x.env)];
    x.c.queue_arbiters(&new_set, &1, &two(&x));
    assert!(x.c.queued().is_some());
    x.c.cancel_arbiters(&two(&x));
    assert!(x.c.queued().is_none());
}

#[test]
fn bad_arbiter_sets_cannot_deploy() {
    let env = Env::default();
    let a = Address::generate(&env);
    let b = Address::generate(&env);
    let none = Vec::<Address>::new(&env);
    assert!(!valid_set(&env, &none, 1));
    assert!(!valid_set(&env, &vec![&env, a.clone(), b.clone()], 0));
    assert!(!valid_set(&env, &vec![&env, a.clone(), b.clone()], 3));
    assert!(!valid_set(&env, &vec![&env, a.clone(), a.clone()], 1));
    assert!(valid_set(&env, &vec![&env, a.clone(), b.clone()], 2));
    // and the constructor refuses them at deploy time
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| env.register(Escrow, (none.clone(), 1u32))));
    assert!(r.is_err());
}

#[test]
fn every_action_needs_the_right_signature() {
    let env = Env::default();
    env.ledger().set_timestamp(T0);
    let a = Address::generate(&env);
    let c = EscrowClient::new(&env, &env.register(Escrow, (vec![&env, a.clone()], 1u32)));
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let (buyer, seller) = (Address::generate(&env), Address::generate(&env));
    // nothing is authorized: every call must fail
    assert!(c.try_create(&buyer, &seller, &sac.address(), &100, &(T0 + WEEK), &100, &a).is_err());
    assert!(c.try_set_paused(&true, &vec![&env, a.clone()]).is_err());
    assert!(c.try_queue_arbiters(&vec![&env, buyer.clone()], &1, &vec![&env, a.clone()]).is_err());
}
