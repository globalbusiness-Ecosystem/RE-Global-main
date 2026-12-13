#![cfg(test)]
use super::*;
use std::path::Path;

fn dir() -> std::path::PathBuf { Path::new(env!("CARGO_MANIFEST_DIR")).join("../scenarios") }

fn sc(json: &str) -> Scenario { serde_json::from_str(json).unwrap() }

#[test]
fn every_catalog_scenario_passes() {
    let all = load(&dir()).expect("the scenario files must be valid");
    // LAB_ONLY=deal runs one contract only (a quick check while working); the CI never sets it
    let only = std::env::var("LAB_ONLY").ok();
    let outcomes: Vec<Outcome> = all.iter().filter(|s| only.as_deref().map(|o| o == s.contract).unwrap_or(true)).map(run).collect();
    // the report the CI sends to the admin screen
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../target/lab-report.json");
    let _ = std::fs::create_dir_all(path.parent().unwrap());
    std::fs::write(&path, serde_json::to_string_pretty(&report(&outcomes)).unwrap()).unwrap();
    let failed: Vec<String> = outcomes.iter().filter(|o| !o.ok).map(|o| format!("{} [{}]: {}", o.id, o.severity, o.message)).collect();
    assert!(failed.is_empty(), "scenarios failed:\n{}", failed.join("\n"));
}

#[test]
fn the_catalog_is_deep_enough() {
    let all = load(&dir()).unwrap();
    let count = |c: &str, sev: &str| all.iter().filter(|s| s.contract == c && s.severity == sev).count();
    assert!(count("escrow", "critical") >= 6, "escrow needs at least 6 critical scenarios");
    assert!(count("shares", "critical") >= 5, "shares needs at least 5 critical scenarios");
    assert!(count("deal", "critical") >= 10, "deal needs at least 10 critical scenarios");
    for c in ["escrow", "shares"] { assert!(all.iter().filter(|s| s.contract == c).count() >= 14, "{c} needs at least 14 scenarios"); }
    assert!(all.iter().filter(|s| s.contract == "deal").count() >= 29, "deal needs at least 29 scenarios");
    for s in &all { assert!(!s.title.is_empty() && s.title.len() < 200, "{}: the title must be short", s.id); }
}

