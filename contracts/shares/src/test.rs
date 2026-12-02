#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::{token::{StellarAssetClient, TokenClient}, vec, Env, String};

const T0: u64 = 1_000_000;
const SUPPLY: i128 = 1000;

struct Ctx<'a> {
    env: Env,
    c: SharesClient<'a>,
    ta: TokenClient<'a>,
    tb: TokenClient<'a>,
    issuer: Address,
    platform: Address,
    alice: Address,
    bob: Address,
    payer: Address,
    arb: [Address; 3],
}

fn mk_params(env: &Env, issuer: &Address, tokens: Vec<Address>, fee_to: &Address) -> Params {
    Params {
        name: String::from_str(env, "RE Villa One"),
        symbol: String::from_str(env, "REV1"),
        country: String::from_str(env, "EG"),
        decimals: 0,
        total_supply: SUPPLY,
        issuer: issuer.clone(),
        income_tokens: tokens,
        fee_bps: 100,
        fee_to: fee_to.clone(),
        mode: Mode::Open,
        max_holder_bps: 0,
        trading_opens_at: 0,
    }
}

fn setup_with<'a>(edit: impl Fn(&mut Params)) -> Ctx<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    let arb = [Address::generate(&env), Address::generate(&env), Address::generate(&env)];
    let issuer = Address::generate(&env);
    let platform = Address::generate(&env);
    let sa = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let sb = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let payer = Address::generate(&env);
    StellarAssetClient::new(&env, &sa.address()).mint(&payer, &1_000_000_000_000_000_000_000_000_000);
    StellarAssetClient::new(&env, &sb.address()).mint(&payer, &1_000_000_000);
    let mut p = mk_params(&env, &issuer, vec![&env, sa.address(), sb.address()], &platform);
    edit(&mut p);
    let c = SharesClient::new(&env, &env.register(Shares, (p, vec![&env, arb[0].clone(), arb[1].clone(), arb[2].clone()], 2u32)));
    Ctx {
        env: env.clone(), c, ta: TokenClient::new(&env, &sa.address()), tb: TokenClient::new(&env, &sb.address()),
        issuer, platform, alice: Address::generate(&env), bob: Address::generate(&env), payer, arb,
    }
}
fn setup<'a>() -> Ctx<'a> { setup_with(|_| {}) }
fn two(x: &Ctx) -> Vec<Address> { vec![&x.env, x.arb[0].clone(), x.arb[2].clone()] }
fn one(x: &Ctx) -> Vec<Address> { vec![&x.env, x.arb[0].clone()] }
fn income(x: &Ctx, amount: i128) { x.c.deposit_income(&x.payer, &x.ta.address, &amount); }
fn claim_all(x: &Ctx, who: &Address) -> i128 { x.c.claim(who, &x.ta.address) }

#[test]
fn the_whole_supply_starts_with_the_issuer() {
    let x = setup();
    assert_eq!(x.c.balance(&x.issuer), SUPPLY);
    assert_eq!(x.c.total_supply(), SUPPLY);
    assert_eq!(x.c.decimals(), 0);
    assert_eq!(x.c.name(), String::from_str(&x.env, "RE Villa One"));
    assert_eq!(x.c.params().country, String::from_str(&x.env, "EG"));
    assert_eq!(x.c.arbiters().len(), 3);
    assert_eq!(x.c.threshold(), 2);
}

fn bad(edit: impl Fn(&mut Params, &Env)) {
    let env = Env::default();
    let issuer = Address::generate(&env);
    let tok = Address::generate(&env);
    let mut p = mk_params(&env, &issuer, vec![&env, tok], &issuer);
    edit(&mut p, &env);
    let arb = vec![&env, Address::generate(&env)];
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| env.register(Shares, (p, arb, 1u32))));
    assert!(r.is_err());
}

#[test]
fn bad_settings_cannot_deploy() {
    bad(|p, _| p.total_supply = 0);
    bad(|p, _| p.total_supply = -5);
    bad(|p, _| p.fee_bps = MAX_FEE_BPS + 1);
    bad(|p, _| p.max_holder_bps = 10_001);
    bad(|p, _| p.decimals = MAX_DECIMALS + 1);
    bad(|p, e| p.income_tokens = Vec::<Address>::new(e));
    bad(|p, e| { let t = Address::generate(e); p.income_tokens = vec![e, t.clone(), t]; });
    bad(|p, e| p.income_tokens = Vec::from_array(e, core::array::from_fn::<Address, 6, _>(|_| Address::generate(e))));
    bad(|p, e| p.name = String::from_str(e, ""));
    bad(|p, e| p.symbol = String::from_str(e, ""));
    bad(|p, _| p.total_supply = i128::MAX / SCALE + 1); // the split would overflow
}

