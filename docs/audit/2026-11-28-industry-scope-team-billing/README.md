# Live QA — industry scope, Team tab, Billing page (sub-project D)

**Date:** 2026-11-30
**Build:** `feat/fashion-client-journey` at `7368695` (`/health` reported `git_sha: 7368695-dirty` with untracked `docs/superpowers/HANDOFF-fashion-journey.md`)
**Spec / plan:** `docs/superpowers/specs/2026-11-28-industry-scope-team-billing-design.md`,
`docs/superpowers/plans/2026-11-28-industry-scope-team-billing.md`

## Set-up

- **Isolated database.** QA ran only against `sanket_fashion_qa` (Alembic revision `0048`). `pg_stat_activity` for `sanket_app` confirmed connections to `sanket_fashion_qa` only during the run and `0` connections afterwards.
- **Stack.** `cmd /c scripts\start-dev.bat --api-port 8020 --ml-port 8002 --web-port 5180 --no-open-browser` from `.claude/worktrees/fashion-journey`, stopped afterwards with no `LISTENING` sockets left on those ports.
- **Workspaces.**
  - `atelier-kora-qa` (`owner.atelier-kora-qa@example.com`, active `growth_monthly`, 26 active SKUs, legacy onboarding).
  - `atelier-kora-d-qa` (`owner.atelier-kora-d-qa@example.com`, fashion workspace created via `app.services.workspace.create_tenant` at `onboarding.status = "in_progress"`, `current_step = "team"` for Step 4 QA).
  - `atelier-kora-trial-qa` (`maya.qa@atelier-kora-example.com`, `analyst` role, for non-admin Team tab read-only verification).
  - Generated QA credentials stored outside the repo in scratch storage and never printed.
- **Browser.** In-app Browser pane (`browser` subagent).

## What was checked

| # | Check | Result |
|---|---|---|
| 1 | Billing initial usage & test box removal (`atelier-kora-qa`) | `/workspace/billing` showed `active sku` = `26` (`of 10,000`), `user seat` = `1` (`of 5`), `api request` = `17` (`No limit`), `forecast row` / `training minute` / `signal ingest` = `—` (`Not measured yet`), `llm input token` / `llm output token` = `0` (`No limit`). Neither `"Standard Web Checkout"` nor `"Test Standard Checkout"` appeared (`01-billing-initial-usage.png`). |
| 2 | Webhooks modal omits pharma events (`atelier-kora-qa`) | `/workspace/webhooks` → `New Endpoint` listed `forecast.run.started`, `forecast.run.completed`, `forecast.run.failed`, `signal.validated`, `subscription.updated`, `usage.quota_warning`, `usage.quota_exceeded`. Neither `pharma_batch.released` nor `pharma_batch.recalled` appeared (`02-webhooks-fashion-events.png`). |
| 3 | Notifications hides batch expiry toggle (`atelier-kora-qa`) | `/workspace/settings?tab=notifications` showed `Forecast ready` and `Shortage alerts`; `Batch expiry warnings` was absent (`03-settings-notifications.png`). |
| 4 | Focus Profile fashion examples (`atelier-kora-qa`) | `/workspace/settings?tab=industry` Focus Profile description read `"Scope forecasts and trend signals to what your business sells. For example, kurta, linen, festive wear."` with placeholders `"e.g. kurta, linen, festive wear — Enter to add"` and no `"rice, paddy, basmati"` / `"A rice mill might track"` (`04-settings-focus-profile.png`). |
| 5 | Settings → Team members, invites & visible copyable link (`atelier-kora-qa`) | `/workspace/settings?tab=team` showed `1 of 5 seats used` and `Ananya Rao (QA)` (`Owner`). Inviting `tara.qa@atelier-kora-example.com` (`Analyst`) updated seats to `2 of 5 seats used`, added the pending invite with `Revoke`, and displayed the read-only `Invite link` field (`/accept-invite?token=…`), `"This link is shown once. Send it to tara.qa@atelier-kora-example.com."`, and `Copy link` → status `"Copied"` (`05-settings-team-invite-link.png`). |
| 6 | Billing API-request meter growth (`atelier-kora-qa`) | After waiting 12 s past the 10 s flush interval and visiting `/workspace/products` then `/workspace/billing`, `api request` grew from `17` to `73` while `active sku` (`26`), `user seat` (`1`), and `"Not measured yet"` on the three unmeasured meters stayed accurate (`06-billing-after-requests.png`). |
| 7 | Onboarding Step 4 visible invite link (`atelier-kora-d-qa`) | `/onboarding` Step 4 (`Invite your team`) invited `rohan.qa@atelier-kora-example.com` (`Viewer`), updated seats to `2 / 5 seats used`, displayed the read-only `Invite link` field (`/accept-invite?token=…`) with `"This link is shown once. Send it to rohan.qa@atelier-kora-example.com."`, and `Copy link` → status `"Copied"` (`07-onboarding-step4-invite-link.png`). |
| 8 | Analyst role gating on Settings → Team (`atelier-kora-trial-qa`) | Signed in as `maya.qa@atelier-kora-example.com` (`Analyst`); `/workspace/settings?tab=team` showed `2 of 5 seats used`, both `Kora Trial Owner` and `Maya QA`, and `"No pending invitations."`, with neither `Send invite` nor `Revoke` buttons (`08-settings-team-analyst.png`). |

