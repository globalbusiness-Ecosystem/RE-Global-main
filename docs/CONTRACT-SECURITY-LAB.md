# Contract security lab - Phase 329

Goal: find the weak points of the contracts before any real money is near them. Scope: our own contracts (`contracts/escrow`, `contracts/shares`, and since Phase 333 `contracts/deal`, the v2 contract that will be deployed), on a simulated network and on Pi Testnet. Nothing here touches a live contract that holds money.

## 1. What the lab is
A scenario runner (`contracts/lab`). A scenario is data, not code: a list of steps in a JSON file under `contracts/scenarios/`. Each step calls one function as one actor and says what must happen: it works (`ok`), it fails (`error`), or it fails with a given contract error (`error:NotParty`). Other steps check balances, deal states, and the rule that matters most: **the contract never owes more than it holds** (`assert_solvent`).
Adding a scenario needs no Rust. The admin screen (next phase) writes the same format.

## 2. Step reference
Common: `do`, `args`, `expect`. Actors are names (`buyer`, `seller`, `alice`, `stranger`, `arb1`, `arb2`, `arb3`, or any new name); `contract` means the contract itself. Setup: `{ "auths": "none" }` removes every signature, to prove that nothing works without one. Since Phase 382 a single step of a deal or an escrow scenario may carry `"auths": "none"` in its `args`: that one step runs with no signature (the other steps are signed as usual), so a scenario can build a deal and then prove that a stranger cannot act on it.
- Escrow: `create`, `fund`, `approve`, `release`, `refund`, `dispute`, `resolve`, `pause`, `queue_arbiters`, `apply_arbiters`, `time`, `assert_balance`, `assert_state`, `assert_solvent`.
- Shares: `transfer`, `deposit`, `claim`, `allow`, `disallow`, `pause`, `queue_arbiters`, `apply_arbiters`, `time`, `fuzz`, `assert_balance`, `assert_claimable`, `assert_token_balance`, `assert_solvent`. Setup: `supply`, `fee_bps`, `mode` (`open` or `allowlist`), `max_holder_bps`, `opens_in`.
- Deal (Phase 333): `create` (`payees` as a list of `{ who, bps }`, `remainder`, `milestones` as a list of amounts, `deadline_in`, `fee_bps`, `token`), `fund`, `approve` (`who`, `milestone`), `release`, `refund`, `dispute`, `resolve` (`buyer_part`, `signers`), `expire_dispute`, `cancel`, `pause`, `token_pause`, `lower_caps`, `queue_token`, `apply_token`, `queue_arbiters`, `apply_arbiters`, `time`, `fuzz`, `assert_balance` (also `spent`, what an actor has paid out, and `token`: `main` is on the allow list from the start, `b` is a real token that is not, `x` is an address that is not a token), `assert_state`, `assert_milestone`, `assert_locked`, `assert_solvent`. Setup: `per_deal`, `total` (the caps of the main token). Deals are numbered from 1; a step without `id` acts on the last deal created.
- `fuzz` (shares): a long random run (seeded, so it repeats) of transfers, deposits and claims. After every action the contract must still hold at least what it owes; at the end money in must equal money out plus a few units of rounding dust.
- `fuzz` (deal): random payees (1 to 8), shares that add up to 10,000, 1 to 10 milestones, fees, releases, disputes, resolutions and refunds. After every action the contract holds exactly what the open deals hold; at the end every dispute is expired, every deal is finished, nothing is left in the contract and money in equals money out to the last unit (no dust: the deal contract has none).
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
In Phase 333 the same was done for the deal contract: seventeen bugs injected one at a time, each caught by a scenario of `contracts/scenarios/deal.json` (38 scenarios at the time, all seventeen caught; Phase 376 added `contracts/scenarios/cancel.json`, 8 scenarios for cancelling a queued arbiter change or token):
- the rounding leftover goes to the platform instead of the remainder payee;
- shares that add up to 10,001 are accepted;
- the pause blocks a release (trapped money);
- release with one approval instead of two;
- `expire_dispute` works a day too early;
- `expire_dispute` gives everything to the payees instead of half and half;
- a cap is checked again when the deal is funded (a lower cap would stop a running deal);
- `cancel` does not free the place under the caps;
- `resolve` accepts a buyer part above what is frozen;
- a stranger can open a dispute;
- the fee cap raised to 6 percent;
- the 48 hour delay set to zero;
- `lower_caps` allowed to raise a cap;
- a milestone that is not marked as released (can be paid again);
- `resolve` takes the fee on the whole frozen amount, not only on the payees' part;
- the buyer can refund before the deadline;
- the pause needs no signature.
Rule: every time a bug is found by any other way (a review, an audit, a user), first write the scenario that catches it, see it fail, then fix.