#[test]
fn good_extremes_deploy() {
    let x = setup_with(|p| { p.fee_bps = MAX_FEE_BPS; p.max_holder_bps = 10_000; p.decimals = MAX_DECIMALS; p.total_supply = 1; });
    assert_eq!(x.c.total_supply(), 1);
    let y = setup_with(|p| p.total_supply = i128::MAX / SCALE);
    assert_eq!(y.c.total_supply(), i128::MAX / SCALE);
}

#[test]
fn income_is_split_exactly_in_proportion() {
    let x = setup();
    x.c.transfer(&x.issuer, &x.alice, &300);
    x.c.transfer(&x.issuer, &x.bob, &200);
    income(&x, 10_000); // fee 100, shared 9900
    assert_eq!(x.ta.balance(&x.platform), 100);
    assert_eq!(x.c.claimable(&x.issuer, &x.ta.address), 4950);
    assert_eq!(x.c.claimable(&x.alice, &x.ta.address), 2970);
    assert_eq!(x.c.claimable(&x.bob, &x.ta.address), 1980);
    assert_eq!(claim_all(&x, &x.issuer) + claim_all(&x, &x.alice) + claim_all(&x, &x.bob), 9900);
    assert_eq!(x.ta.balance(&x.alice), 2970);
    assert_eq!(x.ta.balance(&x.c.address), 0);
    assert_eq!(claim_all(&x, &x.alice), 0); // nothing twice
}

#[test]
fn a_buyer_gets_nothing_from_income_before_the_purchase() {
    let x = setup_with(|p| p.fee_bps = 0);
    income(&x, 1000);
    x.c.transfer(&x.issuer, &x.alice, &500);
    assert_eq!(x.c.claimable(&x.alice, &x.ta.address), 0);
    income(&x, 1000);
    assert_eq!(x.c.claimable(&x.alice, &x.ta.address), 500);
    assert_eq!(x.c.claimable(&x.issuer, &x.ta.address), 1500);
}

#[test]
fn a_seller_keeps_what_was_earned_while_holding() {
    let x = setup_with(|p| p.fee_bps = 0);
    x.c.transfer(&x.issuer, &x.alice, &500);
    income(&x, 1000);
    x.c.transfer(&x.alice, &x.bob, &500); // sells everything
    assert_eq!(x.c.claimable(&x.alice, &x.ta.address), 500);
    assert_eq!(x.c.claimable(&x.bob, &x.ta.address), 0);
    income(&x, 1000);
    assert_eq!(x.c.claimable(&x.alice, &x.ta.address), 500); // nothing more
    assert_eq!(x.c.claimable(&x.bob, &x.ta.address), 500);
    assert_eq!(claim_all(&x, &x.alice), 500);
}

#[test]
fn rounding_never_creates_money_and_only_dust_is_left() {
    let x = setup_with(|p| { p.total_supply = 3; p.fee_bps = 0; });
    x.c.transfer(&x.issuer, &x.alice, &1);
    x.c.transfer(&x.issuer, &x.bob, &1);
    let mut deposited: i128 = 0;
    for amount in [100i128, 7, 1, 999, 13, 2] {
        income(&x, amount);
        deposited += amount;
        let owed = x.c.claimable(&x.issuer, &x.ta.address) + x.c.claimable(&x.alice, &x.ta.address) + x.c.claimable(&x.bob, &x.ta.address);
        assert!(owed <= x.ta.balance(&x.c.address), "the contract owes more than it holds");
        assert!(owed <= deposited);
    }
    let paid = claim_all(&x, &x.issuer) + claim_all(&x, &x.alice) + claim_all(&x, &x.bob);
    assert_eq!(paid + x.ta.balance(&x.c.address), deposited);
    assert!(x.ta.balance(&x.c.address) < 6, "only a few units of dust may stay");
}

