extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, Ledger as _};

fn setup() -> (Env, ProjectRegisterClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let id = env.register(ProjectRegister, (admin, String::from_str(&env, "MALL")));
    let c = ProjectRegisterClient::new(&env, &id);
    for n in 1..=3u32 {
        c.register(&code(&env, n), &n, &1, &1_000, &1);
    }
    (env, c)
}

fn code(env: &Env, n: u32) -> String {
    String::from_str(env, ["MALL-F1-U001", "MALL-F1-U002", "MALL-F1-U003", "MALL-F1-U004"][n as usize - 1])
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
    assert_eq!(c.try_update(&code(&env, 2), &2, &1, &5, &1), Err(Ok(Error::InUse)));
    assert_eq!(c.try_register(&code(&env, 2), &2, &1, &5, &1), Err(Ok(Error::Exists)));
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
    c.register(&code(&env, 4), &4, &-1, &1_000, &100);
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
    assert!(c.try_register(&code(&env, 4), &4, &1, &1_000, &1).is_err());
    assert!(c.try_set_admin(&a).is_err());
    assert_eq!(c.unit(&code(&env, 1)).sold, 0);
}
