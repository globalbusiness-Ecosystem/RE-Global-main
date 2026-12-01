# Platform mode (Phase 292)

How real the platform is depends on two keys, and the lower one wins:

1. **The ceiling:** `PLATFORM_MODE` in Vercel (changing it needs a redeploy). It is the emergency lock. If it is `SANDBOX` (or missing or misspelled), nothing in the admin can open real money.
2. **The button:** Alerts, Launch readiness, "Operating mode" (owner only). It picks the mode up to the ceiling.

The button goes **down** with one click at any time (emergency stop). Going **up** needs all of: the ceiling allows it, the readiness list has no blocking item, the owner ticks the acknowledgement that counsel reviewed the legal questions, and types `REAL MONEY`. Every switch is saved as a numbered revision in `platform_mode_history` and in the admin activity log. If the saved choice cannot be read, the mode is `SANDBOX`. Staff roles cannot reach it.

A real mode still opens nothing by itself: each real-money step keeps its own switch (for example `DISTRIBUTIONS_ENABLED=1`).

| Mode | Meaning |
| --- | --- |
| `SANDBOX` | Test only. Nothing that pays real money may run. This is also the result when the variable is missing or misspelled. |
| `SOFT_LAUNCH` | A small, watched group of real users. |
| `LIVE` | Open to the public. |

The mode never switches a feature on by itself. It only allows a feature whose own switch is also on. Today the only feature that asks for it is paying distributions (Phase 290): it needs a mode other than `SANDBOX` and `DISTRIBUTIONS_ENABLED=1`.

The admin "Launch readiness" list shows the current mode. It is information only and does not block the launch.

## Not done yet

- The card sandbox (`CARD_SANDBOX_SECRET`), payments and refunds still have their own switches and do not read the mode.
- No banner tells users the platform is in test mode.

Do not set `SOFT_LAUNCH` or `LIVE` before counsel has answered the questions in docs/DISTRIBUTIONS.md and docs/CONTRACT-FRAMEWORK.md.
