# First-run access and trial (sub-project B)

**Date:** 2026-11-29
**Status:** design approved in chat 2026-11-29 (with decisions D1–D4 below); this document awaits review
**Branch:** `feat/fashion-client-journey` (worktree `.claude/worktrees/fashion-journey`,
cut from `upgrade/2026-11-18-models` at `7f0b10a`)

## Where this comes from

The Atelier Kora walkthrough (a first-time Apparel & Fashion client) produced a stumble
report split into six sub-projects, done in order, each with its own spec → plan → TDD
build. A (catalog styles, costs, editing) is done. This is B.

| | Sub-project |
|---|---|
| A | Catalog: styles, costs and editing (done) |
| **B** | **First-run access and trial** (this document) |
| C | One set of planning settings |
| D | Industry scope, Team tab, Billing page |
| E | Fashion scenario levers on Hybrid forecasting |
| F | UI polish |

B covers the first ten minutes: getting in (or asking to), joining a team from an invite,
recovering a password, and starting the free trial that unlocks the first forecast.

## What the code does today (confirmed)

1. **No path for a prospect.** `/login` ends with "Access is by invitation. Contact your
   SANKET administrator for an account." No public signup is approved policy
   (`docs/superpowers/plans/2026-10-26-direct-app-access.md`,
   `frontend/src/pages/DirectAccess.test.tsx`) and stays.
2. **The lead endpoint has never worked.** `POST /api/v1/demo-requests`
   (`backend/app/routers/demo_request.py`) is not in `TenantContextMiddleware._PUBLIC_PATHS`,
   so a visitor without a bearer gets 401. Its table `demo_requests` does not exist: the
   model `app/models/demo_request.py` has no migration, and `to_regclass('public.demo_requests')`
   is NULL in both `sanket_fashion_qa` and the main dev DB. The landing page's demo form
   (`LandingPage.tsx` `submitDemo`) has therefore always failed. The handler also logs the
   lead's email address and echoes the whole row back to an anonymous caller.
3. **Workspace field has no help.** In local (non-Firebase) mode `/login` asks for a
   "Workspace" with placeholder `acme-co` and nothing else. Firebase mode has no such field.
4. **Login ignores the invite hand-off.** `AcceptInvite.tsx` navigates to `/login` with
   `state: { email, tenantSlug }`; `Login.tsx` types `location.state` as `{ from?: string }`
   and never reads the rest.
5. **Accept-invite shows nothing about the workspace.** There is no preview endpoint. The
   page says "Join your team" with no workspace, industry, role or inviter.
   `POST /auth/accept-invite` resolves the tenant with
   `db.lookup_tenant("invite", sha256(token))` and returns one 404 shape for unknown, used,
   revoked and expired links. Neither endpoint counts failed attempts.
6. **Forgot password shows a developer error locally.** `ForgotPassword.tsx` throws
   "Password reset requires Firebase authentication." when Firebase is off. dev-login is
   404 in production and production always runs Firebase, so this only affects local
   copies. The Firebase branch also prints raw Firebase error messages.
7. **Step 5 calls a paywall an outage.** `/forecasts/ml-health` is on the gated forecasts
   router, so an unsubscribed workspace gets 402. `StepBaseline.tsx` treats any health
   error as "Forecast engine unavailable" and disables "Generate baseline". Nothing in the
   frontend handles 402. The 402 itself is correct policy
   (`app/core/entitlement.py`: "you can set up and put data in, you cannot get anything out").
8. **The trial 503s.** The paywall's "14-Day Free Trial" card and "Select Growth" both call
   `POST /billing/subscription` with `growth_monthly`. `start_subscription` refuses a priced
   plan without `razorpay_plan_id` (`BillingNotConfiguredError` → 503). Every plan row in
   `sanket_fashion_qa` has a NULL `razorpay_plan_id`. Where Razorpay *is* configured, any
   first subscription gets `plan.trial_days` (14) as a Razorpay future start, which needs a
   card mandate — while the Growth card promises "immediately with standard billing".
