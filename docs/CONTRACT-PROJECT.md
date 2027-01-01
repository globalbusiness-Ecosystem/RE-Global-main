# Project register contract (`contracts/project`)

One contract per building project (a mall, a tower, a masterplan). Inside it every unit has its own record, its own tranche of
shares and its own owner. A change to one unit never touches another.

**Status: written and tested locally. Not deployed to any network and not audited. The app does not call it yet.**
Today a unit's sale is held by the platform's own records (one listing document per unit).

## What it is, and is not

- A **register**: which unit, who holds it, reserved or sold.
- It **holds no money and no token**. Payment happens in Pi outside it. It moves nothing and pays nothing.
- The records are what the project's **admin address wrote**. A reader trusts the operator for their truth; the chain makes every
  change public and permanent in history.
- It is not the shares contract (`contracts/shares`, income distribution) nor the deal contract (`contracts/deal`, milestones).
- No upgrade function.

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

Status: **Sold** when `sold == shares`, else **Reserved** while a reservation runs, else **Available**.

## Calls

All writes need the admin's signature.

- `register` adds a unit; a code is registered once.
- `update` changes number, floor, price or shares, only while nothing is sold or reserved.
- `reserve` / `release` lock a whole unit for one buyer, for at most 30 days.
- `record_sale(unit_id, buyer, count, payment)`: `payment` is the SHA-256 of the platform's payment id. One payment records one
  sale, ever. A unit reserved for someone else is refused. No personal data goes on chain.
- `void_sale(payment)` reverses one sale (a refund). The sale stays on record, marked void, and its payment cannot be used again.
- `set_admin` hands over control; both the old and the new address sign.
- Read: `admin`, `code`, `unit`, `status`, `holding`, `sale`. Anyone may call `extend_ttl`.

## Before real use

1. Outside audit, and a testnet deployment.
2. Decide who holds the admin key (a multisignature account). The web server must not hold it.
3. The step that records a completed Pi payment: by hand from the admin panel first, checked against the chain afterwards.
