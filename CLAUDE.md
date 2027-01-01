# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

RE Platform (RE-Global): a real-estate marketplace on Pi Network (buy, rent, invest, fractional shares, contracts, AI advisor). Next.js 15 App Router, React 19, TypeScript, Firebase, Stellar SDK, Tailwind 4, plus Soroban (Rust) contracts. Deployed on Vercel.

## Commands

pnpm only, Node 22.

```bash
pnpm install
cp .env.example .env.local
pnpm dev
pnpm typecheck                                  # tsc --noEmit
pnpm lint                                       # mostly warnings; the build ignores ESLint
pnpm test                                       # Vitest, all of tests/**/*.test.ts
pnpm test tests/payment-guard.test.ts           # one file
pnpm test tests/payment-guard.test.ts -t "name" # one case
pnpm build                                      # needs no secrets
```

Use pnpm 10, as CI does (`npx pnpm@10 …` if the global one is newer). pnpm 11 wants to reinstall a `node_modules` built by 10 before it runs a script.

Contracts (run inside `contracts/`):

```bash
cargo test --workspace --locked                 # unit tests + security lab
cargo clippy --workspace --all-targets --locked
cargo build --release --locked --target wasm32v1-none -p re-escrow -p re-shares -p re-deal -p re-project
```

From the root: `node scripts/audit-surface.mjs` regenerates `docs/AUDIT-SURFACE.md` (required after changing contract entry points, or a test fails), and `node scripts/lab-mutate.mjs [--list | --only id,id]` runs mutation testing.

## Architecture

**Two front ends in one app.**
- The public app is a single-page shell: `app/page.tsx` switches between `components/pages/*` with `currentPage` state. Components navigate by dispatching a `navigateToPage` window event, so a new screen is a new case there, not a new route. Separate routes under `app/` are mainly for shareable, SEO or verification pages.
- The admin panel is `app/admin` + `components/admin/*` + `app/api/admin/*`.

**`lib/` holds the logic.** Rules are usually pure modules (`x.ts`) so they can be unit tested, with Firestore and network code in `x-server.ts` or `x-store.ts` (marked `server-only`). Texts live in `x-i18n.ts` / `x-labels.ts`. `@/` is the repo root.

**Identity.** The client signs in with Pi; API routes verify the access token against `api.minepi.com/v2/me` (`lib/pi-auth.ts`, `lib/api-guard.ts`). `/api/auth/firebase-token` mints a Firebase custom token carrying the Pi username, which `firestore.rules` uses. There is also a web (non-Pi) sign-in path; `lib/user-path.ts` defines what Pi, web and guest users can do.

**Data.** Collections not listed in `firestore.rules` are denied to clients and reached only through API routes with the Admin SDK. Money and share state are never client-writable. `lib/firebase-admin.ts` initialises lazily; keep it that way (no secret reads at import time) so the build works without them.

**Payments.** `payments/approve` recomputes the amount on the server and holds the dates or shares; `payments/complete` runs after the chain payment; `contracts/sign` (or `market/settle` for share resale) signs the record and confirms. `lib/pi-payment-guard.ts` checks the payment belongs to the caller. Every step must be safe to repeat, and interrupted payments resume at the next sign-in. Refunds and payouts are recorded for an admin to pay by hand.

**Admin access.** PIN (optionally TOTP or passkey) gives a signed HTTP-only session cookie. `middleware.ts` only checks the signature; API routes must call `isAdminRequest` / `adminWho` (`lib/admin-guard.ts`), which also checks revocation and role and logs every write. `lib/admin-roles.ts` maps route prefixes to areas and denies by default: a new `/api/admin/*` route is owner-only until added there.

**Real money is gated.** `PLATFORM_MODE` caps the mode chosen in the admin, and anything missing or unreadable means `SANDBOX` (`docs/PLATFORM-MODE.md`). Real-money features also keep their own switches.

**Contracts.** `contracts/deal` is the version meant for deployment; `contracts/escrow` is the older reference, `shares` holds fractional ownership, `lab` runs the attack scenarios in `contracts/scenarios/*.json`, and `project` is a per-building register of units (`docs/CONTRACT-PROJECT.md`; not deployed, the app does not call it), and `ownership-registry` is outside the workspace. Read `docs/CONTRACT-DEAL-V2.md` before changing behaviour: the design is written first.

## Rules enforced by tests

Many tests read source files as text, so a refactor or rename can fail a test that never imports the code.

- Every API route needs a guard (admin, Pi sign-in, payment, cron secret or rate limit), or an entry with a reason in `PUBLIC_ON_PURPOSE` in `tests/api-guard-ratchet.test.ts`.
- User-facing text is in **seven languages** (`en ar fr es pt ur zh`; `ar` and `ur` are RTL). No new `language === 'ar' ? … : …` ternaries; use a labels file such as `lib/home-labels.ts`.
- Admin text is **Arabic and English** only, from a dictionary (`useLabels(...)`, `lib/admin-panels-i18n.ts`), with no Arabic literals in admin code. A new admin section or sub-tab must match `lib/admin-nav.ts`.
- Admin screens use the `useFeedback` dialog and notices, not `alert` / `confirm` / `prompt`.
- Format numbers, money and dates through `lib/format.ts` (0-9 digits in every language).
- Icon-only buttons need an accessible name.
- Ratchet limits (in `i18n-ratchet`, `admin-quality`) only go down; lower them when you improve something, never raise them.
- No keys or secrets in tracked files (`tests/no-secrets.test.ts`).

## Conventions

- Commits are titled `Phase N: <what changed>` with the next number, followed by a short plain-language explanation.
- `docs/OPERATIONS.md` (Arabic) is the operator's guide, including the Vercel environment variables. `docs/archive/` is outdated.
- `.rehearsal/` holds local testnet rehearsal state; do not print or commit it.
