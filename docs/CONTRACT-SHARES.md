# Shares and income contract (Soroban, Rust) - design, Phase 327

Status: Phase 328 wrote the contract in `contracts/shares` (Rust, soroban-sdk 26) with 21 tests, made global and flexible (section 13). Nothing is deployed. Trials on Pi Testnet only; mainnet only after the gates at the bottom.
It follows the escrow contract (docs/CONTRACT-ESCROW.md): same arbiters idea, same limits style, immutable.

## 1. What it does
One contract per property. It holds the list of who owns how many shares, and it pays the income (rent, profit) to the holders automatically and in proportion. Nobody, including the platform, decides who gets what: the contract does the arithmetic and the holders take their own money.

## 2. Roles
- issuer: the property owner. Receives the shares at the start and sells them (through the platform market or the escrow contract).
- holders: anyone who owns shares.
- depositor: anyone who sends income into the contract (usually the property manager or the platform).
- arbiters: N signers with a threshold (same set style as the escrow, 2 of 3). They manage the allowlist and the pause; they can never move money or shares.

## 3. Data fixed at creation (constructor, cannot change later)
- name, symbol, total_supply (whole shares, no decimals), issuer, income token, fee_bps (cap 500 = 5%), fee_to, arbiters, threshold.
- The total supply is minted once to the issuer. There is no mint or burn function after that.

## 4. Functions
Token part (so wallets can show the shares; SEP-41 style subset):
- `balance(who)`, `total_supply()`, `name()`, `symbol()`, `decimals()` (0).
- `transfer(from, to, amount)` : from must sign; allowed only if `to` is on the allowlist (see 5); settles income for both sides first (see 6).
Income part:
- `deposit_income(from, amount)` : anyone; moves `amount` of the income token into the contract; the fee (fixed `fee_bps`) goes to `fee_to`; the rest is added to the shared pool.
- `claimable(who)` : read only.
- `claim(who)` : who must sign; pays what is owed to that holder; nothing else.
Control part (arbiter threshold):
- `allow(addresses)` / `disallow(addresses)` : the transfer allowlist.
- `set_paused(bool)` : stops `transfer` and `deposit_income` only; `claim` always works.
- `queue_arbiters` / `apply_arbiters` / `cancel_arbiters` : 48 hour timelock, same as escrow.

## 5. Allowlist (transfer restriction)
Shares of a property are an investment product, and in many places they may be sold only to identified investors. So a share can move only to an address on the allowlist. The platform proposes an address after the person passed identity verification; the arbiters approve with their threshold. Removing an address never takes its shares away; it only stops that address from receiving more.

## 6. How income is split (no loop over holders)
The standard "reward per share" method:
- The contract keeps one number, `acc` = total income per share so far, scaled by 1e12.
- A deposit of `d` (after the fee) adds `d * 1e12 / total_supply` to `acc`.
- Each holder has `paid` = the value of `acc` they were last settled at, and a stored `owed`.
- Before any change of a balance (transfer), and on `claim`, the holder is settled: `owed += balance * (acc - paid) / 1e12; paid = acc`.
- So a buyer never receives income earned before they bought, and a seller keeps income earned while they held.
- Rounding goes down. The few leftover units stay in the contract (dust) and are included in the next deposit, so the contract never owes more than it holds.
- All arithmetic is integer and checked (i128 / u128), no floats.

## 7. What makes it decentralized and safe
1. No admin can mint, burn, freeze a balance, or redirect income. The only powers are the allowlist and the pause, and both need the arbiter threshold.
2. The fee is fixed at creation with a hard cap in code (5%). Nobody can raise it.
3. `claim` can never be blocked, not by pause and not by the allowlist.
4. Money leaves the contract only through `claim` (to the holder) and, at deposit time, to `fee_to`.
5. Immutable: no upgrade function. A new version is a new contract and holders move over by their own transfer.
6. Open source, tested, externally audited before mainnet.

