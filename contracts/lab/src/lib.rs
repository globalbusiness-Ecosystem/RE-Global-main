//! Security lab: runs attack and safety scenarios, written as data (JSON), against the contracts in a simulated Soroban network.
//! A scenario is a list of steps. Each step calls one function as one actor and says what must happen: it works, or it fails
//! (with a given error name). Other steps check balances and the one rule that matters most: the contract never owes more than it holds.
//! Adding a scenario needs no Rust: add it to contracts/scenarios/*.json (the admin screen writes the same format).
//! Design: docs/CONTRACT-SECURITY-LAB.md.

use serde::Deserialize;
use serde_json::Value;
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{vec, Address, Env, String as SString, Vec as SVec};
use std::collections::BTreeMap;
use std::fmt::Debug;

pub const T0: u64 = 1_000_000;

#[derive(Deserialize, Clone, Debug)]
pub struct Scenario {
    pub id: String,
    pub contract: String,
    pub title: String,
    pub severity: String,
    #[serde(default)]
    pub setup: Value,
    pub steps: Vec<Step>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Step {
    #[serde(rename = "do")]
    pub act: String,
    #[serde(default)]
    pub args: Value,
    /// "ok" (default), "error" (any failure) or "error:Name" (that contract error).
    #[serde(default)]
    pub expect: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Outcome {
    pub id: String,
    pub contract: String,
    pub severity: String,
    pub title: String,
    pub ok: bool,
    pub message: String,
}

pub const SEVERITIES: [&str; 4] = ["critical", "high", "medium", "low"];

fn text(v: &Value, k: &str, d: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or(d).to_string() }
fn numv(v: &Value) -> Option<i128> {
    match v {
        Value::Number(n) => n.as_i64().map(|x| x as i128).or_else(|| n.as_u64().map(|x| x as i128)),
        Value::String(s) => s.replace('_', "").parse::<i128>().ok(),
        _ => None,
    }
}
fn num(v: &Value, k: &str) -> Option<i128> { numv(v.get(k)?) }
fn names(v: &Value, k: &str) -> Vec<String> {
    v.get(k).and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|y| y.as_str().map(|s| s.to_string())).collect()).unwrap_or_default()
}

/// Turns the result of a `try_` call into Ok, or the name of the failure.
fn res<T: Debug, C: Debug, E: Debug>(r: Result<Result<T, C>, Result<E, soroban_sdk::InvokeError>>) -> Result<(), String> {
    match r {
        Ok(_) => Ok(()),
        Err(Ok(e)) => Err(format!("{:?}", e)),
        Err(Err(_)) => Err("Host".to_string()),
    }
}

/// Compares what happened with what the step expected.
fn judge(expect: &Option<String>, got: Result<(), String>) -> Result<(), String> {
    let want = expect.as_deref().unwrap_or("ok");
    match (want, &got) {
        ("ok", Ok(())) => Ok(()),
        ("ok", Err(e)) => Err(format!("expected success, got error {e}")),
        ("error", Err(_)) => Ok(()),
        ("error", Ok(())) => Err("expected a failure, but it succeeded".to_string()),
        (w, Err(e)) if w.strip_prefix("error:") == Some(e.as_str()) => Ok(()),
        (w, Err(e)) => Err(format!("expected {w}, got error {e}")),
        (w, Ok(())) => Err(format!("expected {w}, but it succeeded")),
    }
}