9. **A trial could never convert, in three places.**
   - `_live()` counts `trialing`, so with a trial in place `start_subscription` returns the
     trial (same plan) or raises `PlanChangeNotSupportedError` (different plan).
   - A Razorpay subscription is created `incomplete`, which is outside the
     `uq_subscriptions_one_live_per_tenant` partial index (0017: `trialing, active,
     past_due`), so it can sit beside a trial during checkout. The collision happens at
     activation: `verify_and_activate` sets `active`, and the webhook maps Razorpay
     `authenticated` → `trialing` and `active` → `active`. Either would leave two live rows.
   - `GET /billing/subscription` returns the newest row by `created_at`. An abandoned
     checkout's `incomplete` row hides a still-running trial, and `SubscriptionGate` locks a
     workspace the server still entitles. `/billing/usage` reads the same newest row.
10. **The Billing page blocks a trial user from paying.** `Billing.tsx` disables every plan
    button whenever `sub !== null` ("Cancel current plan to switch") and marks the trial's
    plan as current.

## Goal

A prospect can ask for access from the sign-in page. An invitee sees which workspace they
are joining before they set a password, and lands on a sign-in form that is already filled
in. A local user who forgets a password is told what to do. An owner finishing setup starts
a free trial with one click and no card, builds their first forecast straight away, and
can pay for a plan at any point during or after the trial without losing access while they
decide.

## Decisions (approved 2026-11-29)

- **D1 — The free trial needs no card, in every environment, production included.** It
  never calls Razorpay. Today production would take a card mandate through a Razorpay
  future-start subscription.
- **D2 — Subscribing during the trial bills at checkout.** The trial ends when the paid
  subscription activates; unused free days are not carried over. (Carrying them needs
  Razorpay future-start subscriptions, authorised with a token charge that
  `verify_and_activate` rejects unless the webhook has already marked the row `trialing`.)
- **D3 — Paid plans never carry a Razorpay trial.** Buying a plan directly bills at
  checkout. The free trial is the only trial a workspace gets.
- **D4 — Migration `0048` on top of `0043`.** The admin-console branch owns 0044–0047.
  Whichever branch merges second changes one `down_revision` line.

## Design

### 1. Sign-in page (`/login`)

- **Footer** replaces the single "Access is by invitation…" line with two:
  - "Got an invitation? Open the link in your invite email to set your password."
  - "New to SANKET? **Request access**" — a link to `/request-access`.
  There is still no "Create account" control, and the word "invitation" stays, so
  `DirectAccess.test.tsx` keeps passing unchanged.
- **Workspace field (local mode only)** gets the hint "The short name in your invite, like
  atelier-kora." After a successful sign-in the slug is saved in `localStorage` under
  `sanket.lastWorkspace` (the slug only — nothing secret) and prefilled next time.
- **Arriving from an invite.** `location.state` becomes
  `{ from?, email?, tenantSlug?, workspaceName? }`. When `email` is present the page
  prefills email and workspace (state wins over the saved slug), focuses the password
  field, and shows a success notice (`role="status"`): "You've joined *{workspaceName}*. Sign
  in with the password you just set." Without `workspaceName` it says "your workspace".
- **Google account not provisioned** (404/403 on session): the message becomes "This Google
  account hasn't been invited to a workspace. Open your invite link, or request access
  below."

### 2. Request access (`/request-access`)

**Page.** A new public route using `AuthCard`, linked from `/login`.

- Fields: Full name, Work email, Company, Industry (select), "What do you want to plan?"
  (optional, multi-line). No tier picker — prospects don't know our tiers.
- Industry options come from the public `GET /industry/catalog` (the backend registry).
  If it fails to load, the select is replaced by "Couldn't load the industry list" with a
  Retry button; no hard-coded fallback list.
- Success replaces the form: "Request received. The SANKET team reviews each request and
  replies to **{email}**." plus "Back to sign in". No promise about timing.
- 429 shows "Too many requests from this network. Try again in a few minutes." 422 shows
  the field errors. Other failures: "We couldn't send your request. Please try again."

