# Escrow contract (Soroban, Rust) - design, Phase 324

Status: Phase 325 wrote the contract in `contracts/escrow` (Rust, soroban-sdk 26) with 18 tests. Nothing is deployed.
Where the code settled a detail of this design:
- `approve_release` works only before the deadline and not during a dispute. `release` can be called by anyone once both parties agreed, and pays only the seller and the fee address fixed in the deal.
- `refund`: the seller can return the money at any time (always safe for the buyer). The buyer can take it back after the deadline, unless both already agreed to release.
- `dispute` only before the deadline. A disputed deal is frozen until the arbiters decide, even after the deadline.
- Immutable: no upgrade function exists (decision 1). Arbiters 2 of 3, fee cap 5%, longest deadline 180 days (decisions 2 to 4).
- Arbiter changes: `queue_arbiters` (threshold signatures), `apply_arbiters` (anyone, after 48 hours), `cancel_arbiters`. Pause and unpause need the threshold.
Build and test: `cd contracts && cargo test`, then `stellar contract build` for the wasm.
Network for all trials: Pi Testnet (`rpc.testnet.minepi.com`, passphrase "Pi Testnet"). Mainnet only after the gates at the bottom.

## 1. What it does
One escrow per deal. The buyer deposits the price into the contract. The money is released to the seller only when the agreed conditions are met, or goes back to the buyer when they are not. The platform never holds the money.

## 2. Roles
- buyer, seller: the two parties of the deal.
- platform: receives the service fee. It cannot move the deal money.
- arbiter set: N signers (for example 3). Any decision that is not "both parties agree" or "deadline passed" needs a threshold of them (for example 2 of 3).

## 3. States
Created -> Funded -> Released (to seller) | Refunded (to buyer) | Disputed -> Released | Refunded
- Created: terms are fixed (price, token, seller, buyer, deadline, fee snapshot). Nothing is locked.
- Funded: the buyer deposited exactly the price.
- Released / Refunded: final. A final deal can never change again.
- Disputed: either party opened a dispute before the deadline; only the arbiter threshold can resolve it.

## 4. Functions
- `create(buyer, seller, token, price, deadline, fee_bps, fee_to)` : fixes the terms. `fee_bps` is copied into the deal, so a later change of the platform plan never touches a deal that exists.
- `fund(deal_id)` : buyer only; transfers exactly `price`; Created -> Funded.
- `approve_release(deal_id)` : buyer signs; if the seller also agreed, release.
- `release(deal_id)` : seller gets `price - fee`, platform gets `fee`. Allowed when both parties agreed, or when the arbiter threshold decided so.
- `refund(deal_id)` : buyer gets `price`. Allowed when the deadline passed with no release, when both parties agreed, or when the arbiter threshold decided so.
- `dispute(deal_id)` : buyer or seller, before the deadline; freezes the automatic paths.
- `resolve(deal_id, outcome, signatures)` : arbiter threshold only.
- `get(deal_id)` : read only.

## 5. What makes it decentralized
1. No single admin key. Sensitive actions need the arbiter threshold (multisig).
2. Timelock: a change of the arbiter set or of the global fee cap takes effect only after 48 hours, and emits an event first.
3. Hard limits in code: `MAX_FEE_BPS` (proposed 500 = 5%) cannot be exceeded by anyone. The platform may lower, never raise above it.
4. Pause stops only new `create` / `fund`. It can never block `release`, `refund`, `dispute`, `resolve`, so locked money is never trapped.
5. Funds only move to the buyer, the seller, or `fee_to`. There is no function that sends money anywhere else.
6. Deadline refund works with no signature from anyone but the buyer: a buyer is never dependent on the platform being online.
7. Upgrade: either none (immutable) or only through the same multisig plus the 48 hour timelock. Decision needed (section 8).
8. Open source, reviewed by an external auditor before mainnet.

## 6. Amounts
- Integer only, no floats. Pi uses 1 Pi = 10,000,000 units (7 decimals).
- fee = price * fee_bps / 10000, rounded down; the seller gets the rest, so `seller + fee == price` always.
- Checked arithmetic everywhere; a deal with `price <= 0` or `fee_bps > MAX_FEE_BPS` is rejected.

## 7. Events (for the admin panel and for audit)
Created, Funded, ApprovedByBuyer, ApprovedBySeller, Released, Refunded, Disputed, Resolved, ArbitersChangeQueued, ArbitersChanged, Paused, Unpaused. Each carries the deal id and the amounts.

## 8. Decisions needed from the owner
1. Upgradeable (multisig + timelock) or immutable? Recommended: immutable for the first version; a new version is a new contract.
2. Who are the arbiters and what threshold? Recommended: 3 signers, 2 of 3, none of them the same person as the platform owner key alone.
3. `MAX_FEE_BPS` cap: 500 proposed. It must match the money plan limits.
4. Deadline rule: fixed per deal, set at `create`. Maximum allowed length (for example 180 days)?
5. Off-plan or milestone deals (release in parts): out of scope for v1, planned for a later version.

## 9. Admin panel (a later phase)
- A "contract settings" screen: fee cap, deadline limit, arbiters, threshold. It validates and shows the final settings before anything is deployed.
- A "prepare deploy" button: produces the settings file and the exact `stellar contract deploy` command. The deploy is signed by the owner with their own key. The secret key is never stored on the server or on Vercel.
- After deploy: the owner saves the Contract ID; the panel reads the settings back from the chain and compares them with what was approved.

## 10. Tests required before any deploy
- Unit: every state transition, every forbidden transition, rounding (`seller + fee == price`), fee cap, zero and negative amounts.
- Property: money in == money out for every path; a final deal never changes.
- Auth: each function rejects every caller except the allowed one.
- Time: deadline just before and just after.
- Pause: new deals blocked, existing deals still finish.
- A full run on Pi Testnet with test accounts.

## 11. Gates before mainnet
- Egyptian counsel answered on custody and escrow of real property payments.
- External security audit of the contract.
- The platform mode raised with the owner button, and the money plan saved.
- A tested rehearsal on Testnet from the admin panel, including a dispute and a refund.