## 8. Tests required before any deploy
- Exact split: two holders, deposits before and after a transfer; the sum claimed plus dust equals the sum deposited minus fees.
- A buyer gets nothing from income deposited before the purchase; a seller keeps what they earned.
- Rounding never creates money; the contract balance never goes below what is owed.
- Allowlist: a transfer to an address not on it fails; removing an address does not touch its shares; `claim` still works for it.
- Pause: `transfer` and `deposit_income` fail, `claim` works.
- Auth: every function rejects every caller except the allowed one; arbiter checks are the same as in the escrow tests.
- Timelock: arbiter change before and after 48 hours.
- Large numbers: no overflow with the biggest allowed supply and deposit; supply of 1; amount zero and negative rejected.

## 9. Decisions needed from the owner (defaults in brackets)
1. One contract per property [yes], or one contract for many properties.
2. Transfers only to an allowlist [yes].
3. The income token is one token per contract, fixed at creation [yes]; the same token the escrow uses.
4. Whole shares only, no fractions [yes].
5. Fee cap 5% and the fee taken from each income deposit [yes].
6. Same arbiter style as escrow: 2 of 3, 48 hour timelock, immutable [yes].
7. What happens when the property is sold or the project ends: not in v1. The sale proceeds can be deposited as income and the holders claim them; the contract is then simply left finished.

## 10. Questions for counsel (before real shares exist)
- Are these shares a security in Egypt, in the UAE, and in the other countries we open? What license or exemption is needed?
- Investor limits, identity checks, and who is allowed to hold (residents only, qualified investors only).
- Tax on the income paid, and who withholds.
- Whether holding shares on a public chain counts as the legal register of ownership, or a paper register is also needed.

## 11. How the platform uses it (a later phase)
- The admin screen (like the escrow screen) saves the arbiters, the fee, and the supply for a property, and prepares the deploy commands.
- The platform's own share records (market, holdings) are checked against the chain; the chain is the truth.
- Income deposits come from the rent flow; the platform shows each holder what they can claim.

## 12. Gates before mainnet
- Counsel answered section 10.
- External audit of this contract and the escrow contract.
- A full rehearsal on Testnet: deposit, transfer, claim, pause, allowlist change.
- The platform mode raised with the owner button, and the money plan saved.

## 13. Settled in code (Phase 328): global and flexible
The first design fixed some choices for every property. The code makes each of them a setting of the property, fixed at creation, so one contract works in any country:
- `country`: a tag such as "EG" or "GLOBAL" (information for the platform and wallets).
- `income_tokens`: up to 5 tokens (for example Pi, a dollar stablecoin, a local stablecoin). Income in each token is kept apart and claimed apart.
- `decimals` from 0 to 7 and `total_supply`: whole shares or fractions, as the property needs.
- `mode`: `Open` (anyone may receive) or `Allowlist` (only addresses the arbiters allowed, for example after identity checks). The rule of each country is the owner's choice with counsel; the contract just enforces it.
- `max_holder_bps`: a cap on how much of the supply one holder (other than the issuer) may hold; 0 means no cap.
- `trading_opens_at`: until then only the issuer may transfer (the primary sale); 0 means open from the start.
- `fee_bps` (hard cap 5%) and `fee_to`.
- Arbiters and threshold as in the escrow; a change waits 48 hours. There is no upgrade, mint or burn.
What does not change: `claim` is never stopped, an arbiter can never move money or shares, and the fee can never go above the cap.
Rounding: the pool is kept in scaled units, and the remainder that does not divide by the supply (always less than one share unit) is carried to the next deposit and never counted twice. A 300 step random test checks that the contract never owes more than it holds and that money in equals money out plus a few units of dust.
Open points for the owner and counsel: which `mode` and caps each country needs (section 10); whether wallets need the full SEP-41 (`allowance`, `approve`, `transfer_from`), which this version does not have; and what happens when a property is sold (the proceeds can be deposited as income and claimed).
Build and test: `cd contracts && cargo test`, then `stellar contract build` for the wasm files.
