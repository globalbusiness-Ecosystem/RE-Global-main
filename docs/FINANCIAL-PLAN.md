# The money plan (Phase 320 onward)

One document says how money may move on the platform, in any country and any currency. It is a set of numbers and switches the owner edits, plus the arithmetic that turns them into a quote (`lib/money-plan.ts`, pure, no server imports).

**It decides nothing by itself.** Real money stays locked by `PLATFORM_MODE` (docs/PLATFORM-MODE.md) and by each feature's own switch (for example `DISTRIBUTIONS_ENABLED=1`). The plan can only make things stricter. The starting plan changes nothing: no fee, only Pi on, every country off for real money, identity check always.

## What the plan holds

| Part | What it says |
| --- | --- |
| Rails | `pi`, `card`, `bank`, `wallet`: on or off, with a minimum and a maximum per payment (US dollars). |
| Fees | For `sale`, `invest`, `rent`, `hotel`, `resale`: basis points of the amount (0 to 50 percent), a minimum, an optional cap, and who pays (`buyer`, `seller` or `split`). |
| Countries | For each country in the legal list, and a default for any other: on or off, which rails, the currency shown, the limit per payment, the limit per day, and the amount above which the identity check (KYC) is required. A country that is off cannot take real money. |
| Prices abroad | The spread added to the market rate (0 to 10 percent) and how old a rate may be before it is not used. |
| Payouts | The smallest payout, days to hold before paying, and whether KYC is required (on by default). |

## The rules (fixed in the code)

- Everything is in US dollars and whole cents. No floating point drift.
- The fee is basis points of the amount, rounded half up to the cent, then held between the minimum and the cap, and never above the amount.
- When a fee is split, the buyer pays the lower half and the seller the odd cent, so what the buyer pays minus what the seller gets is always exactly the fee.
- A price in the buyer's currency is rounded up to the cent, so rounding never costs the platform.
- A plan that does not pass the strict check when it is read back is ignored and the starting plan is used. Nothing opens up by mistake.
- A quote lists every blocking reason (country off, rail off, below the minimum, above a limit, KYC needed). In `SANDBOX` a good quote is marked as a test and is never `liveAllowed`.

## Order of work

1. Phase 320: the plan, its checks and quotes, with tests. Nothing reads it yet.
2. Phase 321 (done): saved with numbered history and audit (owner only: `settings/moneyPlan`, `money_plan_history`, `/api/admin/money-plan`), and an admin screen under Payments with an editor, a simulator and rollback. Nothing in the payment paths reads it.
3. Phase 323 (done): a readiness item ("the money plan is saved") and a visitor note on the buy page: the payment methods and the service fee for the listing's country. It is public (`/api/money-preview`, rate limited), shows only methods and the fee (never limits), and shows nothing while the mode in force is `SANDBOX`, when the country is off, or when no method is on. The payment steps still do not read the plan, so do not open a country in a real-money mode until step 4 is done.
4. Last, only after counsel has answered and the mode is raised: the payment steps read the plan.

## For counsel before real money is used

1. Which countries may take real money at all, and with which rails.
2. Whether a fee may be charged to the buyer, the seller or both in each country, and how a Listing must show it.
3. Limits per payment and per day, and the amount above which an identity check is required in each country.
4. Whether holding customer money (even for a few days) needs a license, and whether a payment provider must hold it instead.
5. Taxes (VAT, withholding) on fees and on income, and who collects them.
6. How a price shown in another currency may be presented, and whether a spread must be disclosed.

## On-chain escrow
The design of the decentralized escrow contract is in `docs/CONTRACT-ESCROW.md` (Phase 324). The contract is in `contracts/escrow` (Phase 325) and its settings screen is in the admin panel (Phase 326). The shares and income contract is designed in `docs/CONTRACT-SHARES.md` (Phase 327); its code is next.
