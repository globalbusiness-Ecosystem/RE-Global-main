extern crate std;

use super::*;
use soroban_sdk::symbol_short;
use soroban_sdk::testutils::{Address as _, Ledger as _};
use soroban_sdk::{vec, Vec};

fn setup() -> (Env, ProjectRegisterClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let id = env.register(ProjectRegister, (admin, String::from_str(&env, "MALL")));
    let c = ProjectRegisterClient::new(&env, &id);
    c.register(&vec![&env, terms(&env, 1, 1), terms(&env, 2, 1), terms(&env, 3, 1)]);
    (env, c)
}

fn code(env: &Env, n: u32) -> String {
    String::from_str(env, ["MALL-F1-U001", "MALL-F1-U002", "MALL-F1-U003", "MALL-F1-U004"][n as usize - 1])
}

fn terms(env: &Env, n: u32, shares: u32) -> UnitTerms {
    UnitTerms { unit_id: code(env, n), number: n, floor: 1, price: 1_000, currency: symbol_short!("USD"), shares }
}

fn pay(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

#[test]
fn a_sale_changes_only_its_own_unit() {
    let (env, c) = setup();
    let buyer = Address::generate(&env);
    let (one, three) = (c.unit(&code(&env, 1)), c.unit(&code(&env, 3)));
    c.record_sale(&code(&env, 2), &buyer, &1, &pay(&env, 2));
    let two = c.unit(&code(&env, 2));
    assert_eq!((two.number, two.sold, two.owner), (2, 1, Some(buyer.clone())));
    assert_eq!(c.status(&code(&env, 2)), Status::Sold);
    assert_eq!(c.sale(&pay(&env, 2)).unwrap().unit_id, code(&env, 2));
    assert_eq!((c.unit(&code(&env, 1)), c.unit(&code(&env, 3))), (one, three));
    assert_eq!(c.holding(&code(&env, 1), &buyer), 0);
}

#[test]
fn a_unit_is_not_sold_twice_and_a_payment_records_once() {
    let (env, c) = setup();
    let (a, b) = (Address::generate(&env), Address::generate(&env));
    c.record_sale(&code(&env, 2), &a, &1, &pay(&env, 1));
    assert_eq!(c.try_record_sale(&code(&env, 2), &b, &1, &pay(&env, 2)), Err(Ok(Error::SoldOut)));
    assert_eq!(c.try_record_sale(&code(&env, 1), &a, &1, &pay(&env, 1)), Err(Ok(Error::PaymentUsed)));
    assert_eq!(c.try_update(&terms(&env, 2, 1)), Err(Ok(Error::InUse)));
    assert_eq!(c.try_register(&vec![&env, terms(&env, 2, 1)]), Err(Ok(Error::Exists)));
}

#[test]
fn a_reservation_locks_the_unit_until_it_ends() {
    let (env, c) = setup();
    let (a, b) = (Address::generate(&env), Address::generate(&env));
    c.reserve(&code(&env, 2), &a, &900);
    assert_eq!(c.status(&code(&env, 2)), Status::Reserved);
    assert_eq!(c.status(&code(&env, 1)), Status::Available);
    assert_eq!(c.try_record_sale(&code(&env, 2), &b, &1, &pay(&env, 1)), Err(Ok(Error::Reserved)));
    assert_eq!(c.try_reserve(&code(&env, 2), &b, &900), Err(Ok(Error::Reserved)));
    assert_eq!(c.try_reserve(&code(&env, 1), &a, &(MAX_HOLD_SECS + 1)), Err(Ok(Error::BadDeadline)));
    env.ledger().set_timestamp(901);
    assert_eq!(c.status(&code(&env, 2)), Status::Available);
    c.record_sale(&code(&env, 2), &b, &1, &pay(&env, 1));
    assert_eq!(c.unit(&code(&env, 2)).owner, Some(b));
}

#[test]
fn each_tokenized_unit_keeps_its_own_tranche() {
    let (env, c) = setup();
    let (a, b) = (Address::generate(&env), Address::generate(&env));
    c.register(&vec![&env, terms(&env, 4, 100)]);
    c.record_sale(&code(&env, 4), &a, &60, &pay(&env, 1));
    assert_eq!(c.try_record_sale(&code(&env, 4), &b, &41, &pay(&env, 2)), Err(Ok(Error::SoldOut)));
    assert_eq!(c.try_reserve(&code(&env, 4), &a, &900), Err(Ok(Error::NotWhole)));
    c.record_sale(&code(&env, 4), &b, &40, &pay(&env, 2));
    assert_eq!((c.status(&code(&env, 4)), c.unit(&code(&env, 4)).owner), (Status::Sold, None));
    assert_eq!((c.holding(&code(&env, 4), &a), c.holding(&code(&env, 4), &b)), (60, 40));
    assert_eq!(c.unit(&code(&env, 1)).sold, 0);
}

#[test]
fn a_voided_sale_frees_the_unit_and_keeps_the_payment_used() {
    let (env, c) = setup();
    let a = Address::generate(&env);
    c.record_sale(&code(&env, 2), &a, &1, &pay(&env, 1));
    c.void_sale(&pay(&env, 1));
    assert_eq!((c.status(&code(&env, 2)), c.unit(&code(&env, 2)).owner, c.holding(&code(&env, 2), &a)), (Status::Available, None, 0));
    assert!(c.sale(&pay(&env, 1)).unwrap().void);
    assert_eq!(c.try_void_sale(&pay(&env, 1)), Err(Ok(Error::PaymentUsed)));
    assert_eq!(c.try_record_sale(&code(&env, 2), &a, &1, &pay(&env, 1)), Err(Ok(Error::PaymentUsed)));
}

#[test]
fn nothing_is_written_without_the_admin_signature() {
    let (env, c) = setup();
    let a = Address::generate(&env);
    env.set_auths(&[]);
    assert!(c.try_record_sale(&code(&env, 1), &a, &1, &pay(&env, 1)).is_err());
    assert!(c.try_register(&vec![&env, terms(&env, 4, 1)]).is_err());
    assert!(c.try_propose_admin(&a).is_err());
    assert!(c.try_set_paused(&true).is_err());
    assert!(c.try_set_unit_paused(&code(&env, 1), &true).is_err());
    assert!(c.try_update(&terms(&env, 1, 1)).is_err());
    assert!(c.try_transfer(&code(&env, 1), &a, &a, &1, &pay(&env, 2)).is_err());
    assert!(c.try_void_transfer(&pay(&env, 2)).is_err());
    assert_eq!(c.unit(&code(&env, 1)).sold, 0);
}

#[test]
fn a_stopped_register_refuses_new_business_but_still_refunds() {
    let (env, c) = setup();
    let a = Address::generate(&env);
    c.record_sale(&code(&env, 1), &a, &1, &pay(&env, 1));
    c.reserve(&code(&env, 3), &a, &900);
    c.set_paused(&true);
    assert!(c.paused());
    assert_eq!(c.status(&code(&env, 2)), Status::Paused);
    assert_eq!(c.status(&code(&env, 1)), Status::Sold);
    assert_eq!(c.try_record_sale(&code(&env, 2), &a, &1, &pay(&env, 2)), Err(Ok(Error::Paused)));
    assert_eq!(c.try_reserve(&code(&env, 2), &a, &900), Err(Ok(Error::Paused)));
    assert_eq!(c.try_register(&vec![&env, terms(&env, 4, 1)]), Err(Ok(Error::Paused)));
    assert_eq!(c.try_update(&terms(&env, 2, 1)), Err(Ok(Error::Paused)));
    c.release(&code(&env, 3));
    c.void_sale(&pay(&env, 1));
    c.set_paused(&false);
    c.record_sale(&code(&env, 2), &a, &1, &pay(&env, 2));
}

#[test]
fn a_stopped_unit_does_not_stop_the_others() {
    let (env, c) = setup();
    let a = Address::generate(&env);
    c.set_unit_paused(&code(&env, 2), &true);
    assert_eq!(c.status(&code(&env, 2)), Status::Paused);
    assert_eq!(c.try_record_sale(&code(&env, 2), &a, &1, &pay(&env, 1)), Err(Ok(Error::Paused)));
    assert_eq!(c.try_reserve(&code(&env, 2), &a, &900), Err(Ok(Error::Paused)));
    c.update(&terms(&env, 2, 5));
    assert!(c.unit(&code(&env, 2)).paused);
    c.record_sale(&code(&env, 1), &a, &1, &pay(&env, 1));
}

#[test]
fn a_batch_is_all_or_nothing_and_bounded() {
    let (env, c) = setup();
    assert_eq!(c.try_register(&vec![&env, terms(&env, 4, 1), terms(&env, 2, 1)]), Err(Ok(Error::Exists)));
    assert_eq!(c.try_unit(&code(&env, 4)), Err(Ok(Error::NotFound)));
    let mut many: Vec<UnitTerms> = Vec::new(&env);
    for _ in 0..=MAX_BATCH {
        many.push_back(terms(&env, 4, 1));
    }
    assert_eq!(c.try_register(&many), Err(Ok(Error::BadConfig)));
    assert_eq!(c.try_register(&Vec::new(&env)), Err(Ok(Error::BadConfig)));
}

#[test]
fn control_moves_only_when_the_new_address_accepts() {
    let (env, c) = setup();
    let (old, next) = (c.admin(), Address::generate(&env));
    assert_eq!(c.try_accept_admin(), Err(Ok(Error::NothingPending)));
    c.propose_admin(&next);
    assert_eq!((c.admin(), c.pending_admin()), (old.clone(), Some(next.clone())));
    c.cancel_admin();
    assert_eq!(c.try_accept_admin(), Err(Ok(Error::NothingPending)));
    c.propose_admin(&next);
    c.accept_admin();
    assert_eq!(env.auths()[0].0, next);
    assert_eq!((c.admin(), c.pending_admin()), (next.clone(), None));
}

#[test]
fn a_resale_moves_shares_and_the_owner_follows() {
    let (env, c) = setup();
    let (a, b) = (Address::generate(&env), Address::generate(&env));
    c.register(&vec![&env, terms(&env, 4, 100)]);
    c.record_sale(&code(&env, 4), &a, &100, &pay(&env, 1));
    c.transfer(&code(&env, 4), &a, &b, &30, &pay(&env, 2));
    let u = c.unit(&code(&env, 4));
    assert_eq!((u.sold, u.owner), (100, None));
    assert_eq!((c.holding(&code(&env, 4), &a), c.holding(&code(&env, 4), &b)), (70, 30));
    assert_eq!(c.transfer_of(&pay(&env, 2)).unwrap().to, b);
    c.transfer(&code(&env, 4), &a, &b, &70, &pay(&env, 3));
    assert_eq!(c.unit(&code(&env, 4)).owner, Some(b.clone()));
    c.transfer(&code(&env, 4), &b, &b, &10, &pay(&env, 4));
    assert_eq!((c.holding(&code(&env, 4), &b), c.unit(&code(&env, 4)).owner), (100, Some(b)));
}

#[test]
fn only_what_is_held_moves_and_one_payment_records_once() {
    let (env, c) = setup();
    let (a, b) = (Address::generate(&env), Address::generate(&env));
    c.record_sale(&code(&env, 2), &a, &1, &pay(&env, 1));
    assert_eq!(c.try_transfer(&code(&env, 2), &b, &a, &1, &pay(&env, 2)), Err(Ok(Error::NotHeld)));
    assert_eq!(c.try_transfer(&code(&env, 2), &a, &b, &2, &pay(&env, 2)), Err(Ok(Error::NotHeld)));
    assert_eq!(c.try_transfer(&code(&env, 2), &a, &b, &0, &pay(&env, 2)), Err(Ok(Error::BadAmount)));
    assert_eq!(c.try_transfer(&code(&env, 2), &a, &b, &1, &pay(&env, 1)), Err(Ok(Error::PaymentUsed)));
    c.transfer(&code(&env, 2), &a, &b, &1, &pay(&env, 2));
    assert_eq!(c.try_record_sale(&code(&env, 1), &a, &1, &pay(&env, 2)), Err(Ok(Error::PaymentUsed)));
    // The first buyer no longer holds the unit: their sale cannot be voided until the resale is.
    assert_eq!(c.try_void_sale(&pay(&env, 1)), Err(Ok(Error::NotHeld)));
    c.set_paused(&true);
    assert_eq!(c.try_transfer(&code(&env, 2), &b, &a, &1, &pay(&env, 3)), Err(Ok(Error::Paused)));
    c.void_transfer(&pay(&env, 2));
    assert_eq!(c.unit(&code(&env, 2)).owner, Some(a));
    assert_eq!(c.try_void_transfer(&pay(&env, 2)), Err(Ok(Error::PaymentUsed)));
    c.void_sale(&pay(&env, 1));
    assert_eq!(c.unit(&code(&env, 2)).sold, 0);
}

/// Many mixed operations in a fixed pseudo-random order: after each one, what a unit says is sold equals what its buyers hold,
/// and never more than its shares. Refused calls change nothing.
#[test]
fn shares_always_add_up() {
    let (env, c) = setup();
    c.register(&vec![&env, terms(&env, 4, 100)]);
    let buyers = [Address::generate(&env), Address::generate(&env), Address::generate(&env)];
    let mut seed = 7u32;
    let mut next = move |n: u32| {
        seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
        (seed >> 16) % n
    };
    for i in 0..120u32 {
        let unit = code(&env, 1 + next(4));
        let who = buyers[next(3) as usize].clone();
        match next(8) {
            0 | 1 => {
                let _ = c.try_record_sale(&unit, &who, &(1 + next(60)), &pay(&env, i as u8));
            }
            2 => {
                let _ = c.try_void_sale(&pay(&env, next(i + 1) as u8));
            }
            4 | 5 => {
                let to = buyers[next(3) as usize].clone();
                let _ = c.try_transfer(&unit, &who, &to, &(1 + next(40)), &pay(&env, i as u8));
            }
            6 => {
                let _ = c.try_void_transfer(&pay(&env, next(i + 1) as u8));
            }
            3 => {
                let _ = c.try_set_unit_paused(&unit, &(next(4) == 0));
            }
            _ => {
                let _ = c.try_reserve(&unit, &who, &900);
            }
        }
        for n in 1..=4 {
            let u = c.unit(&code(&env, n));
            let held: u32 = buyers.iter().map(|b| c.holding(&code(&env, n), b)).sum();
            assert_eq!(held, u.sold);
            assert!(u.sold <= u.shares);
            if let Some(o) = u.owner {
                assert_eq!(c.holding(&code(&env, n), &o), u.shares);
            }
        }
    }
}