#[test]
fn income_in_several_tokens_is_kept_apart() {
    let x = setup_with(|p| p.fee_bps = 0);
    x.c.transfer(&x.issuer, &x.alice, &250);
    x.c.deposit_income(&x.payer, &x.ta.address, &4000);
    x.c.deposit_income(&x.payer, &x.tb.address, &800);
    assert_eq!(x.c.claimable(&x.alice, &x.ta.address), 1000);
    assert_eq!(x.c.claimable(&x.alice, &x.tb.address), 200);
    x.c.claim(&x.alice, &x.tb.address);
    assert_eq!(x.tb.balance(&x.alice), 200);
    assert_eq!(x.ta.balance(&x.alice), 0);
    assert_eq!(x.c.claimable(&x.alice, &x.ta.address), 1000);
    let other = Address::generate(&x.env);
    assert_eq!(x.c.try_deposit_income(&x.payer, &other, &100).err().unwrap().unwrap(), Error::UnknownToken);
    assert_eq!(x.c.try_claim(&x.alice, &other).err().unwrap().unwrap(), Error::UnknownToken);
    assert_eq!(x.c.try_claimable(&x.alice, &other).err().unwrap().unwrap(), Error::UnknownToken);
}

#[test]
fn owed_income_survives_a_full_transfer_away() {
    let x = setup_with(|p| p.fee_bps = 0);
    x.c.transfer(&x.issuer, &x.alice, &100);
    income(&x, 1000);
    x.c.transfer(&x.alice, &x.bob, &100);
    income(&x, 1000);
    assert_eq!(x.c.balance(&x.alice), 0);
    assert_eq!(x.c.claimable(&x.alice, &x.ta.address), 100);
    assert_eq!(claim_all(&x, &x.alice), 100);
    assert_eq!(x.c.claimable(&x.bob, &x.ta.address), 100);
}

#[test]
fn the_fee_is_fixed_and_goes_to_the_fee_address() {
    let x = setup_with(|p| p.fee_bps = 250);
    income(&x, 10_000);
    assert_eq!(x.ta.balance(&x.platform), 250);
    assert_eq!(x.c.claimable(&x.issuer, &x.ta.address), 9_750);
}

#[test]
fn bad_amounts_and_balances_are_refused() {
    let x = setup();
    assert_eq!(x.c.try_transfer(&x.issuer, &x.alice, &0).err().unwrap().unwrap(), Error::BadAmount);
    assert_eq!(x.c.try_transfer(&x.issuer, &x.alice, &-1).err().unwrap().unwrap(), Error::BadAmount);
    assert_eq!(x.c.try_transfer(&x.issuer, &x.issuer, &1).err().unwrap().unwrap(), Error::SamePerson);
    assert_eq!(x.c.try_transfer(&x.alice, &x.bob, &1).err().unwrap().unwrap(), Error::NoBalance);
    assert_eq!(x.c.try_transfer(&x.issuer, &x.alice, &(SUPPLY + 1)).err().unwrap().unwrap(), Error::NoBalance);
    assert_eq!(x.c.try_deposit_income(&x.payer, &x.ta.address, &0).err().unwrap().unwrap(), Error::BadAmount);
    assert_eq!(x.c.try_deposit_income(&x.payer, &x.ta.address, &-5).err().unwrap().unwrap(), Error::BadAmount);
}

#[test]
fn a_huge_deposit_is_refused_not_wrapped() {
    let x = setup_with(|p| p.total_supply = 1);
    let r = x.c.try_deposit_income(&x.payer, &x.ta.address, &(i128::MAX / 2));
    assert!(r.is_err());
    assert_eq!(x.ta.balance(&x.c.address), 0);
    income(&x, 1_000_000_000_000_000_000); // a big but fine deposit
    assert_eq!(x.c.claimable(&x.issuer, &x.ta.address), 990_000_000_000_000_000);
}