**Endpoint.** The existing `POST /api/v1/demo-requests`, repaired and shared with the
landing page.

- Added to `_PUBLIC_PATHS`. (Its router is already outside the paywall.)
- `DemoRequestCreate`: `name` 1–100, `email` EmailStr, `company` 1–100, `industry` must be
  an `IndustryCode` value, `tier` optional (≤ 50), `message` optional (≤ 2,000), `source`
  `Literal["landing_demo", "request_access"]` defaulting to `"landing_demo"` (so the landing
  page needs no change). Strings are stripped.
- Per-IP limit: 5 accepted requests per 15 minutes, using `app/core/login_attempt`
  (`is_locked_out` before, `record_failure` as the counter after) under key
  `demo_request:ip:{ip}`. Over the limit → 429 with `Retry-After`.
- The row is written with a Core `INSERT` whose values are all supplied by the app (id,
  `created_at`, `updated_at`), with no `RETURNING` — the app role cannot read the table
  (below).
- Response: `201 {"received": true}`. `DemoRequestOut` is deleted.
- Log line `demo_request.created` carries `lead_id` and `source`, not the email.

**Migration `0048_demo_requests`** (revision `"0048"`, `down_revision = "0043"`, docstring
notes D4):

- `CREATE TABLE demo_requests` with the model's columns plus `source text NOT NULL DEFAULT
  'landing_demo' CHECK (source IN ('landing_demo','request_access'))`; `tier` and `message`
  nullable; `created_at`/`updated_at` `timestamptz NOT NULL DEFAULT now()`.
- `ENABLE` and `FORCE ROW LEVEL SECURITY`; one policy `demo_requests_insert_only FOR INSERT
  TO sanket_app WITH CHECK (true)`; `GRANT INSERT ON demo_requests TO sanket_app`. No
  SELECT, UPDATE or DELETE grant: no workspace session can read leads.
- `downgrade()` drops the table.
- The model gains `source` and `tier` becomes nullable.

**Known gap (not in B).** Staff have no screen for these requests. Until the admin console
grows a Requests list they are read from the table by an operator.

### 3. Forgot password (`/forgot-password`)

- **Firebase mode:** the form is unchanged. Errors are mapped instead of printed raw:
  `auth/invalid-email` → "Enter a valid email address."; `auth/too-many-requests` → "Too
  many attempts. Try again later."; `auth/network-request-failed` → "Network error — please
  try again."; `auth/user-not-found` → the normal "Check your email" state (no account
  enumeration); anything else → "We couldn't send the reset email. Please try again."
- **Local mode:** no form. An information panel: heading "Reset your password", body "Reset
  links can't be sent from this copy of SANKET — it runs without email sign-in. Ask the
  person who runs it to set a new password for you." and "Back to sign in".

### 4. Accepting an invite (`/accept-invite?token=…`)

**Endpoint `POST /api/v1/auth/invite-preview`** (public; body `{ "token": str }`, 16–256 chars as for accept —
the token goes in the body, as for accept, so it isn't added to access logs a second time).

- Resolves exactly as accept does: `sha256(token)` → `db.lookup_tenant("invite", hash)` →
  tenant session → pending `Invite` with that hash (no row lock), not expired, workspace
  not suspended.
- Returns `InvitePreview`: `workspace_name` (tenant `display_name`), `industry` (code),
  `industry_label` (`INDUSTRY_REGISTRY[...].display_name`), `role`, `email`,
  `invited_by_name` (the inviter's `full_name`, or null), `expires_at`.
- Every failure — unknown, accepted, revoked, expired, suspended workspace — is
  `NotFoundError("Invite")`, identical to accept.
- **Shared attempt gate.** Preview and accept both check `is_locked_out` on
  `invite_attempt:ip:{ip}` with `IP_MAX_ATTEMPTS` (25 per 15 minutes, the sign-in IP
  threshold) before doing anything, and `record_failure` on that key whenever they answer
  "Invite not found". Locked → 429 "Too many attempts. Try again later." with `Retry-After`.
  Accept's conflict outcomes (account exists, no seats) are not counted: they are not
  token guesses.
- What it reveals: only what redeeming the link already returns to whoever holds it.

**Page.**

- Missing token: unchanged ("Invitation link incomplete").
- Loading: a short skeleton.
- Valid: heading "Join **{workspace_name}**"; a line "{industry_label} · you'll join as
  {Role}" (Owner, Admin, Analyst, Viewer); "Invited by {name}" when known; "Your account:
  {email}" shown read-only; "This invite expires on {date}". Then Full name, Password,
  Confirm password and "Join workspace". The old "Your industry and role are already set by
  your admin" sentence goes — the card now shows them.
- Invalid (404 from preview, or from accept if the link was used meanwhile): "This invite
  link isn't valid any more. It may have been used already or have expired. Ask your admin
  to send a new one." + "Go to sign in".
- Rate-limited (429): "Too many attempts from this network. Try again in {n} minutes."
  using `Retry-After`.
- Network or 5xx on preview: "We couldn't check this invite." with Retry.
- After a successful accept: navigate to `/login` with
  `{ email, tenantSlug, workspaceName }`.

### 5. A free trial without a card, that converts

**Backend — `app/services/billing/subscription_manager.py`**

- `FREE_TRIAL_PLAN_ID = "growth_monthly"`.
- `is_free_trial(sub)`: `status == trialing and razorpay_subscription_id is None`. The one
  definition everything else uses.
- `start_trial(session, *, tenant_id) -> Subscription`:
  - plan missing or `trial_days <= 0` → `BillingNotConfiguredError` (503 "Free trials are
    not available right now.");
  - `_trial_available` false (any prior subscription row) → `TrialAlreadyUsedError`;
  - otherwise adds `Subscription(plan_id=growth_monthly, status=trialing,
    current_period_start=now, current_period_end=now + trial_days,
    subscription_metadata={"kind": "free_trial"})`, flushes, queues the realtime event.
  - Never calls Razorpay (D1).
- `start_subscription`:
  - if the live row is a free trial it does not block — the paid subscription is created
    alongside it and the trial keeps running (so an abandoned checkout costs nothing);
    other live rows behave as today;
  - `trial_days` is always 0 when creating the Razorpay subscription (D3). The
    zero-price, no-Razorpay branch keeps creating `incomplete` rows for custom-billed plans.
- `_retire_free_trial(session, *, tenant_id, replaced_by)`: selects the tenant's free-trial
  rows other than `replaced_by` `FOR UPDATE`, sets `status=cancelled`, `cancelled_at=now`,
  metadata `ended_by="paid_subscription"`, `replaced_by=<id>`, and **flushes** — so the trial
  leaves the live set before the paid row enters it, in the same transaction.
- `verify_and_activate` calls it immediately before setting `active`.
- `handle_razorpay_event` computes the new status first; when that status is in
  `LIVE_STATUSES` it calls `_retire_free_trial` before assigning it. Order guard,
  termination handling and everything else are unchanged.
- `current_subscription(session, tenant_id)`: the newest row that grants access now
  (`ENTITLED_STATUSES` and `current_period_end > now`, by `current_period_end` desc), else
  the newest row by `created_at`.

**Backend — `app/routers/billing.py`**

- `POST /billing/trial` (`require_admin_db`): 201 with the subscription summary.
  `TrialAlreadyUsedError` → 409 "This workspace has already used its free trial.";
  `IntegrityError` → 409 (lost the live-slot race); `BillingNotConfiguredError` → 503.
  Audited as `billing.trial_started` (entity `subscription`, `new_value` with plan and end
  date). Realtime flushed after commit, as the other endpoints do.
- `GET /billing/subscription` and `GET /billing/usage` use `current_subscription`. The
  summary adds `is_free_trial`.

**Frontend**

- `api/billing.ts`: `startTrial()`; `SubscriptionSummary` gains `razorpay_subscription_id`
  and `is_free_trial`. A shared `FREE_TRIAL_DAYS = 14` constant replaces the literals.
- **Paywall trial card (`SubscriptionGate`):** one click calls `startTrial` — no billing-email
  step for something free. Copy: "14-day free trial", "No card needed. Choose a plan before
  it ends to keep going." (replacing "then ₹4,995/mo", which implied automatic billing).
  Analysts and viewers see the button disabled as "Ask your workspace owner". 409, 403 and
  5xx answers are toasted once by the API client's interceptor ("This workspace has already
  used its free trial." comes from the server), with no second local toast.
- **Step 5 (`StepBaseline`):** a 402 from the health check or from "Generate baseline" shows
  a trial panel instead of "Forecast engine unavailable":
  - owner/admin with no subscription history: "Your workspace is set up. Start your free
    14-day trial to build your first forecast. No card needed." + **Start free trial**. On
    success: toast "Your free trial has started.", invalidate `["forecasts","ml-health"]`
    and `["billing"]`; the health check reruns and "Generate baseline" enables;
  - the workspace has a subscription row but no access: an ended free trial says "Your
    free trial has ended. Choose a plan to build forecasts."; any other row (for example
    an abandoned checkout, which also uses up the one trial) says "Choose a plan to build
    forecasts." Both link to `/workspace/billing`;
  - analyst/viewer: "Ask your workspace owner to start the free trial."
  - A real engine outage (non-402 error, or a non-ok status) still reads "Forecast engine
    unavailable".
  - The step reads `GET /billing/subscription` (ungated) and the role from the auth store.
- **Billing page:**
  - Current subscription for a free trial: plan name + a "Free trial" badge + "{n} days left
    · ends {date}" (or "Ended {date}"); "Manage payment" and "Cancel at period end" are
    hidden — there is no mandate to manage and nothing to cancel.
  - Plans follow the server's rule exactly: a plan can be bought unless the current row is
    a live paid subscription (`active`, `past_due`, or `trialing` with a Razorpay id) —
    the only case `start_subscription` refuses. So on a free trial (running or ended), after
    an abandoned checkout, or after a cancelled plan, every plan is selectable and none is
    marked current; the card title is "Choose a plan". "Cancel current plan to switch"
    stays only for a live paid subscription. During a free trial the subscribe modal says
    "Billing starts today. Your free trial ends when this plan activates." (D2).
- The paywall's existing "Your 14-day free trial has expired" banner stays; its plan cards
  now work because the expired trial no longer blocks a paid subscription.

## Error handling

| Situation | Response | What the person sees |
|---|---|---|
| Lead rate limit | 429 + `Retry-After` | "Too many requests from this network…" |
| Lead invalid field | 422 | field errors |
| Invite unknown/used/expired/revoked/suspended | 404 `Invite not found` | "This invite link isn't valid any more…" |
| Invite attempts over threshold | 429 + `Retry-After` | "Too many attempts… Try again in {n} minutes." |
| Trial already used | 409 | "This workspace has already used its free trial." |
| Trial by analyst/viewer | 403 | "Only workspace owners and admins…" |
| Trial plan misconfigured | 503 | "Free trials are not available right now." |
| Paid plan while payments unconfigured | 503 (unchanged) | "Payments are temporarily unavailable…" |
| Step 5 forecast while unsubscribed | 402 (unchanged) | trial panel |

## Security and tenancy

- No RLS bypass. The lead insert runs in a tenant-less app session against a table whose
  only policy permits INSERT; the app role has no SELECT on it. Preview and accept use the
  existing `sanket_resolve_tenant` lookup and a tenant-scoped session.
- Preview returns one failure shape and shares a failure counter with accept, so it adds no
  probing surface; tokens are `secrets.token_urlsafe(32)`.
- Billing: the trial is owner/admin only, length comes from the plan, one per workspace
  (server-side), and the partial unique index still guarantees one live subscription —
  retirement flushes the trial out of the live set before a paid row enters it.
- No new PII in logs; the lead handler stops logging the email.

## Testing

**Backend (pytest, testcontainers Postgres; TDD per task).**

- `test_demo_requests.py` (new): anonymous POST → 201 `{received: true}` and a row exists
  (read back with the migration role); bad industry → 422; sixth request from one IP → 429;
  `source` stored; the app role cannot `SELECT` the table; the email is not logged.
- `test_accept_invite.py` (extend): preview of a valid invite returns workspace, industry
  label, role, email, inviter, expiry; unknown, accepted, revoked, expired and
  suspended-workspace tokens give byte-identical 404 bodies; failures from preview and
  accept share the counter and the 26th answers 429; conflicts are not counted.
- `test_billing.py` (extend), with the existing fake Razorpay client:
  - `POST /billing/trial` creates a `trialing` row ending in 14 days with no Razorpay call;
    a second call → 409; viewer → 403;
  - paid plan during the trial → Razorpay subscription created with `trial_days=0`, trial
    row untouched;
  - `verify_and_activate` retires the trial and activates the paid row in one transaction
    on real Postgres (index not violated);
  - webhook `subscription.authenticated` and `subscription.activated` retire the trial;
  - an expired free trial converts;
  - abandoned checkout: `GET /billing/subscription` still returns the trial with
    `is_free_trial: true`;
  - direct first purchase sends `trial_days=0` (D3).
- `test_entitlement.py`: a free trial entitles until its end and 402s after.
- Migration chain: `alembic upgrade head` (already exercised by the suite's fixture) and
  `downgrade` of 0048.

**Frontend (Vitest).**

- `Login.test.tsx`: request-access link; invite prefill + notice + password focus; saved
  workspace prefill and save on success; workspace hint in local mode.
- `RequestAccess.test.tsx` (new): catalog loads into the select; catalog failure shows
  Retry; success state; 429 copy.
- `ForgotPassword` test (new): local-mode panel; Firebase error mapping and the
  user-not-found → sent state.
- `AcceptInvite` test (new): loading, valid card, invalid, rate-limited, retry, navigation
  state.
- `StepBaseline.test.tsx`: 402 → trial CTA for owner; ended trial → Billing link; viewer
  copy; real outage copy unchanged; CTA success re-enables the button.
- `SubscriptionGate` / `Billing.test.tsx`: one-click trial; plans selectable on a free trial,
  after an abandoned checkout and after a cancelled plan, but not on a live paid plan;
  trial modal copy; hidden Manage/Cancel on a free trial.

**Verification before completion.** `npm run typecheck && npm run lint && npm test` in
`frontend/`; `uv run pytest` in `backend/`. Known pre-existing failure to carry:
`tests/test_repository_secret_policy.py` (tracked `backups/backend.env.before-timeout`).

## Live QA

Against `sanket_fashion_qa` only (after `alembic upgrade head` to 0048 with
`MIGRATION_DATABASE_URL`), the stack started from the worktree on ports 8020/8002/5180 and
proven by `/health` `git_sha` and `pg_stat_activity`, driven in the in-app Browser pane
(gstack `/browse` is not installed). Evidence in `docs/audit/2026-11-28-first-run-access/`.

1. `/login` → Request access → submit → row present with `source=request_access`.
2. Landing page demo form → row with `source=landing_demo`.
3. Owner creates an invite → `/accept-invite` shows the workspace card → join → `/login`
   prefilled with the notice → sign in.
4. `/forgot-password` shows the local-mode panel.
5. A fresh workspace with no subscription → onboarding Step 5 shows the trial panel →
   Start free trial → baseline generates.
6. Paywall and Billing page on a free trial: trial card used, plans selectable.
7. Paid conversion end to end needs the plans synced to the Razorpay **test** account
   (`scripts/sync_razorpay_plans.py` creates plans in that external account) — run only
   with the user's go-ahead. Without it, conversion is proven by the backend tests and the
   live check confirms the 503 copy.

## Out of scope

- Team & Invites tab in Settings and copy-invite-link in onboarding Step 4 (D).
- The Billing page's dev-only "Test Standard Checkout (₹500)" box and usage meters (D).
- Switching between paid plans (still "cancel first", as the server requires).
- A staff view of lead requests (admin console).
- Sending invites or lead notifications by email.
- Carrying unused trial days into a paid subscription (D2).
