# Remove Razorpay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** No code, config or schema in the product depends on Razorpay; trials start without a payment provider.

**Architecture:** `SubscriptionManager` loses its provider; priced plans start their trial or raise `ManualActivationRequiredError` (HTTP 409). Migration 0049 drops the three columns and rewrites the two functions that read them. The SPA drops checkout and shows a contact line instead.

**Tech Stack:** FastAPI, SQLAlchemy async, Alembic, PostgreSQL 16 RLS, React + Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-remove-razorpay-design.md`

## Global Constraints

- Never bypass RLS; migrations run with `MIGRATION_DATABASE_URL`.
- Old migrations and `backend/sql/*` are not edited.
- 409 detail: "Paid plans are switched on by our team for now. Email billing@sanket-supply.com to continue."
- Nothing is committed or pushed.

## Review Focus

1. A workspace mid-trial picks the same plan again: gets its existing trial back, not a 409.
2. Downgrade from 0049 to 0048 then upgrade again works (the round-trip test).
3. Leftover `RAZORPAY_*` variables in someone's env do not stop the app starting (`extra="ignore"`).
4. A browser returning with old `?razorpay_*` query params is not treated as anything.
5. `sanket_resolve_tenant('subscription', x)` returns NULL, not an error.

---

### Task 1: Billing without a payment provider (server)

**Files:** Modify `backend/app/services/billing/subscription_manager.py`, `__init__.py`, `backend/app/routers/billing.py`, `backend/app/config.py`, `backend/app/middleware/tenant_context.py`, `region_router.py`, `backend/app/core/entitlement.py`, `webhook_replay.py`, `management_reports.py`, `notifications/weekly.py`; delete `razorpay_client.py`, `backend/scripts/sync_razorpay_plans.py`; rewrite `backend/tests/test_billing.py`; update `test_published_secret_refusal.py`, `test_management_reports.py`.

**Interfaces — Produces:** `SubscriptionManager()` (no args); `ManualActivationRequiredError(Exception)` in `subscription_manager`; `Settings.app_origin` property (was `billing_callback_base`).

- [ ] RED: `test_priced_plan_starts_its_trial_without_a_payment_provider` (status trialing, period = plan.trial_days), `test_priced_plan_after_the_trial_needs_the_team` (raises `ManualActivationRequiredError`, no new row), `test_cancel_needs_no_payment_provider`, `test_no_razorpay_routes_remain` (no app route path contains `razorpay`, `create-order`, `verify-payment`, `/billing/portal`, `/billing/config`, `/billing/subscription/verify`), `test_settings_have_no_razorpay_options`, `test_start_a_paid_plan_after_trial_is_409`.
- [ ] Run: `uv run --frozen pytest tests/test_billing.py -q -p no:cacheprovider` — Expected: the new tests fail.
- [ ] GREEN: implement; keep the trial, duplicate, plan-switch, zero-cost and notification tests.
- [ ] Run the same — Expected: all pass.

### Task 2: Migration 0049 and the model

**Files:** Create `backend/alembic/versions/0049_drop_razorpay_columns.py`; modify `backend/app/models/billing.py`, `backend/tests/test_platform_read_functions.py`; add `backend/tests/test_no_razorpay_schema.py`.

- [ ] RED: `test_no_razorpay_columns_remain` (information_schema has no `razorpay%` column), `test_resolve_tenant_subscription_kind_is_gone` (returns NULL), platform signature without `razorpay_billed`.
- [ ] GREEN: 0049 upgrade drops the columns (the unique index goes with them), `CREATE OR REPLACE` `sanket_resolve_tenant`, drop and recreate `sanket_platform_subscriptions()` with owner, revoke and grant as 0047; revoke `razorpay_plan_id` from the reader grant. Downgrade restores all of it.
- [ ] Run the two test files and the migration round-trip test — Expected: pass.

### Task 3: App screens

**Files:** Delete `frontend/src/components/billing/RazorpayCheckoutButton.tsx`, `frontend/src/utils/razorpay.ts`; modify `frontend/src/api/billing.ts`, `SubscriptionGate.tsx`, `Billing.tsx`, `Billing.test.tsx`, `errors.test.ts`, `landing/connectors.ts`, `frontend/e2e/billing.spec.ts`, `industry-scope.spec.ts`.

- [ ] RED: Vitest — the gate shows the team-activation line when start returns 409; the Billing page renders no pay/upgrade/portal button; no `razorpay` request is made.
- [ ] GREEN, then `npx vitest run` and `npx tsc --noEmit` — Expected: pass.

### Task 4: Config, dependency and docs

- [ ] Remove `RAZORPAY_*` from `backend/.env`, the fashion worktree's `backend/.env`, `frontend/.env`, `frontend/.env.local`, `backend/.env.example`, `docker-compose.yml`.
- [ ] Remove `razorpay` from `backend/pyproject.toml`; `uv lock`.
- [ ] Update AGENTS.md, CLAUDE.md and the living docs (RUNBOOK, PRODUCTION_RELEASE_CHECKLIST, production-deployment, MULTI_REGION, SECURITY_AND_COMPLIANCE_REVIEW, the admin-console build prompt).
- [ ] `git grep -il razorpay` lists only kept files (old migrations, `backend/sql`, dated docs, report generators, the refusal fingerprints).

### Task 5: Verify

- [ ] Backend full suite, ruff, format, mypy, bandit; frontend Vitest, tsc, lint, build.
- [ ] Back up the dev database, apply 0049, restart the stack, check the subscription and Billing screens signed in.