### 3b. The mutation test is automatic (Phase 382)
The injected bugs are no longer a list in this document: they are data, `contracts/mutations/*.json` (79 bugs: 26 in the deal contract, 28 in the shares contract and 25 in the old escrow contract, each with the text to replace, the replacement, a severity and a sentence saying what the bug would allow). `node scripts/lab-mutate.mjs` puts each bug into the contract source one at a time, runs the real lab (`cargo test -p re-lab`), and expects the lab to FAIL. A bug the lab does not catch is printed as `NOT CAUGHT`: it means a scenario is missing, so write the scenario first. A mutation that does not compile counts as `BROKEN`, never as caught. The run takes about a minute per bug, so it runs on your computer, not in the fast tests. `--list` prints the bugs, `--only id1,id2` runs some.
- Its first run found a real gap: no scenario proved that a stranger cannot cancel an unfunded deal before its deadline, nor that funding and approving need the signature of the one who acts. Two scenarios were added to `contracts/scenarios/cancel.json` and the lab got the per-step `"auths": "none"`.
- Phase 383 ran it on the shares and escrow contracts too: 8 bugs were not caught (no signature on approving, no check that the same arbiter can not sign twice, no check of the fee and supply limits at creation, and others). Seven scenarios in `contracts/scenarios/mutation-gaps.json` close them. For the creation limits a shares scenario may say `"expect_deploy": "error"` in its setup: the lab then proves that the contract refuses to be created with those settings.
- Safety: the original source is put back after every bug, on Ctrl+C, and by the next run if a run was killed (the original is kept in `contracts/target/mutate-backup/`).
- It sends nothing, holds no key and never touches the network.
- The fast tests (`tests/lab-mutations.test.ts`) check that every bug in the list still applies to the current source exactly once, so the list cannot rot when the contract changes.
- To add a bug: append an entry to a file in `contracts/mutations/`, run the fast test, then `node scripts/lab-mutate.mjs --only <id>`.

## 4. Findings so far
- Rounding leftover counted twice in the shares contract (found in Phase 328, fixed).
- Income resolution: with a very large supply a small deposit waits as dust until enough deposits add up. Fixed by a hard limit `MAX_SUPPLY` (10^18 units): the dust can never be more than 10^6 units (0.1 Pi).
- The persistent storage of a deal can expire if nobody touches it for a year (Soroban state archival). The contracts extend the life on every touch (30 to 365 days). A long idle deal needs a renewal job; planned for the admin phase.

## 5. Where it runs
- `.github/workflows/contracts.yml` on every change to `contracts/`: `cargo test --workspace` (unit tests + the lab), lint, build of the wasm files, and the report with the SHA-256 of each wasm, kept as an artifact for 90 days. It also runs by hand (`workflow_dispatch`: Actions > Contracts > Run workflow, on main) and every Monday, so the admin screen can get a report without a change to `contracts/`. A weekly `cargo audit` of the libraries is informational.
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

- The report and the audit record carry three hashes now: escrow, shares and deal. A report without the deal hash is refused, and an audit counts only if all three match the last report (so an audit recorded before Phase 333 shows as stale until the deal contract is audited too).

## 8. Next
The admin screens for the shares contract; Testnet rehearsal; external audit and bug bounty.
