# Deal contract v2 (Soroban, Rust) - design, Phase 331

Status: design only. No code, nothing deployed. Code comes in Phase 332, its attack scenarios in the security lab right after.
It follows the rule "document first": every decision below is a default the owner approved on 2026-12-03 ("every party gets what is theirs to the last unit, full protection, and the ability to stop"), except the three marked **NEW**, which came up while writing this and need a yes or a change.

## 1. Why a v2
The escrow of Phase 325 has one buyer, one seller, one token, one payment. Real deals have a lead seller and others who get a share (an agent, a partner, the platform), payments in steps, and sometimes another currency. v2 keeps every safety rule of v1 and adds those, in a new contract (**NEW 1**: a new crate `contracts/deal`, not a change to `contracts/escrow`; v1 stays as the simple option and keeps its audit scope small).

## 2. What it does
1. **Parties.** A deal has one buyer and 1 to 8 payees. Each payee has an address and a share in basis points (1 bp = 0.01%). The shares add up to exactly 10,000. The buyer is never a payee.
2. **Exact money.** The platform fee (cap 5%) is taken first. The rest is split: every payee except the *remainder payee* gets `floor(net x bps / 10000)`; the remainder payee gets `net - the others`. So the pieces always add up to the amount, to the last unit, and the rounding leftover goes to one named person, never to the contract. The remainder payee is chosen when the deal is created (default: the first payee, the lead seller).
3. **Milestones.** A deal has 1 to 10 milestones, each with an amount; they add up to the price. The buyer pays the whole price at funding. Each milestone is released on its own, by the same rule as v1 (the buyer and the lead payee both approve that milestone, then anyone can call release). Released milestones are final.
4. **Any token, with limits.** A deal is in one token (a Stellar asset contract). Only tokens on the contract's allow list can be used (**NEW 2**: the arbiters add a token with a per-deal cap and a total cap, by the threshold). A strange token can then never touch the deals of other tokens.
5. **Caps.** For each token: the largest single deal, and the largest total locked at once. Lowering a cap takes effect at once (it only makes things safer); raising a cap or adding a token waits 48 hours, like a change of arbiters.
6. **Deadline.** One deadline for the whole deal (1 minute to 180 days). After it the buyer can take back every milestone not yet released, unless both sides already agreed on that milestone, or the deal is in dispute.
7. **Dispute.** Before the deadline either the buyer or the lead payee can open a dispute. It freezes the milestones not yet released (not the ones already paid). The arbiters decide with `resolve(id, buyer_part)`: `buyer_part` goes back to the buyer, the rest of the frozen money goes to the payees by their shares (fee only on the part the payees get). They can choose any split from 0 to everything, but only between those two sides: arbiters can never send money to themselves or to anyone else.
8. **A dispute cannot trap money forever (NEW 3).** If the arbiters have not decided within 60 days of the dispute, anyone can call `expire_dispute`: everything still frozen goes back to the buyer, with no fee. This is the same result as an unanswered deadline. It means "arbiters disappear" never means "money lost".
9. **Stopping.** The arbiters (by the threshold) can pause the contract or one token. A pause stops only *new* deals and new funding. It can never stop an approval, a release, a refund, a dispute, a resolution or a claim on a deal that already has money. There is no function that lets anyone freeze money that is already in; the only freeze is a dispute opened by a party, and it ends by a decision or by the 60-day rule.
10. **Immutable.** No upgrade function. A bug is fixed by deploying a new version; old deals finish on the old one.
11. **Arbiters.** 1 to 9, a threshold, changed only by `queue_arbiters` (threshold signatures) and `apply_arbiters` after 48 hours, as in v1. Arbiters decide disputes, pause, and manage the token list. They hold no money and can send money only as in point 7.

## 3. State
`Created` -> `Funded` (milestones released one by one, `released` counts them) -> `Completed` (all released) | `Refunded` | `Disputed` -> `Resolved` | `Refunded` (by `expire_dispute`).
A deal never goes back. Every payout function checks the state first, so a finished deal cannot pay again.

## 4. Functions
`create(buyer, token, payees[(address, bps)], remainder_index, milestones[amounts], deadline, fee_bps, fee_to)` · `fund(id)` · `approve(id, milestone, who)` · `release(id, milestone)` · `refund(id, who)` · `dispute(id, who)` · `resolve(id, buyer_part, signers)` · `expire_dispute(id)` · `set_paused(paused, signers)` · `set_token_paused(token, paused, signers)` · `lower_caps(token, per_deal, total, signers)` · `queue_token(token, per_deal, total, signers)` · `apply_token(token)` · `queue_arbiters` · `cancel_arbiters` · `apply_arbiters` · reads: `get`, `count`, `locked(token)`, `arbiters`, `threshold`, `paused`, `token_info`.
Every change emits an event (create, fund, approve, release, refund, dispute, resolve, expire, pause, cap, token, arbiters), so the database can be reconciled with the chain.

## 5. Safety rules (each one becomes a lab scenario)
- Signatures: every action needs its own signer; with no signature nothing works.
- Money in equals money out: for every deal at every moment, `price = released + still locked + refunded`, and each payout = fee + sum of payee pieces (+ buyer part), exactly.
- Solvency: the contract holds, in each token, at least the sum of what its open deals still owe (`locked(token)`).
- Shares: bps are checked at creation (1 to 8 payees, each > 0, sum 10,000, no repeated address, buyer not a payee, remainder index valid).
- Milestones: 1 to 10, each > 0, the sum equals the price, checked arithmetic everywhere (no overflow).
- Caps: a deal above the per-deal cap, or one that would push the total locked above the total cap, is refused at funding.
- Fee cap 5%, deadline limits, no zero or negative amounts, same as v1.
- Pause never blocks an exit (point 9). A dispute freezes only unreleased milestones. `expire_dispute` works only after 60 days and only returns money to the buyer.
- Arbiters cannot choose a recipient other than the buyer and the payees. `buyer_part` is between 0 and the frozen amount.
- 48-hour delay for anything that can raise risk (new arbiters, new token, higher caps).

## 6. How it is tested
1. Rust unit tests for each function and each error.
2. A third contract, `deal`, in the security lab (`contracts/lab`) with at least 25 scenarios in `contracts/scenarios/deal.json`: exact split with awkward numbers (3 payees on 100 units, 7 on 1 unit), the remainder rule, every milestone order, partial release then dispute, resolve at 0, all and a middle value, `expire_dispute` before and after 60 days, caps, token list timelock, pause during active deals, no signature, stranger actions, and double payout attempts.
3. A `fuzz` step for deals: random parties, shares, milestones, releases, disputes and resolutions; after every action the contract is solvent, and at the end every deal's pieces add up exactly.
4. Mutation testing again: inject bugs (rounding leftover to the contract, shares summing to 10,001, resolve to a third address, pause blocking release) and see that a scenario fails.

## 7. Gates (unchanged)
Testnet rehearsal with the real deploy commands -> counsel's answers -> external audit of the exact wasm (recorded in the admin) -> platform mode raised -> real money. The two blocking items in the launch readiness list stay until then. Payments do not read this contract until the last gate.

## 8. Open points for the owner
Defaults are in place; say a different answer to change one.
- **NEW 1** a new crate `contracts/deal` next to `contracts/escrow` (default yes).
- **NEW 2** a token allow list managed by the arbiters, with caps (default yes).
- **NEW 3** the 60-day `expire_dispute` that returns frozen money to the buyer (default yes; the other choice is a longer period or a split in half).
- Is the 8-payee, 10-milestone limit enough for the first properties? (default yes)
