# Contract security lab - Phase 329

Goal: find the weak points of the contracts before any real money is near them. Scope: our own contracts (`contracts/escrow`, `contracts/shares`), on a simulated network and on Pi Testnet. Nothing here touches a live contract that holds money.

## 1. What the lab is
A scenario runner (`contracts/lab`). A scenario is data, not code: a list of steps in a JSON file under `contracts/scenarios/`. Each step calls one function as one actor and says what must happen: it works (`ok`), it fails (`error`), or it fails with a given contract error (`error:NotParty`). Other steps check balances, deal states, and the rule that matters most: **the contract never owes more than it holds** (`assert_solvent`).
Adding a scenario needs no Rust. The admin screen (next phase) writes the same format.

## 2. Step reference
Common: `do`, `args`, `expect`. Actors are names (`buyer`, `seller`, `alice`, `stranger`, `arb1`, `arb2`, `arb3`, or any new name); `contract` means the contract itself. Setup: `{ "auths": "none" }` removes every signature, to prove that nothing works without one.
- Escrow: `create`, `fund`, `approve`, `release`, `refund`, `dispute`, `resolve`, `pause`, `queue_arbiters`, `apply_arbiters`, `time`, `assert_balance`, `assert_state`, `assert_solvent`.
- Shares: `transfer`, `deposit`, `claim`, `allow`, `disallow`, `pause`, `queue_arbiters`, `apply_arbiters`, `time`, `fuzz`, `assert_balance`, `assert_claimable`, `assert_token_balance`, `assert_solvent`. Setup: `supply`, `fee_bps`, `mode` (`open` or `allowlist`), `max_holder_bps`, `opens_in`.
- `fuzz`: a long random run (seeded, so it repeats) of transfers, deposits and claims. After every action the contract must still hold at least what it owes; at the end money in must equal money out plus a few units of rounding dust.
Severities: `critical` (money can be lost, stolen or trapped), `high`, `medium`, `low`.

## 3. How we know the lab works
A lab that never fails proves nothing, so the lab is tested by breaking the contracts on purpose (mutation testing). In Phase 329 seven bugs were injected one at a time; each one made at least one scenario fail:
- the buyer may refund before the deadline;
- release with one approval instead of two;
- the pause blocks a release (trapped money);
- shares not settled before a transfer (a buyer takes income earned before the purchase);
- the pause blocks `claim`;
- a transfer with no signature;
- the rounding leftover counted twice. The first version of the catalog did NOT catch this one, which was a real bug found earlier by hand; that is why the `fuzz` step exists. It now fails at round 10.
Rule: every time a bug is found by any other way (a review, an audit, a user), first write the scenario that catches it, see it fail, then fix.

## 4. Findings so far
- Rounding leftover counted twice in the shares contract (found in Phase 328, fixed).
- Income resolution: with a very large supply a small deposit waits as dust until enough deposits add up. Fixed by a hard limit `MAX_SUPPLY` (10^18 units): the dust can never be more than 10^6 units (0.1 Pi).
- The persistent storage of a deal can expire if nobody touches it for a year (Soroban state archival). The contracts extend the life on every touch (30 to 365 days). A long idle deal needs a renewal job; planned for the admin phase.

## 5. Where it runs
- `.github/workflows/contracts.yml` on every change to `contracts/`: `cargo test --workspace` (unit tests + the lab), lint, build of the wasm files, and the report with the SHA-256 of each wasm, kept as an artifact for 90 days. A weekly `cargo audit` of the libraries is informational.
- On the owner's machine: `cd contracts && cargo test -p re-lab`. The report is `contracts/target/lab-report.json`.
- It does not run on the web server: no Rust toolchain there, and no keys on the server.

## 6. What the lab does not replace
- An independent human audit and a bug bounty. The lab catches what we thought of; an auditor catches what we did not.
- A rehearsal on Pi Testnet with the real deploy commands (deploy, run the same scenarios with real accounts, record the result).
- Counsel's answers.

## 7. The admin screen (Phase 330)
Payments, Escrow contract, under the escrow settings: **Contract security lab** (owner only).
- The catalog of every scenario with its last status (pass, fail, not run yet), grouped by contract, with the steps and the failure message.
- A scenario editor: you write the JSON, it is checked with the same rules as the Rust loader (`lib/security-lab.ts`, a test keeps its list of steps equal to the runner's). It does not run anything and does not save to the server: you add the scenario to `contracts/scenarios/*.json` and push; the CI runs it.
- Receiving the report: the CI posts `lab-report.final.json` to `/api/security-lab/report` with an HMAC-SHA256 of `<timestamp>.<body>` (`lib/security-lab-sign.ts`). The route does not exist unless `LAB_REPORT_SECRET` (32 characters or more) is set in Vercel. Set the same secret in the GitHub repository secrets, plus `LAB_REPORT_URL` (the full URL of that route). The server recomputes the counts and refuses anything that is not exactly the expected shape.
- Two blocking items in the launch readiness list: **the lab passes every scenario of the current catalog** (a scenario newer than the report counts as not run), and **an external audit is recorded for the same wasm files the lab tested** (the audit record stores both hashes; any change to the code changes them and the audit becomes stale). A read error counts as "no".

## 8. Next
Deal v2 (several parties with exact shares, milestones, more than one token, caps, freeze-only stop), with its scenarios in this lab; then the admin screens for the shares contract; Testnet rehearsal; external audit and bug bounty.