## Diff review against spec (Task 10)

Reviewed `git diff f50c997..7368695` (28 files changed across 9 commits) against sections 1–5, error handling, and security & tenancy:
- **§1 Industry-scoped webhook events & notifications:** `events_for_industry` and `_require_industry_events` in `backend/app/models/webhook.py` and `backend/app/routers/webhooks.py` (`test_webhook_industry_events.py`); `eventTypesFor`, `Webhooks.tsx`, and pharma-gated `Batch expiry warnings` in `Settings.tsx` (`industryScope.test.tsx`, `Webhooks.test.tsx`, `Settings.test.tsx`).
- **§2 Focus Profile examples:** `FOCUS_EXAMPLES` and industry-scoped description/placeholders in `FocusProfileCard.tsx` (`industryScope.test.tsx`, `FocusProfileCard.test.tsx`).
- **§3 Team tab & visible invite link:** `GET /api/v1/invites/members` with `MemberOut`/`MemberList` (`test_team_members.py`); `InviteLinkNotice.tsx` shared by `StepTeam.tsx` and `TeamPanel.tsx`, `invitesApi.members`, `Member`, and `Settings.tsx` Team tab (`InviteLinkNotice.test.tsx`, `TeamPanel.test.tsx`, `Settings.test.tsx`).
- **§4 Usage meters:** `is_free_path` exact match for `/` in `backend/app/middleware/usage_metering.py` (`test_usage_metering_paths.py`); live `active_sku`/`user_seat` counts and `measured: false` on `forecast_row`/`training_minute`/`signal_ingest` in `backend/app/routers/billing.py` (`test_usage_report.py`); `UsageSnapshot` and `MetricTile` `"—"` / `"Not measured yet"` in `api/billing.ts` and `Billing.tsx` (`Billing.test.tsx`).
- **§5 Billing test box removal:** `require_admin_db` and `settings.is_production` 404 guard on `create_order` and `verify_payment` in `backend/app/routers/billing.py` (`test_one_off_orders.py`); removed `"Standard Web Checkout"` card, `createOrder`/`verifyPayment`, and `RazorpayCheckoutButton.tsx` (`Billing.test.tsx`).
- **Plan adaptations:**
  - `backend/tests/test_one_off_orders.py` (commit `70cc81c`): Overrode `get_settings` via `app.dependency_overrides` instead of patching `type(settings).is_production` globally (which caused `FirebaseVerifier._decode` in `TenantContextMiddleware` to reject dev-login bearer tokens with 401), and parametrized the role test over both `viewer` and `analyst` across both `create-order` and `verify-payment` endpoints (since `TenantContextMiddleware` already blocks `viewer` writes before `require_admin_db` runs).
  - `frontend/src/pages/Webhooks.test.tsx` (commit `67e8eab`): Added `eventTypesFor` to the `@/api/webhooks` mock and set `industry: "fashion"` in `useAuthStore` in `beforeEach` so `CreateModal` works with `useWorkspaceIndustry()`.
  - `frontend/src/pages/Billing.test.tsx` (commit `7368695`): Added `measured: true` to the mocked `skus` and `seats` meters in `beforeEach` to match the updated `UsageSnapshot` contract.
- **Full suites before live QA:**
  - Backend `uv run pytest -q --tb=line`: `1812 passed`, `1 failed` (known pre-existing `tests/test_repository_secret_policy.py::test_operator_environment_backups_are_not_tracked`).
  - Frontend `npm run typecheck && npm run lint && npm test -- --reporter=dot`: `tsc` clean; `eslint` 0 errors, 7 warnings (5 pre-existing + `Forecasts.tsx` from C + `FocusProfileCard.tsx` `FOCUS_EXAMPLES` export); Vitest `165` test files / `979` tests passed.

## Observations outside D's plan scope

- `/onboarding` has no Sign out button (`Skip setup for now` routes to `/workspace`, where Sign Out is accessible).
- In the top bar, `"Search or jump to..."` + `Ctrl K` wraps onto two lines at narrow desktop widths (pre-existing shell layout; belongs to sub-project F).