#[test]
fn the_lab_can_fail_when_a_contract_misbehaves() {
    // an expectation that is wrong must be caught: the buyer cannot refund early, so "ok" here is a false claim
    let wrong = sc(r#"{"id":"neg-1","contract":"escrow","title":"t","severity":"low","steps":[{"do":"create"},{"do":"fund"},{"do":"refund","args":{"who":"buyer"}}]}"#);
    let o = run(&wrong);
    assert!(!o.ok && o.message.contains("TooEarly"), "{}", o.message);
    // a failure that was expected but did not happen must be caught too
    let wrong2 = sc(r#"{"id":"neg-2","contract":"escrow","title":"t","severity":"low","steps":[{"do":"create"},{"do":"fund","expect":"error"}]}"#);
    assert!(!run(&wrong2).ok);
    // a wrong balance
    let wrong3 = sc(r#"{"id":"neg-3","contract":"escrow","title":"t","severity":"low","steps":[{"do":"create"},{"do":"fund"},{"do":"assert_balance","args":{"holder":"contract","equals":1}}]}"#);
    assert!(!run(&wrong3).ok);
    // the right error name is accepted, a different one is not
    // the same for the deal contract: a split that is not exact must be caught
    let wrong_deal = sc(r#"{"id":"neg-6","contract":"deal","title":"t","severity":"low","steps":[{"do":"create","args":{"payees":[{"who":"a","bps":3333},{"who":"b","bps":3333},{"who":"c","bps":3334}],"milestones":[100]}},{"do":"fund"},{"do":"approve","args":{"who":"buyer"}},{"do":"approve","args":{"who":"a"}},{"do":"release"},{"do":"assert_balance","args":{"holder":"a","equals":33}}]}"#);
    assert!(!run(&wrong_deal).ok);
    let right = sc(r#"{"id":"neg-4","contract":"escrow","title":"t","severity":"low","steps":[{"do":"create"},{"do":"fund"},{"do":"refund","args":{"who":"buyer"},"expect":"error:TooEarly"}]}"#);
    assert!(run(&right).ok);
    let other = sc(r#"{"id":"neg-5","contract":"escrow","title":"t","severity":"low","steps":[{"do":"create"},{"do":"fund"},{"do":"refund","args":{"who":"buyer"},"expect":"error:NotParty"}]}"#);
    assert!(!run(&other).ok);
}

#[test]
fn unknown_steps_and_contracts_are_reported_not_ignored() {
    assert!(!run(&sc(r#"{"id":"x1","contract":"escrow","title":"t","severity":"low","steps":[{"do":"teleport"}]}"#)).ok);
    assert!(!run(&sc(r#"{"id":"x2","contract":"nothing","title":"t","severity":"low","steps":[{"do":"create"}]}"#)).ok);
    assert!(!run(&sc(r#"{"id":"x3","contract":"shares","title":"t","severity":"low","steps":[{"do":"create"}]}"#)).ok);
    assert!(!run(&sc(r#"{"id":"x4","contract":"deal","title":"t","severity":"low","steps":[{"do":"teleport"}]}"#)).ok);
    assert!(!run(&sc(r#"{"id":"x5","contract":"deal","title":"t","severity":"low","steps":[{"do":"claim"}]}"#)).ok);
}

#[test]
fn a_broken_scenario_file_is_refused() {
    let tmp = std::env::temp_dir().join(format!("lab-test-{}", std::process::id()));
    std::fs::create_dir_all(&tmp).unwrap();
    let write = |name: &str, body: &str| std::fs::write(tmp.join(name), body).unwrap();
    write("a.json", r#"[{"id":"d","contract":"escrow","title":"t","severity":"low","steps":[{"do":"create"}]},{"id":"d","contract":"escrow","title":"t","severity":"low","steps":[{"do":"create"}]}]"#);
    assert!(load(&tmp).unwrap_err().contains("used twice"));
    write("a.json", r#"[{"id":"d","contract":"escrow","title":"t","severity":"urgent","steps":[{"do":"create"}]}]"#);
    assert!(load(&tmp).unwrap_err().contains("severity"));
    write("a.json", r#"[{"id":"d","contract":"escrow","title":"t","severity":"low","steps":[]}]"#);
    assert!(load(&tmp).unwrap_err().contains("no steps"));
    write("a.json", "not json");
    assert!(load(&tmp).is_err());
    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn every_cancel_step_has_a_scenario_that_uses_it() {
    let all = load(&dir()).unwrap();
    let uses = |c: &str, act: &str| all.iter().any(|s| s.contract == c && s.steps.iter().any(|x| x.act == act));
    for c in ["escrow", "shares", "deal"] { assert!(uses(c, "cancel_arbiters"), "{c}: no scenario cancels a queued arbiter change"); }
    assert!(uses("deal", "cancel_token"), "deal: no scenario cancels a queued token");
}

#[test]
fn the_cancel_steps_can_fail() {
    // a cancelled change cannot be applied: claiming it can must be caught
    let wrong = sc(r#"{"id":"neg-c1","contract":"escrow","title":"t","severity":"low","steps":[{"do":"queue_arbiters","args":{"arbiters":["n1"],"threshold":1,"signers":["arb1","arb2"]}},{"do":"cancel_arbiters","args":{"signers":["arb1","arb2"]}},{"do":"time","args":{"add":172800}},{"do":"apply_arbiters"}]}"#);
    assert!(!run(&wrong).ok);
    // one signer is not a quorum: claiming the cancel works must be caught
    let wrong2 = sc(r#"{"id":"neg-c2","contract":"deal","title":"t","severity":"low","steps":[{"do":"cancel_token","args":{"token":"b","signers":["arb1"]}}]}"#);
    assert!(!run(&wrong2).ok);
}