#[test]
fn allowlist_decides_who_may_receive() {
    let x = setup_with(|p| p.mode = Mode::Allowlist);
    assert_eq!(x.c.try_transfer(&x.issuer, &x.alice, &10).err().unwrap().unwrap(), Error::NotAllowed);
    assert_eq!(x.c.try_allow(&vec![&x.env, x.alice.clone()], &one(&x)).err().unwrap().unwrap(), Error::BadSigners);
    x.c.allow(&vec![&x.env, x.alice.clone(), x.bob.clone()], &two(&x));
    assert!(x.c.is_allowed(&x.alice));
    x.c.transfer(&x.issuer, &x.alice, &100);
    x.c.transfer(&x.alice, &x.bob, &40);
    // removing an address stops new shares, but never touches what it holds or what it earned
    income(&x, 1000);
    x.c.disallow(&vec![&x.env, x.bob.clone()], &two(&x));
    assert!(!x.c.is_allowed(&x.bob));
    assert_eq!(x.c.balance(&x.bob), 40);
    assert_eq!(x.c.try_transfer(&x.alice, &x.bob, &1).err().unwrap().unwrap(), Error::NotAllowed);
    assert!(x.c.claimable(&x.bob, &x.ta.address) > 0);
    claim_all(&x, &x.bob);
    assert!(x.ta.balance(&x.bob) > 0);
    x.c.transfer(&x.bob, &x.alice, &40); // a removed holder can still sell
    // the issuer may always take shares back
    x.c.transfer(&x.alice, &x.issuer, &10);
}

#[test]
fn open_mode_needs_no_list() {
    let x = setup();
    x.c.transfer(&x.issuer, &x.alice, &10);
    assert_eq!(x.c.balance(&x.alice), 10);
}

#[test]
fn a_holder_cap_limits_concentration_but_not_the_issuer() {
    let x = setup_with(|p| p.max_holder_bps = 2000); // 20%
    x.c.transfer(&x.issuer, &x.alice, &200);
    assert_eq!(x.c.try_transfer(&x.issuer, &x.alice, &1).err().unwrap().unwrap(), Error::OverCap);
    x.c.transfer(&x.issuer, &x.bob, &150);
    assert_eq!(x.c.try_transfer(&x.bob, &x.alice, &1).err().unwrap().unwrap(), Error::OverCap);
    x.c.transfer(&x.alice, &x.issuer, &200); // back to the issuer: no cap
    assert_eq!(x.c.balance(&x.issuer), SUPPLY - 150);
}

#[test]
fn only_the_issuer_may_sell_before_trading_opens() {
    let x = setup_with(|p| p.trading_opens_at = T0 + 1000);
    x.c.transfer(&x.issuer, &x.alice, &100); // the primary sale
    assert_eq!(x.c.try_transfer(&x.alice, &x.bob, &10).err().unwrap().unwrap(), Error::TooEarly);
    x.env.ledger().set_timestamp(T0 + 999);
    assert!(x.c.try_transfer(&x.alice, &x.bob, &10).is_err());
    x.env.ledger().set_timestamp(T0 + 1000);
    x.c.transfer(&x.alice, &x.bob, &10);
    assert_eq!(x.c.balance(&x.bob), 10);
}

#[test]
fn pause_stops_transfers_and_income_but_never_claims() {
    let x = setup_with(|p| p.fee_bps = 0);
    x.c.transfer(&x.issuer, &x.alice, &500);
    income(&x, 1000);
    assert_eq!(x.c.try_set_paused(&true, &one(&x)).err().unwrap().unwrap(), Error::BadSigners);
    x.c.set_paused(&true, &two(&x));
    assert!(x.c.paused());
    assert_eq!(x.c.try_transfer(&x.alice, &x.bob, &1).err().unwrap().unwrap(), Error::Paused);
    assert_eq!(x.c.try_deposit_income(&x.payer, &x.ta.address, &10).err().unwrap().unwrap(), Error::Paused);
    assert_eq!(claim_all(&x, &x.alice), 500);
    x.c.set_paused(&false, &two(&x));
    x.c.transfer(&x.alice, &x.bob, &1);
}

#[test]
fn signers_must_be_real_distinct_arbiters() {
    let x = setup();
    let dup = vec![&x.env, x.arb[0].clone(), x.arb[0].clone()];
    assert_eq!(x.c.try_set_paused(&true, &dup).err().unwrap().unwrap(), Error::BadSigners);
    let outsider = vec![&x.env, x.arb[0].clone(), x.alice.clone()];
    assert_eq!(x.c.try_set_paused(&true, &outsider).err().unwrap().unwrap(), Error::BadSigners);
    let too_many = Vec::from_array(&x.env, core::array::from_fn::<Address, 51, _>(|_| Address::generate(&x.env)));
    assert_eq!(x.c.try_allow(&too_many, &two(&x)).err().unwrap().unwrap(), Error::BadConfig);
}

