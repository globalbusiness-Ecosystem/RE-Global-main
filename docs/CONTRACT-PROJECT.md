# Project register contract (`contracts/project`)

One contract per building project (a mall, a tower, a masterplan). Inside it every unit has its own record, its own tranche of
shares and its own owner. A change to one unit never touches another.

**Status: tested locally. Driven from the admin panel on Pi Testnet; not audited, not for mainnet.** A completed purchase is recorded on it when the
admin signs it. The platform's own records stay the ones that decide a unit's sale.

## What it is, and is not

- A **register**: which unit, who holds it, reserved or sold.
- It **holds no money and no token**. Payment happens in Pi outside it. It moves nothing and pays nothing.
- The records are what the project's **admin address wrote**. A reader trusts the operator for their truth; the chain makes every
  change public and permanent in history.
- It is not the shares contract (`contracts/shares`, income distribution) nor the deal contract (`contracts/deal`, milestones).
- No upgrade function: the code a project was created with is the code it keeps. A new version means a new contract.

## A unit

| Field | Meaning |
|---|---|
| `unit_id` | the unit code, e.g. `MALL-F1-U002` (1–32 characters). The key of the record. |
| `number`, `floor` | unit number; floor level (basements are negative) |
| `price` | whole-unit price in the smallest unit of the quoted currency. Information only. |
| `shares` | 1 for a unit sold whole; up to 1,000,000 for a tokenized unit |
| `sold` | shares recorded as sold; never above `shares` |
| `owner` | set when one address holds all of the unit |
| `held_by`, `held_until` | a reservation of a whole unit |
| `currency` | the quoted currency, as a symbol (`USD`, `PI`, …) |
| `paused` | the admin stopped this unit |

Status: **Sold** when `sold == shares`, else **Paused** when the unit or the register is stopped, else **Reserved** while a
reservation runs, else **Available**. The admin panel writes prices with 7 decimals.

## Calls

All writes need the admin's signature, except the second step of a handover (signed by the new admin) and `extend_ttl`.

- `register(units)` adds 1 to 20 units, all or nothing; a code is registered once.
- `update(terms)` changes number, floor, price, currency or shares, only while nothing is sold or reserved.
- `reserve` / `release` lock a whole unit for one buyer, for at most 30 days.
- `record_sale(unit_id, buyer, count, payment)`: `payment` is the SHA-256 of the platform's payment id. One payment records one
  sale, ever. A unit reserved for someone else is refused. No personal data goes on chain.
- `void_sale(payment)` reverses one sale (a refund). The sale stays on record, marked void, and its payment cannot be used again.
  It is refused (`NotHeld`) while the buyer holds fewer shares than the sale gave, for instance after a transfer.
- `transfer(unit_id, from, to, count, payment)` (version 2): records a resale. `from` must hold `count`; `sold` does not change.
  The owner follows the holdings. The admin signs, not the seller: the seller agreed on the platform, by listing the shares.
  Stopped like a sale. `payment` is the resale's payment; one payment records one sale **or** one transfer, ever.
- `void_transfer(payment)` moves the shares back, for a record made by mistake. Refused once `to` no longer holds them.
- `set_paused` / `set_unit_paused`: stop. A stopped register adds, changes, reserves and sells nothing; a stopped unit is not
  reserved or sold. `release`, `void_sale` and `void_transfer` always work.
- `propose_admin`, then `accept_admin` by the new address; `cancel_admin` withdraws the proposal.
- Read: `admin`, `pending_admin`, `paused`, `version`, `code`, `unit`, `status`, `holding`, `sale`, `transfer_of`. Anyone may call `extend_ttl`.

## Recording purchases

The payment path does not call the chain, so the network can never make a purchase fail or get lost. The panel works the list
out each time from two things:

| Platform record | Chain record of the payment | Shown as | Admin action |
|---|---|---|---|
| confirmed | none | waiting to be recorded | `record_sale` |
| confirmed | live | recorded | (`void_sale` by hand) |
| cancelled | live | cancelled, still recorded | `void_sale` |
| any | void | voided | none: that payment can never be recorded again |

- Purchases come from `ownerships` (whole units, count 1) and `share_holdings` (shares). Rents are not ownership and are left out.
  A purchase held for review is not listed until it is confirmed.
- The unit must be registered first. The buyer address is the wallet Pi reports the payment came from (`from_address`).
- On success the public contract of the purchase gets `chainRecord` (transaction hash), shown on `/verify/[id]` (the QR code
  page) and in the PDF. Only the server writes it.
- That transaction shows the buyer's wallet address, as the payment's own transaction already does.
- Resales (`share_transfers`) are listed the same way and recorded with `transfer`. `to` is the wallet that paid the resale.
  `from` is the wallet among those the seller paid from that holds enough on chain, so the seller's own purchase has to be
  recorded first. A seller whose shares are spread over two wallets cannot be recorded in one transfer.
- A register created from version 1 has no `transfer`. To get it: unlink, upload the new file, create the contract, register
  the units and record the purchases again (the list shows them all as waiting).

## Threats

| Threat | What holds it | What remains |
|---|---|---|
| A stranger writes | every write needs the admin's signature | - |
| A unit sold twice | `sold` never above `shares`; tested over mixed operations | - |
| A payment recorded twice, or replayed after a refund | the payment hash is kept for good | the admin chooses what to hash |
| Control handed to a wrong address | two steps: nothing changes until the new address signs | - |
| Shares moved that the sender does not hold | `transfer` needs `from` to hold them; a voided sale needs them still there | - |
| A buyer's unit taken during a reservation | sales to others are refused until it ends | the admin can `release` it |
| **The admin key is stolen or misused** | every change is public; voids, transfers and new records leave a history | **the main risk.** The thief can write, move and void records, and the pause uses the same key. Use a multisignature account before mainnet. |
| A record archived by the network | every write extends its life up to a year; anyone may extend | holdings and sales of a quiet unit need an extension within the year |
| A flaw in the code | tests, no money held | no upgrade: deploy a new contract and move the records |

## In the admin panel

Escrow › Project contracts. The server builds each transaction and simulates it, the admin's wallet (Freighter on Pi Testnet)
signs it, and the server passes on only a transaction it built. It holds no key. From there: upload the contract file, create a
project's contract, register and correct units (values always come from the platform's records), stop a unit or the whole
register, hand over control, unlink.

## Rehearsal and cost

The panel's server code was run end to end on the **public Stellar testnet** (2027-01-02) with a throwaway key and made-up
units: upload, deploy, register, stop a unit, update, stop the register, hand over and cancel; later also recording a sale, a resale transfer
and voiding them. **Not yet run on Pi Testnet**
(it needs a funded wallet). Fees seen there, in test XLM: upload about 6, deploy 0.1, 20 units about 5, other calls about 0.1.
The first write after an upload cost about 148: it pays a year of storage for the contract code, shared by all projects.

## Before real use

1. Outside audit.
2. A multisignature admin account; the panel signs with one wallet today.
3. Rehearsal of the whole flow on Pi Testnet.
