# Industry scope, Team tab, Billing page (sub-project D)

**Date:** 2026-11-29
**Status:** design delegated to Claude on 2026-11-29; the user's go-ahead on the C–F decisions is
recorded when they hand over `docs/superpowers/HANDOFF-hydrogen.md`
**Branch:** `feat/fashion-client-journey`

## What the code does today (confirmed 2026-11-29)

1. **Pharma webhook events for everyone.** `WEBHOOK_EVENT_TYPES` (`frontend/src/api/webhooks.ts`)
   and `WebhookEventType` list `pharma_batch.released` / `pharma_batch.recalled`; the Webhooks
   page offers them to every workspace and the API accepts them from any workspace.
2. **"Batch expiry warnings" for everyone.** Settings → Notifications shows the toggle to a
   fashion workspace (browser-only preferences).
3. **Agriculture examples for everyone.** The Focus Profile card's description reads "A rice mill
   might track “rice, paddy, basmati”; a farm-supply store “fertilizer, seed, pesticide”", and its
   category placeholder is "e.g. grain, milled".
4. **No Team tab.** Settings has Profile, Workspace, Industry, Network and Notifications.
   Invites can only be made in onboarding Step 4, which copies the one-time link to the
   clipboard silently (`navigator.clipboard?.writeText(url).catch(() => {})`); if the copy fails
   the link is lost, because the token is shown only once.
5. **Usage meters read 0.**
   - `UsageMeteringMiddleware._FREE_PATHS` contains `"/"` and is also checked with
     `startswith`, so every path is free and no `api_request` event is ever recorded.
   - `active_sku` and `user_seat` are summed from usage events that nothing writes.
   - `forecast_row`, `training_minute` and `signal_ingest` are never recorded anywhere; only
     the LLM token meters are.
   - No code charges overage: quotas and rates are display-only (no revenue effect from
     fixing the meters).
6. **A ₹500 "Test Standard Checkout" box on Billing, for every workspace.** It creates a real
   Razorpay order through `POST /billing/create-order` (also mounted at `/api/create-order`)
   for an amount the browser chooses, with no product or entitlement behind it.

## Decisions (made for the user under delegation)

- **D-D1 — Industry-only features appear only in that industry.** Pharma batch events and the
  batch-expiry toggle are pharma-only; the API refuses pharma events for other workspaces.
- **D-D2 — Settings gets a Team tab** (members, seats, pending invites, invite form). After an
  invite is created, the link is shown in a read-only field with a Copy button and the note
  "This link is shown once. Send it to {email}." — in the Team tab and in onboarding Step 4.
- **D-D3 — Meters show only what is measured.** `active_sku` and `user_seat` are live counts;
  `api_request` and the LLM meters are counted events; `forecast_row`, `training_minute` and
  `signal_ingest` read "Not measured yet" instead of 0.
- **D-D4 — The ₹500 test box is removed;** the one-off order endpoints answer 404 in production
  and need owner/admin elsewhere.
- **D-D5 — Coordination:** the admin-console branch's M1 also fixes the `_FREE_PATHS` bug. D's
  fix is the minimal one (exact match for `/`); whichever branch merges second keeps one fix.

## Design

### 1. Industry-scoped webhook events and notifications

- Backend: `events_for_industry(industry: str) -> set[str]` in `app/models/webhook.py`
  (everything except `pharma_batch.*` unless pharma). Create and update validate against it
  using `request.state.industry_code`; others → 422 "Not available for this workspace: …".
- Frontend: `eventTypesFor(industry)` in `api/webhooks.ts`; the Webhooks page and "Select all"
  use it. Notifications tab hides "Batch expiry warnings" unless pharma.

### 2. Industry-specific Focus Profile examples

Description becomes "Scope forecasts and trend signals to what your business sells. For example,
{examples}." with examples per industry: fashion "kurta, linen, festive wear"; electronics
"smartphone, earbuds, chargers"; pharma "paracetamol, insulin, antibiotics"; agrocenter "rice,
paddy, fertilizer"; hardware "drill, PVC pipe, cement". The keyword and category placeholders
use the same list.

### 3. Team tab

- Backend: `GET /invites/members` → `{members: [{id, full_name, email, role, is_active,
  last_login_at}]}` (any member may read; RLS-scoped).
- Frontend `TeamPanel`: seats line "{used} of {total} seats used"; members table; pending invites
  with Revoke (owner/admin); invite form (owner/admin) with email + role; after creation the
  `InviteLinkNotice` (read-only input, Copy link button, "Copied" status, the once-only note).
  Viewers and analysts see the lists without the form or Revoke.
- Settings gains tab `team` ("Team", `Users` icon) after Workspace.
- Onboarding Step 4 shows the same `InviteLinkNotice` instead of the silent clipboard write.

### 4. Usage meters that tell the truth

- Middleware: `/` is free only as an exact path; the other free entries stay prefix matches.
- `GET /billing/usage`: per meter `{used, limit, pct, measured}`; `active_sku` = active SKUs of the
  workspace's industry now; `user_seat` = active users now; `forecast_row`, `training_minute`,
  `signal_ingest` → `measured: false`, `used: null`.
- Billing page: unmeasured meters show "—" with the hint "Not measured yet".

### 5. Billing page without the test box

Remove the "Standard Web Checkout" card and `RazorpayCheckoutButton` (only used there) and the
`createOrder`/`verifyPayment` client calls. Backend `create_order`/`verify_payment` raise 404 when
`settings.is_production`, and require owner/admin otherwise.

## Error handling

Webhook pharma events from a non-pharma workspace → 422. Members load failure → inline "Couldn't
load the team." with Retry. Clipboard failure → "Copy failed — select the link and copy it."
Usage load failure → existing retry.

## Security and tenancy

Members list is tenant-scoped by RLS and returns no password data. Invite creation and revoke
stay owner/admin. The order endpoints stop being reachable in production.

## Testing

Backend: industry event validation (create, update); members endpoint shape and isolation;
metering records `/api/v1/...` and skips `/health`, `/`; usage gauges and `measured`; order
endpoints 404 in production and 403 for viewers. Frontend: Webhooks list per industry;
Notifications toggle per industry; Focus Profile copy per industry; Team tab (lists, form,
link notice, role gating); Step 4 notice; Billing unmeasured meters and no test box. Live QA.

## Out of scope

Email delivery of invites; changing roles or removing members; real overage billing.
