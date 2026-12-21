# Platform admin console v2: plan index

**Spec:** `docs/superpowers/specs/2026-11-27-platform-admin-console-design.md`
**Supersedes:** `docs/superpowers/plans/2026-09-10-platform-admin-console.md`.
Do not execute that plan.

The spec spans eight milestones. Each later milestone builds on names and
behaviour that the earlier ones settle. So there is **one plan per milestone**,
and each produces working, tested software on its own. A milestone's plan is
written at the start of that milestone, against the code that exists by then,
using `superpowers:writing-plans`.

| Milestone | Plan file | Status |
|---|---|---|
| M0 baseline and M1 foundation | `2026-11-27-platform-admin-console-m0-m1.md` | Written 2026-11-28 |
| M2 read views, health, audit, support sessions, instrumentation | `2026-11-27-platform-admin-console-m2.md` | Done 21 Dec 2026, report `docs/audit/2026-11-27-platform-admin-console/m2.md`; live walk waits on the dev DB migration |
| M3 lifecycle, suspension, industry, users and invites | `…-m3.md` | After M2 |
| M4 subscriptions, revenue, usage | `…-m4.md` | After M3 |
| M5 onboarding, import on behalf, first forecast, error codes in writers, Jobs | `…-m5.md` | After M4 |
| M6 Models page and Forecasts & models tab | `…-m6.md` | After M5 |
| M7 isolation suite, E2E, reviews, docs, report | `…-m7.md` | After M6 |

**Every milestone plan starts with the same Global Constraints block as the
M0/M1 plan. It ends with:**

- backend `ruff check app`, `ruff format --check app`, `mypy app` and the full
  `pytest`;
- frontend `typecheck`, `lint`, `test` and `build`;
- the admin bundle check;
- pathspec commits as Baltej Goud;
- a push of `feat/platform-admin-console-v2`.