#[test]
fn arbiter_change_waits_for_the_timelock() {
    let x = setup();
    let new_set = vec![&x.env, Address::generate(&x.env), Address::generate(&x.env)];
    assert!(x.c.try_queue_arbiters(&new_set, &2, &one(&x)).is_err());
    assert!(x.c.try_queue_arbiters(&new_set, &3, &two(&x)).is_err());
    assert_eq!(x.c.try_apply_arbiters().err().unwrap().unwrap(), Error::NothingQueued);
    x.c.queue_arbiters(&new_set, &2, &two(&x));
    assert_eq!(x.c.try_apply_arbiters().err().unwrap().unwrap(), Error::TooEarly);
    x.env.ledger().set_timestamp(T0 + TIMELOCK_SECS - 1);
    assert!(x.c.try_apply_arbiters().is_err());
    x.env.ledger().set_timestamp(T0 + TIMELOCK_SECS);
    x.c.apply_arbiters();
    assert_eq!(x.c.arbiters(), new_set);
    assert!(x.c.try_set_paused(&true, &two(&x)).is_err()); // the old arbiters no longer count
    let again = vec![&x.env, Address::generate(&x.env)];
    x.c.queue_arbiters(&again, &1, &vec![&x.env, new_set.get(0).unwrap(), new_set.get(1).unwrap()]);
    x.c.cancel_arbiters(&vec![&x.env, new_set.get(0).unwrap(), new_set.get(1).unwrap()]);
    assert!(x.c.queued().is_none());
}

#[test]
fn every_action_needs_the_right_signature() {
    let env = Env::default();
    env.ledger().set_timestamp(T0);
    let issuer = Address::generate(&env);
    let arb = Address::generate(&env);
    let sa = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let p = mk_params(&env, &issuer, vec![&env, sa.address()], &issuer);
    let c = SharesClient::new(&env, &env.register(Shares, (p, vec![&env, arb.clone()], 1u32)));
    let other = Address::generate(&env);
    // nothing is authorized: every call must fail
    assert!(c.try_transfer(&issuer, &other, &1).is_err());
    assert!(c.try_claim(&other, &sa.address()).is_err());
    assert!(c.try_deposit_income(&other, &sa.address(), &1).is_err());
    assert!(c.try_set_paused(&true, &vec![&env, arb.clone()]).is_err());
    assert!(c.try_allow(&vec![&env, other.clone()], &vec![&env, arb.clone()]).is_err());
    assert_eq!(c.balance(&issuer), SUPPLY);
}

#[test]
fn a_long_random_run_never_owes_more_than_it_holds() {
    let x = setup_with(|p| { p.total_supply = 977; p.fee_bps = 130; });
    let people = [x.issuer.clone(), x.alice.clone(), x.bob.clone(), Address::generate(&x.env), Address::generate(&x.env)];
    let mut seed: u64 = 12345;
    let mut next = |n: u64| { seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (seed >> 33) % n };
    let mut deposited: i128 = 0;
    let mut claimed: i128 = 0;
    for _ in 0..300 {
        match next(3) {
            0 => {
                let (a, b) = (next(5) as usize, next(5) as usize);
                let amount = x.c.balance(&people[a]) * (next(100) as i128) / 100;
                if a != b && amount > 0 { x.c.transfer(&people[a], &people[b], &amount); }
            }
            1 => { let d = 1 + next(5_000_000) as i128; income(&x, d); deposited += d; }
            _ => { let w = next(5) as usize; claimed += claim_all(&x, &people[w]); }
        }
        let owed: i128 = people.iter().map(|w| x.c.claimable(w, &x.ta.address)).sum();
        assert!(owed <= x.ta.balance(&x.c.address), "the contract owes more than it holds");
    }
    for w in people.iter() { claimed += claim_all(&x, w); }
    let fees = x.ta.balance(&x.platform);
    assert_eq!(claimed + fees + x.ta.balance(&x.c.address), deposited, "money in must equal money out plus what is left");
    assert!(x.ta.balance(&x.c.address) < 400, "only rounding dust may stay");
}