struct Actors<'a> { env: &'a Env, map: BTreeMap<String, Address> }
impl<'a> Actors<'a> {
    fn new(env: &'a Env) -> Self { Actors { env, map: BTreeMap::new() } }
    fn get(&mut self, n: &str) -> Address {
        let env = self.env;
        self.map.entry(n.to_string()).or_insert_with(|| Address::generate(env)).clone()
    }
    fn list(&mut self, ns: &[String]) -> SVec<Address> {
        let mut v = SVec::new(self.env);
        for n in ns { v.push_back(self.get(n)); }
        v
    }
}

fn set_time(env: &Env, a: &Value) {
    if let Some(s) = num(a, "set") { env.ledger().set_timestamp(s as u64); }
    if let Some(s) = num(a, "add") { env.ledger().set_timestamp(env.ledger().timestamp() + s as u64); }
}

fn fail<T>(m: impl Into<String>) -> Result<T, String> { Err(m.into()) }

fn check_eq(what: &str, got: i128, a: &Value) -> Result<(), String> {
    if let Some(w) = num(a, "equals") { if got != w { return fail(format!("{what}: expected {w}, got {got}")); } }
    if let Some(w) = num(a, "at_least") { if got < w { return fail(format!("{what}: expected at least {w}, got {got}")); } }
    if let Some(w) = num(a, "at_most") { if got > w { return fail(format!("{what}: expected at most {w}, got {got}")); } }
    Ok(())
}

// ---------------------------------------------------------------------------------------------------- escrow

fn run_escrow(s: &Scenario) -> Result<(), String> {
    use re_escrow::{Escrow, EscrowClient};
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    let mut ac = Actors::new(&env);
    let arbs = ["arb1", "arb2", "arb3"].map(|n| ac.get(n));
    let c = EscrowClient::new(&env, &env.register(Escrow, (vec![&env, arbs[0].clone(), arbs[1].clone(), arbs[2].clone()], 2u32)));
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let tok = TokenClient::new(&env, &sac.address());
    StellarAssetClient::new(&env, &sac.address()).mint(&ac.get("buyer"), &1_000_000_000_000_000);
    let platform = ac.get("platform");
    if text(&s.setup, "auths", "all") == "none" { env.set_auths(&[]); }
    let mut last: u64 = 0;
    for (i, st) in s.steps.iter().enumerate() {
        let a = &st.args;
        // a step may say "auths": "none" to run with no signature at all; the next step is signed again
        if text(a, "auths", "all") == "none" || text(&s.setup, "auths", "all") == "none" { env.set_auths(&[]); } else { env.mock_all_auths(); }
        let who = |ac: &mut Actors, d: &str| ac.get(&text(a, "who", d));
        let id = num(a, "id").map(|x| x as u64).unwrap_or(last);
        let step = |r: Result<(), String>| judge(&st.expect, r).map_err(|e| format!("step {} ({}): {}", i + 1, st.act, e));
        match st.act.as_str() {
            "create" => {
                let (b, se) = (ac.get(&text(a, "buyer", "buyer")), ac.get(&text(a, "seller", "seller")));
                let price = num(a, "price").unwrap_or(1_000_000);
                let dl = env.ledger().timestamp() + num(a, "deadline_in").unwrap_or(604_800) as u64;
                let bps = num(a, "fee_bps").unwrap_or(150) as u32;
                let r = c.try_create(&b, &se, &tok.address, &price, &dl, &bps, &platform);
                if let Ok(Ok(n)) = &r { last = *n; }
                step(res(r))?;
            }
            "fund" => step(res(c.try_fund(&id)))?,
            "approve" => { let w = who(&mut ac, "buyer"); step(res(c.try_approve_release(&id, &w)))?; }
            "release" => step(res(c.try_release(&id)))?,
            "refund" => { let w = who(&mut ac, "seller"); step(res(c.try_refund(&id, &w)))?; }
            "dispute" => { let w = who(&mut ac, "buyer"); step(res(c.try_dispute(&id, &w)))?; }
            "resolve" => { let sg = ac.list(&names(a, "signers")); let to_seller = a.get("to_seller").and_then(|x| x.as_bool()).unwrap_or(true); step(res(c.try_resolve(&id, &to_seller, &sg)))?; }
            "pause" => { let sg = ac.list(&names(a, "signers")); let p = a.get("paused").and_then(|x| x.as_bool()).unwrap_or(true); step(res(c.try_set_paused(&p, &sg)))?; }
            "queue_arbiters" => { let n = ac.list(&names(a, "arbiters")); let sg = ac.list(&names(a, "signers")); step(res(c.try_queue_arbiters(&n, &(num(a, "threshold").unwrap_or(1) as u32), &sg)))?; }
            "apply_arbiters" => step(res(c.try_apply_arbiters()))?,
            "cancel_arbiters" => { let sg = ac.list(&names(a, "signers")); step(res(c.try_cancel_arbiters(&sg)))?; }
            "time" => set_time(&env, a),
            "assert_balance" => {
                let holder = text(a, "holder", "contract");
                let addr = if holder == "contract" { c.address.clone() } else { ac.get(&holder) };
                check_eq(&format!("balance of {holder}"), tok.balance(&addr), a).map_err(|e| format!("step {} ({}): {}", i + 1, st.act, e))?;
            }
            "assert_state" => {
                let got = format!("{:?}", c.get(&id).state);
                let want = text(a, "equals", "");
                if got != want { return fail(format!("step {} ({}): state is {got}, expected {want}", i + 1, st.act)); }
            }
            "assert_solvent" => {
                // the contract must hold at least what every open deal is owed
                let mut owed: i128 = 0;
                for n in 1..=c.count() {
                    let d = c.get(&n);
                    if format!("{:?}", d.state) == "Funded" || format!("{:?}", d.state) == "Disputed" { owed += d.price; }
                }
                let held = tok.balance(&c.address);
                if held < owed { return fail(format!("step {} ({}): the contract holds {held} but owes {owed}", i + 1, st.act)); }
            }
            other => return fail(format!("step {}: unknown step '{other}' for the escrow", i + 1)),
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------------- shares

fn run_shares(s: &Scenario) -> Result<(), String> {
    use re_shares::{Mode, Params, Shares, SharesClient};
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    let mut ac = Actors::new(&env);
    let arbs = ["arb1", "arb2", "arb3"].map(|n| ac.get(n));
    let sa = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let sb = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let (ta, tb) = (TokenClient::new(&env, &sa.address()), TokenClient::new(&env, &sb.address()));
    let payer = ac.get("payer");
    StellarAssetClient::new(&env, &sa.address()).mint(&payer, &1_000_000_000_000_000_000_000);
    StellarAssetClient::new(&env, &sb.address()).mint(&payer, &1_000_000_000_000_000_000_000);
    let su = &s.setup;
    let issuer = ac.get("issuer");
    let p = Params {
        name: SString::from_str(&env, "Lab"),
        symbol: SString::from_str(&env, "LAB"),
        country: SString::from_str(&env, "GLOBAL"),
        decimals: 0,
        total_supply: num(su, "supply").unwrap_or(1000),
        issuer: issuer.clone(),
        income_tokens: vec![&env, sa.address(), sb.address()],
        fee_bps: num(su, "fee_bps").unwrap_or(100) as u32,
        fee_to: ac.get("platform"),
        mode: if text(su, "mode", "open") == "allowlist" { Mode::Allowlist } else { Mode::Open },
        max_holder_bps: num(su, "max_holder_bps").unwrap_or(0) as u32,
        trading_opens_at: num(su, "opens_in").map(|x| T0 + x as u64).unwrap_or(0),
    };
    // setup "expect_deploy": "error" proves that the contract refuses to be created with settings that are not allowed
    if text(su, "expect_deploy", "ok") == "error" {
        let refused = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| env.register(Shares, (p.clone(), vec![&env, arbs[0].clone(), arbs[1].clone(), arbs[2].clone()], 2u32)))).is_err();
        return if refused { Ok(()) } else { fail("the contract was created although its settings are not allowed") };
    }
    let c = SharesClient::new(&env, &env.register(Shares, (p, vec![&env, arbs[0].clone(), arbs[1].clone(), arbs[2].clone()], 2u32)));
    if text(su, "auths", "all") == "none" { env.set_auths(&[]); }
    let tk = |n: &str| match n { "b" => (&tb, sb.address()), "x" => (&ta, Address::generate(&env)), _ => (&ta, sa.address()) };
    for (i, st) in s.steps.iter().enumerate() {
        let a = &st.args;
        let step = |r: Result<(), String>| judge(&st.expect, r).map_err(|e| format!("step {} ({}): {}", i + 1, st.act, e));
        match st.act.as_str() {
            "transfer" => { let (f, t) = (ac.get(&text(a, "from", "issuer")), ac.get(&text(a, "to", "alice"))); step(res(c.try_transfer(&f, &t, &num(a, "amount").unwrap_or(1))))?; }
            "deposit" => { let (_, t) = tk(&text(a, "token", "a")); let f = ac.get(&text(a, "from", "payer")); step(res(c.try_deposit_income(&f, &t, &num(a, "amount").unwrap_or(1000))))?; }
            "claim" => { let (_, t) = tk(&text(a, "token", "a")); let w = ac.get(&text(a, "who", "alice")); step(res(c.try_claim(&w, &t)))?; }
            "allow" | "disallow" => {
                let ad = ac.list(&names(a, "addresses")); let sg = ac.list(&names(a, "signers"));
                if st.act == "allow" { step(res(c.try_allow(&ad, &sg)))?; } else { step(res(c.try_disallow(&ad, &sg)))?; }
            }
            "pause" => { let sg = ac.list(&names(a, "signers")); let p = a.get("paused").and_then(|x| x.as_bool()).unwrap_or(true); step(res(c.try_set_paused(&p, &sg)))?; }
            "queue_arbiters" => { let n = ac.list(&names(a, "arbiters")); let sg = ac.list(&names(a, "signers")); step(res(c.try_queue_arbiters(&n, &(num(a, "threshold").unwrap_or(1) as u32), &sg)))?; }
            "apply_arbiters" => step(res(c.try_apply_arbiters()))?,
            "cancel_arbiters" => { let sg = ac.list(&names(a, "signers")); step(res(c.try_cancel_arbiters(&sg)))?; }
            "time" => set_time(&env, a),
            "assert_balance" => { let w = ac.get(&text(a, "who", "alice")); check_eq(&format!("shares of {}", text(a, "who", "alice")), c.balance(&w), a).map_err(|e| format!("step {} ({}): {}", i + 1, st.act, e))?; }
            "assert_claimable" => {
                let (_, t) = tk(&text(a, "token", "a")); let w = ac.get(&text(a, "who", "alice"));
                check_eq(&format!("claimable by {}", text(a, "who", "alice")), c.claimable(&w, &t), a).map_err(|e| format!("step {} ({}): {}", i + 1, st.act, e))?;
            }
            "assert_token_balance" => {
                let (t, _) = tk(&text(a, "token", "a")); let holder = text(a, "holder", "contract");
                let addr = if holder == "contract" { c.address.clone() } else { ac.get(&holder) };
                check_eq(&format!("{} of {holder}", text(a, "token", "a")), t.balance(&addr), a).map_err(|e| format!("step {} ({}): {}", i + 1, st.act, e))?;
            }
            "assert_solvent" => {
                // for each income token the contract must hold at least everything the holders could claim
                let everyone: Vec<Address> = ac.map.values().cloned().collect();
                for (t, addr) in [(&ta, sa.address()), (&tb, sb.address())] {
                    let owed: i128 = everyone.iter().map(|w| c.claimable(w, &addr)).sum();
                    let held = t.balance(&c.address);
                    if held < owed { return fail(format!("step {} ({}): the contract holds {held} but owes {owed}", i + 1, st.act)); }
                }
            }
            "fuzz" => {
                // a long random run of transfers, deposits and claims; after every action the contract must still hold at least what is owed,
                // and at the end money in must equal money out plus a few units of rounding dust
                let rounds = num(a, "rounds").unwrap_or(300) as u64;
                let mut seed = num(a, "seed").unwrap_or(1) as u64;
                let mut next = move |n: u64| { seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (seed >> 33) % n };
                let people: Vec<Address> = ["issuer", "alice", "bob", "carol", "dave"].iter().map(|n| ac.get(n)).collect();
                let tokens = [(&ta, sa.address()), (&tb, sb.address())];
                let (mut dep, mut got) = ([0i128; 2], [0i128; 2]);
                let solvent = |at: &str| -> Result<(), String> {
                    for (k, (t, addr)) in tokens.iter().enumerate() {
                        let owed: i128 = people.iter().map(|w| c.claimable(w, addr)).sum();
                        let held = t.balance(&c.address);
                        if held < owed { return fail(format!("step {} (fuzz) {at}: token {k}: the contract holds {held} but owes {owed}", i + 1)); }
                    }
                    Ok(())
                };
                for r in 0..rounds {
                    match next(3) {
                        0 => {
                            let (x, y) = (next(5) as usize, next(5) as usize);
                            let amt = c.balance(&people[x]) * (next(100) as i128) / 100;
                            if x != y && amt > 0 { let _ = c.try_transfer(&people[x], &people[y], &amt); }
                        }
                        1 => { let k = next(2) as usize; let d = 1 + next(5_000_000) as i128; c.deposit_income(&payer, &tokens[k].1, &d); dep[k] += d; }
                        _ => { let k = next(2) as usize; let w = next(5) as usize; got[k] += c.claim(&people[w], &tokens[k].1); }
                    }
                    solvent(&format!("round {}", r + 1))?;
                }
                for k in 0..2 {
                    for w in people.iter() { got[k] += c.claim(w, &tokens[k].1); }
                    let fees = tokens[k].0.balance(&ac.get("platform"));
                    let held = tokens[k].0.balance(&c.address);
                    if got[k] + fees + held != dep[k] { return fail(format!("step {} (fuzz): token {k}: paid {} + fee {fees} + left {held} is not the {} that came in", i + 1, got[k], dep[k])); }
                    let dust_bound = 400 + num(su, "supply").unwrap_or(1000) / re_shares::SCALE;
                    if held > dust_bound { return fail(format!("step {} (fuzz): token {k}: {held} units are left in the contract, more than rounding dust ({dust_bound})", i + 1)); }
                }
            }
            other => return fail(format!("step {}: unknown step '{other}' for the shares contract", i + 1)),
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------------- deal

const DEAL_MINT: i128 = 1_000_000_000_000_000;

fn run_deal(s: &Scenario) -> Result<(), String> {
    use re_deal::{open_sum, DealContract, DealContractClient, Payee, TIMELOCK_SECS};
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    let mut ac = Actors::new(&env);
    let arbs = ["arb1", "arb2", "arb3"].map(|n| ac.get(n));
    let c = DealContractClient::new(&env, &env.register(DealContract, (vec![&env, arbs[0].clone(), arbs[1].clone(), arbs[2].clone()], 2u32)));
    let sa = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let sb = env.register_stellar_asset_contract_v2(Address::generate(&env));
    sa.issuer().set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
    let (ta, tb) = (TokenClient::new(&env, &sa.address()), TokenClient::new(&env, &sb.address()));
    let buyer0 = ac.get("buyer");
    StellarAssetClient::new(&env, &sa.address()).mint(&buyer0, &DEAL_MINT);
    StellarAssetClient::new(&env, &sb.address()).mint(&buyer0, &DEAL_MINT);
    let platform = ac.get("platform");
    let su = &s.setup;
    // the main token is on the allow list from the start (queued and applied through the real timelock); "b" is a real token that is not listed
    c.queue_token(&sa.address(), &num(su, "per_deal").unwrap_or(1_000_000_000), &num(su, "total").unwrap_or(10_000_000_000), &vec![&env, arbs[0].clone(), arbs[1].clone()]);
    env.ledger().set_timestamp(T0 + TIMELOCK_SECS);
    c.apply_token(&sa.address());
    env.ledger().set_timestamp(T0);
    if text(su, "auths", "all") == "none" { env.set_auths(&[]); }
    let mut last: u64 = 0;
    let taddr = |ac: &mut Actors, n: &str| match n { "b" => sb.address(), "x" => ac.get("token-x"), _ => sa.address() };
    let tclient = |n: &str| if n == "b" { &tb } else { &ta };
    let payees_of = |ac: &mut Actors, a: &Value| -> SVec<Payee> {
        let mut v = SVec::new(&env);
        match a.get("payees").and_then(|x| x.as_array()) {
            Some(l) => for p in l { v.push_back(Payee { addr: ac.get(&text(p, "who", "seller")), bps: num(p, "bps").unwrap_or(0) as u32 }); },
            None => v.push_back(Payee { addr: ac.get("seller"), bps: 10_000 }),
        }
        v
    };
    let milestones_of = |a: &Value| -> SVec<i128> {
        let mut v = SVec::new(&env);
        match a.get("milestones").and_then(|x| x.as_array()) {
            Some(l) => for m in l { v.push_back(numv(m).unwrap_or(0)); },
            None => v.push_back(1_000_000),
        }
        v
    };
    for (i, st) in s.steps.iter().enumerate() {
        let a = &st.args;
        // a step may say "auths": "none" to run with no signature at all (the setup may say it for the whole scenario); the next step is signed again
        if text(a, "auths", "all") == "none" || text(su, "auths", "all") == "none" { env.set_auths(&[]); } else { env.mock_all_auths(); }
        let who = |ac: &mut Actors, d: &str| ac.get(&text(a, "who", d));
        let id = num(a, "id").map(|x| x as u64).unwrap_or(last);
        let ms = num(a, "milestone").unwrap_or(0) as u32;
        let ctx = |e: String| format!("step {} ({}): {}", i + 1, st.act, e);
        let step = |r: Result<(), String>| judge(&st.expect, r).map_err(&ctx);
        match st.act.as_str() {
            "create" => {
                let b = ac.get(&text(a, "buyer", "buyer"));
                let tk = taddr(&mut ac, &text(a, "token", "main"));
                let (pl, mil) = (payees_of(&mut ac, a), milestones_of(a));
                let dl = env.ledger().timestamp() + num(a, "deadline_in").unwrap_or(604_800) as u64;
                let r = c.try_create(&b, &tk, &pl, &(num(a, "remainder").unwrap_or(0) as u32), &mil, &dl, &(num(a, "fee_bps").unwrap_or(0) as u32), &platform);
                if let Ok(Ok(n)) = &r { last = *n; }
                step(res(r))?;
            }
            "fund" => step(res(c.try_fund(&id)))?,
            "approve" => { let w = who(&mut ac, "buyer"); step(res(c.try_approve(&id, &ms, &w)))?; }
            "release" => step(res(c.try_release(&id, &ms)))?,
            "refund" => { let w = who(&mut ac, "seller"); step(res(c.try_refund(&id, &w)))?; }
            "dispute" => { let w = who(&mut ac, "buyer"); step(res(c.try_dispute(&id, &w)))?; }
            "resolve" => { let sg = ac.list(&names(a, "signers")); step(res(c.try_resolve(&id, &num(a, "buyer_part").unwrap_or(0), &sg)))?; }
            "expire_dispute" => step(res(c.try_expire_dispute(&id)))?,
            "cancel" => step(res(c.try_cancel(&id)))?,
            "pause" => { let sg = ac.list(&names(a, "signers")); let p = a.get("paused").and_then(|x| x.as_bool()).unwrap_or(true); step(res(c.try_set_paused(&p, &sg)))?; }
            "token_pause" => { let tk = taddr(&mut ac, &text(a, "token", "main")); let sg = ac.list(&names(a, "signers")); let p = a.get("paused").and_then(|x| x.as_bool()).unwrap_or(true); step(res(c.try_set_token_paused(&tk, &p, &sg)))?; }
            "lower_caps" => { let tk = taddr(&mut ac, &text(a, "token", "main")); let sg = ac.list(&names(a, "signers")); step(res(c.try_lower_caps(&tk, &num(a, "per_deal").unwrap_or(1), &num(a, "total").unwrap_or(1), &sg)))?; }
            "queue_token" => { let tk = taddr(&mut ac, &text(a, "token", "main")); let sg = ac.list(&names(a, "signers")); step(res(c.try_queue_token(&tk, &num(a, "per_deal").unwrap_or(1), &num(a, "total").unwrap_or(1), &sg)))?; }
            "apply_token" => { let tk = taddr(&mut ac, &text(a, "token", "main")); step(res(c.try_apply_token(&tk)))?; }
            "cancel_token" => { let tk = taddr(&mut ac, &text(a, "token", "main")); let sg = ac.list(&names(a, "signers")); step(res(c.try_cancel_token(&tk, &sg)))?; }
            "queue_arbiters" => { let n = ac.list(&names(a, "arbiters")); let sg = ac.list(&names(a, "signers")); step(res(c.try_queue_arbiters(&n, &(num(a, "threshold").unwrap_or(1) as u32), &sg)))?; }
            "apply_arbiters" => step(res(c.try_apply_arbiters()))?,
            "cancel_arbiters" => { let sg = ac.list(&names(a, "signers")); step(res(c.try_cancel_arbiters(&sg)))?; }
            // the issuer freezes (or frees) an account, so a payment to it fails
            "block" | "unblock" => { let h = ac.get(&text(a, "holder", "seller")); StellarAssetClient::new(&env, &sa.address()).set_authorized(&h, &(st.act == "unblock")); }
            "claim" => { let h = ac.get(&text(a, "holder", "seller")); step(res(c.try_claim(&sa.address(), &h)))?; }
            "assert_owed" => { let h = ac.get(&text(a, "holder", "seller")); check_eq("owed", c.owed(&sa.address(), &h), a).map_err(&ctx)?; }
            "time" => set_time(&env, a),
            "assert_balance" => {
                let holder = text(a, "holder", "contract");
                let tn = text(a, "token", "main");
                let addr = if holder == "contract" { c.address.clone() } else { ac.get(&holder) };
                let bal = tclient(&tn).balance(&addr);
                // "spent": what the holder has paid out so far (counted from the starting balance of the buyer)
                if let Some(sp) = num(a, "spent") {
                    if DEAL_MINT - bal != sp { return fail(ctx(format!("{holder} has spent {} of {tn}, expected {sp}", DEAL_MINT - bal))); }
                }
                check_eq(&format!("balance of {holder} in {tn}"), bal, a).map_err(&ctx)?;
            }
            "assert_state" => {
                let got = format!("{:?}", c.get(&id).state);
                let want = text(a, "equals", "");
                if got != want { return fail(ctx(format!("state is {got}, expected {want}"))); }
            }
            "assert_milestone" => {
                let got = format!("{:?}", c.get(&id).milestones.get(ms).map(|m| m.state));
                let want = format!("Some({})", text(a, "equals", ""));
                if got != want { return fail(ctx(format!("milestone {ms} is {got}, expected {want}"))); }
            }
            "assert_locked" => { let tk = taddr(&mut ac, &text(a, "token", "main")); check_eq("locked", c.locked(&tk), a).map_err(&ctx)?; }
            "assert_solvent" => {
                // for each token the contract holds at least what every open deal still holds, and the books (locked) cover it too
                for (t, addr) in [(&ta, sa.address()), (&tb, sb.address())] {
                    let mut owed: i128 = 0;
                    for n in 1..=c.count() {
                        let d = c.get(&n);
                        let open = format!("{:?}", d.state) == "Funded" || format!("{:?}", d.state) == "Disputed";
                        if open && d.token == addr { owed += open_sum(&d); }
                    }
                    let held = t.balance(&c.address);
                    if held < owed { return fail(ctx(format!("the contract holds {held} but owes {owed}"))); }
                    if c.locked(&addr) < owed { return fail(ctx(format!("the books say {} is locked but {owed} is owed", c.locked(&addr)))); }
                }
            }
            "fuzz" => {
                // a long random run: random payees, shares, milestones, fees, releases, disputes, resolutions and refunds. After every action the
                // contract holds exactly what the open deals hold; at the end every deal is finished and money in equals money out, to the last unit.
                let rounds = num(a, "rounds").unwrap_or(60) as u64;
                let mut seed = num(a, "seed").unwrap_or(1) as u64;
                let mut next = move |n: u64| { seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (seed >> 33) % n };
                let people: Vec<String> = (0..8).map(|k| format!("p{k}")).collect();
                let start = env.ledger().timestamp();
                let sg = vec![&env, arbs[0].clone(), arbs[1].clone()];
                let mut ids: Vec<u64> = Vec::new();
                let held_now = |ids: &Vec<u64>| -> i128 { ids.iter().map(|k| c.get(k)).filter(|d| matches!(format!("{:?}", d.state).as_str(), "Funded" | "Disputed")).map(|d| open_sum(&d)).sum() };
                for r in 0..rounds {
                    let n = 1 + next(8) as usize;
                    let mut shares = std::vec![1u32; n];
                    let mut left = 10_000 - n as u32;
                    for (k, sh) in shares.iter_mut().enumerate() { let take = if k + 1 == n { left } else { next(left as u64 + 1) as u32 }; *sh += take; left -= take; }
                    let mut pl = SVec::new(&env);
                    for k in 0..n { pl.push_back(Payee { addr: ac.get(&people[k]), bps: shares[k] }); }
                    let k = 1 + next(10) as usize;
                    let amounts: Vec<i128> = (0..k).map(|_| 1 + next(5_000_000) as i128).collect();
                    let mut mil = SVec::new(&env);
                    for x in &amounts { mil.push_back(*x); }
                    let b = ac.get("buyer");
                    let dl = env.ledger().timestamp() + 604_800;
                    let id = c.try_create(&b, &sa.address(), &pl, &(next(n as u64) as u32), &mil, &dl, &(next(501) as u32), &platform)
                        .map_err(|e| format!("step {} (fuzz) round {}: create failed: {:?}", i + 1, r + 1, e))?.map_err(|e| format!("step {} (fuzz) round {}: create failed: {:?}", i + 1, r + 1, e))?;
                    c.fund(&id);
                    ids.push(id);
                    let lead = ac.get(&people[0]);
                    match next(4) {
                        0 => for j in 0..k { if next(2) == 0 { c.approve(&id, &(j as u32), &b); c.approve(&id, &(j as u32), &lead); c.release(&id, &(j as u32)); } },
                        1 => {
                            c.dispute(&id, &b);
                            if next(2) == 0 { let f = open_sum(&c.get(&id)); c.resolve(&id, &((next(1000) as i128 * f) / 999).min(f), &sg); }
                        }
                        2 => c.refund(&id, &lead),
                        _ => {}
                    }
                    let (held, owed) = (ta.balance(&c.address), held_now(&ids));
                    if held != owed { return fail(format!("step {} (fuzz) round {}: the contract holds {held} but open deals hold {owed}", i + 1, r + 1)); }
                }
                env.ledger().set_timestamp(start + 61 * 24 * 60 * 60);
                for id in &ids { if format!("{:?}", c.get(id).state) == "Disputed" { c.expire_dispute(id); } }
                env.ledger().set_timestamp(start);
                let lead = ac.get(&people[0]);
                let b = ac.get("buyer");
                for id in &ids {
                    let d = c.get(id);
                    if format!("{:?}", d.state) == "Funded" {
                        for j in 0..d.milestones.len() {
                            if format!("{:?}", d.milestones.get(j).unwrap().state) == "Open" { c.approve(id, &j, &b); c.approve(id, &j, &lead); c.release(id, &j); }
                        }
                    }
                }
                let held = ta.balance(&c.address);
                if held != 0 || c.locked(&sa.address()) != 0 { return fail(format!("step {} (fuzz): after everything is finished the contract still holds {held} (books: {})", i + 1, c.locked(&sa.address()))); }
                let mut total = ta.balance(&b) + ta.balance(&platform);
                for p in &people { total += ta.balance(&ac.get(p)); }
                if total != DEAL_MINT { return fail(format!("step {} (fuzz): money in {DEAL_MINT} is not money out {total}", i + 1)); }
            }
            other => return fail(format!("step {}: unknown step '{other}' for the deal contract", i + 1)),
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------------- running

/// Runs one scenario. A panic inside the contract is a failure of the scenario, never of the lab.
pub fn run(s: &Scenario) -> Outcome {
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| match s.contract.as_str() {
        "escrow" => run_escrow(s),
        "shares" => run_shares(s),
        "deal" => run_deal(s),
        other => Err(format!("unknown contract '{other}'")),
    }));
    let result = match r { Ok(x) => x, Err(_) => Err("the contract panicked".to_string()) };
    Outcome {
        id: s.id.clone(), contract: s.contract.clone(), severity: s.severity.clone(), title: s.title.clone(),
        ok: result.is_ok(), message: result.err().unwrap_or_default(),
    }
}

/// Reads every scenario file in a folder (each file is a JSON list) and checks the files themselves.
pub fn load(dir: &std::path::Path) -> Result<Vec<Scenario>, String> {
    let mut files: Vec<_> = std::fs::read_dir(dir).map_err(|e| format!("{}: {e}", dir.display()))?.filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.extension().map(|x| x == "json").unwrap_or(false)).collect();
    files.sort();
    let mut all: Vec<Scenario> = Vec::new();
    for f in files {
        let raw = std::fs::read_to_string(&f).map_err(|e| format!("{}: {e}", f.display()))?;
        let list: Vec<Scenario> = serde_json::from_str(&raw).map_err(|e| format!("{}: {e}", f.display()))?;
        all.extend(list);
    }
    for s in &all {
        if !SEVERITIES.contains(&s.severity.as_str()) { return Err(format!("{}: unknown severity '{}'", s.id, s.severity)); }
        if s.steps.is_empty() { return Err(format!("{}: no steps", s.id)); }
        if all.iter().filter(|o| o.id == s.id).count() > 1 { return Err(format!("{}: the id is used twice", s.id)); }
    }
    Ok(all)
}

/// The report the CI sends to the admin screen. The wasm hash is added by the CI, so a result is tied to the exact code.
pub fn report(outcomes: &[Outcome]) -> Value {
    serde_json::json!({
        "passed": outcomes.iter().filter(|o| o.ok).count(),
        "failed": outcomes.iter().filter(|o| !o.ok).count(),
        "results": outcomes.iter().map(|o| serde_json::json!({
            "id": o.id, "contract": o.contract, "severity": o.severity, "title": o.title, "ok": o.ok, "message": o.message
        })).collect::<Vec<_>>(),
    })
}

#[cfg(test)]
mod test;
