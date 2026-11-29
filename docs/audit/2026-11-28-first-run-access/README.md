# Live QA — first-run access and trial (sub-project B)

**Date:** 2026-11-29
**Build:** `feat/fashion-client-journey` at `18808bb` (`/health` reported `git_sha: 18808bb-dirty` with untracked `docs/superpowers/HANDOFF-fashion-journey.md`)
**Spec / plan:** `docs/superpowers/specs/2026-11-28-first-run-access-trial-design.md`,
`docs/superpowers/plans/2026-11-28-first-run-access-trial.md`

## Set-up

- **Isolated database.** QA ran only against `sanket_fashion_qa`, upgraded from `0043` to `0048` using `MIGRATION_DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/sanket_fashion_qa` (`alembic_version` verified `0048`). `pg_stat_activity` for `sanket_app` confirmed connections to `sanket_fashion_qa` only.
- **Stack.** `cmd /c scripts\start-dev.bat --api-port 8020 --ml-port 8002 --web-port 5180 --no-open-browser` from `.claude/worktrees/fashion-journey`, stopped afterwards and confirmed no listeners remained on those ports.
- **Workspace.** Synthetic workspace `atelier-kora-trial-qa` (Apparel & Fashion, no initial subscription row) created with `app.services.workspace.create_tenant` and `app.core.security.hash_password` (owner `owner.atelier-kora-trial-qa@example.com`; generated credentials stored outside the repo and never printed).
- **Files.** Synthetic CSVs from `docs/audit/2026-11-28-fashion-catalog/fixtures/` were copied temporarily to untracked `frontend/public/__qa__/` for Step 2 upload and deleted after QA.
- **Browser.** In-app Browser pane (`browser` subagent).

## What was checked

| # | Check | Result |
|---|---|---|
| 1 | `/login` footer and Workspace hint | Showed `"Got an invitation? Open the link in your invite email to set your password."`, `"New to SANKET? Request access"`, and `"The short name in your invite, like atelier-kora."` (`01-login-footer.jpg`) |
| 2 | `/request-access` form & DB write | Industry select loaded all 5 verticals from `/industry/catalog`; submit showed `"Request received"` for `priya.qa@atelier-kora-example.com` + `"Back to sign in"` (`02-request-access-received.jpg`). DB row in `demo_requests`: `source=request_access`, `industry=fashion` |
| 3 | Landing page demo form (`/`) | `/` redirects to `/login` (`App.tsx` Direct Access; `LandingPage` is unrouted). Verified the landing payload without `source` via `POST /api/v1/demo-requests` (`received: True`); DB row stored with `source=landing_demo`, `industry=fashion` |
| 4 | Onboarding Steps 1–4 + Step 5 trial panel | Signed in cleanly; completed Industry, Data (`atelier-kora-catalog.csv`: 25/25 rows in 5 styles; `atelier-kora-sales.csv`: 1,303 rows), Planning calendar, and Team. Step 5 showed the trial panel (`"Start your free trial"`, `"No card needed."`) instead of `"Forecast engine unavailable"` (`03-step5-trial-panel.jpg`) |
| 5 | Start free trial + baseline run | Clicking `"Start free trial"` toasted `"Your free trial has started."`, enabled `"Generate baseline"`, and running it reached `"Baseline forecast ready"` (`04-step5-baseline-ready.jpg`). DB verified `subscriptions` row (`growth_monthly`, `trialing`, `razorpay_subscription_id=NULL`) + `audit_log` action `billing.trial_started`. Sign-out later prefilled Workspace `atelier-kora-trial-qa` on `/login` |
| 6 | Billing page on free trial | Showed Growth with badge `"Free trial"`, `"14 days left · ends 12/13/2026"`, no `"Manage payment"` or `"Cancel at period end"`, and `"Choose a plan"` with `"Subscribe"` enabled on all 5 plans (`05-billing-free-trial.jpg`) |
| 7 | Billing subscribe modal & unconfigured 503 | Choosing Growth showed `"Billing starts today. Your free trial ends when this plan activates."`; submitting returned HTTP 503 with honest toast `"Payments are temporarily unavailable. Please try again later."` (`06-billing-trial-modal-503.jpg`) |
| 8 | Invite preview, join & prefilled sign-in | Created invite via `POST /api/v1/invites` for `maya.qa@atelier-kora-example.com` (`analyst`). `/accept-invite?token=…` showed workspace, Apparel & Fashion, Analyst, inviter `"Kora Trial Owner"`, email, and expiry (`07-accept-invite-preview.jpg`). Joining landed on `/login` with workspace + email prefilled, password focused, and notice `"You've joined Atelier Kora Trial QA. Sign in with the password you just set."` (`08-login-invite-handoff.jpg`); sign-in succeeded as Analyst `"Maya QA"` |
| 9 | `/forgot-password` in local mode | Showed `"Reset your password"`, local-mode guidance copy, and `"Back to sign in"` with no email form (`09-forgot-password-local.jpg`) |

## Diff review against spec (Task 16)

Reviewed `git diff 12ecead..HEAD` (39 files changed) against sections 1–5, error table, security & tenancy (forced RLS on `demo_requests`, insert-only `sanket_app` privilege without `RETURNING`, no lead emails in logs, shared preview/accept IP rate limit, atomic free-trial retirement on live activation), and migration `0048` round-trip. All backend (`1771 passed`, 1 known pre-existing failure) and frontend (`159 passed / 957 tests`, `typecheck` clean, `lint` 0 errors / 5 pre-existing warnings) checks passed prior to live QA.

## What was not checked live

- **Razorpay test-plan sync & paid conversion (Check 7):** Not run without user permission because `scripts/sync_razorpay_plans.py` creates plans in the external Razorpay test account. Trial retirement on payment activation and webhook events is covered in `backend/tests/test_free_trial.py`, and live checkout confirmed the 503 copy.
- **Firebase password-reset error mapping & direct `SubscriptionGate` paywall view in browser:** Covered in unit/integration tests (`ForgotPassword.firebase.test.tsx`, `SubscriptionGate.test.tsx`) rather than live in local non-Firebase mode.
