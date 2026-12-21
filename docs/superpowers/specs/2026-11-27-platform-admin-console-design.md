# SANKET platform admin console, version 2

> **Update 2026-12-15: Razorpay removed.** See
> `docs/superpowers/specs/2026-12-15-remove-razorpay-design.md`. `razorpay_plan_id`,
> `razorpay_billed` and the subscription-id tenant lookup no longer exist (migration 0049).
> Read every Razorpay rule below as: a custom plan is one with `base_price_cents == 0`;
> MRR counts priced plans the team switched on; there is no payment provider to call.

**Date:** 2026-11-27 (sections approved in chat on 2026-11-28)
**Status:** Approved design. Written spec awaiting review.
**Author:** Claude Code, via `superpowers:brainstorming`
**Supersedes:** `docs/superpowers/specs/2026-09-10-platform-admin-console-design.md`.
The 10 Sep design and its plan stay in the repository as history. Do not
execute that plan.
**Branch:** `feat/platform-admin-console-v2`, cut from
`upgrade/2026-11-18-models` after the 19 Nov work lands (§15).

---

## 1. What this is

SANKET staff need one place to see every customer workspace: who the customers
are, what data they hold, what they do, how their forecasting models perform,
how many SKUs and users they have, what they pay, and whether the platform is
healthy. They also need the usual SaaS controls: create a customer, invite its
owner, assign a plan, import its history, run its first forecast, suspend it,
and retry a failed job.

Nothing like that exists. Release Admin (`/workspace/admin`, built 19 Nov) shows
one workspace to that workspace's own owner or admin. Prometheus counts one API
process and has no UI.

This design adds an internal console at `/admin`, backed by `/api/v1/admin`. It
keeps every customer boundary as strong as it is today.

### 1.1 What changed since 10 Sep

| Change | Consequence for this design |
|---|---|
| Migration 0040 makes `bypass_rls()` return false. `Database.session_no_rls()` no longer bypasses anything. | The 10 Sep "Approach A" (limited use of the bypass) is impossible. The cross-tenant read role, its upgrade path, is now the baseline (§5). |
| Cross-tenant access exists only through `SECURITY DEFINER` capability functions owned by NOLOGIN roles (`sanket_identity_lookup`), plus the `sanket_scheduler` login role with a startup probe. | The console copies that pattern exactly. |
| The migration head is `0043_model_release_admin`. | New migrations are 0044 to 0047 (§8). |
| React 19.3.1, Astryx Core and Neutral theme 0.7.14, StyleX. | The console uses Astryx components with SANKET tokens (§12). |
| Per-tenant model evidence exists: `model_release_state`, `model_release_jobs`, `model_release_commands`, `working_capital_audit_runs`. | The console shows model performance across customers (§10.3), not just job counts. |
| SMTP email exists when configured. | Owner invites are emailed when SMTP is set. Otherwise the response returns the link, labelled "not emailed". |
| `users.mfa_enabled` and `mfa_secret` exist, but nothing reads them. Firebase verification ignores second-factor claims. | No MFA mechanism exists today. The console adds the first one: Firebase TOTP (§4.4). |
| `create_tenant` sets the new tenant's id as its own RLS scope. Slug checks use `db.lookup_tenant("slug", …)`. | Creating a customer needs no cross-tenant session. |
| Today `UsageMeteringMiddleware` skips every path, because `"/"` is in `_FREE_PATHS` and the check is a prefix match. | No `api_request` event is ever recorded. That bug is fixed test-first under §11, and "API requests" shows "Not recorded yet" until events exist. |

## 2. Invariants

There are three boundaries, each with one mechanism. The console adds the third.

| Question | Mechanism | Change |
|---|---|---|
| Whose company data may this request read? | PostgreSQL RLS through `Database.session(tenant_id)` | None. Per-tenant admin work runs through it too. |
| Which product modules may this company use? | `tenants.industry`, `core/industry_scope.py` | None. Admins follow the same lock rule. |
| May this person operate the platform? | `platform_admins`, checked in the database on every admin request | New. |

1. **No customer reaches the console.** A customer identity of any role (owner,
   admin, analyst, viewer, api_service) in any workspace can never reach an
   admin endpoint. It can never be granted a platform role, even by a stray
   SQL write.
2. **Customer APIs do not widen.** Platform access never widens a customer API.
   Customer responses are unchanged, except for the deny-only suspension check
   (§7.2). Logic shared with the console is extracted from customer routers
   without changing their responses.
3. **One tenant per transaction.** Every per-tenant admin read or write runs as
   `sanket_app` in a session scoped by RLS to the tenant named in the URL.
   Cross-tenant access exists only for directory and aggregate functions, and
   only through one wrapper that requires a verified platform principal.
4. **No cross-tenant path returns row contents.** No cross-tenant function
   returns SKU or product names, sales rows, prices, file contents, free-text
   errors, `settings` blobs, tokens or secrets.
5. **Audit fails closed.** Every platform action is audited in the same
   transaction as the action. If the audit write fails, the action fails.
6. **Nothing is fabricated.** A metric the data cannot support shows as
   unavailable, with the reason. It is never estimated and never shown as
   zero.
7. **No privileged connections.** No impersonation, ever. No superuser
   connection in application code. No live Razorpay keys in the repository.

## 3. Decisions taken in brainstorming

| # | Question | Decision |
|---|---|---|
| D1 | Admin MFA mechanism | **Firebase Identity Platform TOTP.** The backend requires the verified token's `firebase.sign_in_second_factor`. SANKET stores no MFA secret. `users.mfa_secret` and `mfa_enabled` stay unused. |
| D2 | May platform admins promote or roll back models? | **No.** Promotion and rollback stay with the customer owner in Release Admin. The console may queue an evaluation and retry failed release jobs (`jobs:write`). |
| D3 | Which instrumentation is added? | **Both.** (a) Module adoption: a `module` dimension on the existing `api_request` usage event. (b) Fleet API latency and error rate: per-minute aggregates per API instance in a new table, kept 14 days. |
| D4 | How are internal and demo workspaces marked? | **`tenants.account_kind`** with the values `customer`, `operator`, `sandbox` and `internal`. Only the platform CLI changes it, and every change is audited. |
| D5 | How do errors appear across customers? | **A new `error_code` column** on `forecast_runs`, `hybrid_forecast_runs` and `integration_connections`, set by their writers from one fixed list. Free text is visible only inside a support session. |
| D6 | Cross-tenant read path | **A dedicated read role.** `sanket_platform_read` may only execute `sanket_platform_*` `SECURITY DEFINER` functions owned by NOLOGIN `sanket_platform_reader`. A test pins every function's output columns (§5). |

## 4. Identity and authorization

### 4.1 Operator workspace and workspace kinds

- **Migration 0044** adds the enum
  `tenant_account_kind AS ENUM ('customer','operator','sandbox','internal')`
  and the column `tenants.account_kind tenant_account_kind NOT NULL DEFAULT
  'customer'`.
- **At most one operator workspace.** `CREATE UNIQUE INDEX
  uq_tenants_single_operator ON tenants (account_kind) WHERE account_kind =
  'operator'`. This is the prompt's "`is_operator`, at most one" guarantee,
  carried by the same column as D4.
- **Backfill.** The slug `sandbox` becomes `sandbox`. Every other existing row
  stays `customer` until the CLI marks it `internal`.
- **The operator workspace** is created only by the CLI. Its slug comes from
  `PLATFORM_OPERATOR_TENANT_SLUG` (default `sanket-platform`). It is created
  with industry `fashion`, because the column is NOT NULL; the console ignores
  it. It has no subscription and no onboarding state.
  - It never appears in customer listings or metrics.
  - Every per-tenant admin endpoint refuses it with 404.
  - It cannot be suspended or archived from the console.
- **Signup can never create one.** Signup and `POST /admin/tenants` reject the
  operator slug as reserved. `create_tenant` never sets `account_kind`, so
  every workspace it creates is a `customer`.
- **Internal workspaces** are counted separately in metrics (§10.1). Admins may
  still open them. Only the CLI changes `account_kind` (§4.3).

### 4.2 Platform roles

```sql
CREATE TYPE platform_role AS ENUM ('support','admin','super_admin');
CREATE TABLE platform_admins (
  user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role       platform_role NOT NULL,
  is_active  boolean NOT NULL DEFAULT true,
  granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
```

- **Trigger `platform_admins_require_operator_user`.** It runs `BEFORE INSERT OR
  UPDATE`, with `SET search_path = pg_catalog, public, pg_temp`. It raises
  unless the user's tenant has `account_kind = 'operator'`.
- **The principal function re-checks the same thing on every request (§4.5).**
  Even a row inserted with the trigger disabled cannot authorize a customer
  identity.
- **RLS is ENABLE and FORCE, with no policy for `sanket_app`.** `sanket_app`
  gets no grants. Only `sanket_platform_writer` (SELECT, through a policy) and
  the migration credential can see the table.
- **Rows are deactivated, never deleted.** No role receives DELETE.

### 4.3 Bootstrap CLI

`backend/app/scripts/platform_admin.py` (run as `python -m
app.scripts.platform_admin`) is the only way to manage platform roles and
workspace kinds in this version. It connects with `MIGRATION_DATABASE_URL`, the
operator-held credential that already runs migrations. Granting a platform role
is an operator action at that trust level. No runtime role can write
`platform_admins`, and no API grants platform roles, so no request can escalate
itself.

| Command | Effect |
|---|---|
| `create-operator-workspace` | Creates the operator workspace if it is absent. Idempotent. |
| `grant --email E --role R` | Creates or updates the user in the operator workspace and upserts `platform_admins`. In dev mode it sets a password hash for dev-login. In Firebase mode it creates or links the Firebase user. |
| `deactivate --email E` | Sets `is_active = false`. |
| `mark-internal --slug S` / `mark-customer --slug S` | Changes `account_kind` between `customer` and `internal`. Refuses the operator workspace and the sandbox. |
| `list` | Prints platform admins: email, role, active flag, created time. |

Every command writes a `platform_audit_events` row in the same transaction. The
actor is `cli:<OS user>@<host>`, stored in `detail.cli_actor`, with
`actor_user_id` null.

### 4.4 MFA (D1)

- `core/firebase_auth._normalize` carries `firebase.sign_in_second_factor`
  (for example `"totp"`) into the normalized identity. `TenantContextMiddleware`
  copies it to `request.state.auth_second_factor`. Dev HS256 tokens never carry
  it.
- **`PLATFORM_ADMIN_REQUIRE_MFA`.** When unset it is on in production and off
  elsewhere. An explicit value overrides it, except in production, where
  `Settings` validation rejects `false` and startup aborts.
- **When MFA is required:**
  - `GET /admin/me` answers `200` with `mfa_required: true, mfa_satisfied:
    false`, so the console can route the operator to enrolment.
  - Every other admin endpoint returns 403 with
    `{"detail": "Multi-factor authentication is required"}`.
- **Enrolment and sign-in run through the Firebase JS SDK** (§12.5). They need a
  Firebase project with Identity Platform and TOTP enabled. Here they are
  verified with mocks, not live (§14).

### 4.5 Per-request authorization

The `/api/v1/admin` router carries one dependency, `require_platform_admin`,
attached once at `include_router`. Every route inherits it by construction.

1. `TenantContextMiddleware` has already verified the bearer. There is no token
   (401) or the token is invalid (401), exactly as for customer routes.
2. The dependency calls
   `sanket_platform_principal(request.state.user_id, request.state.tenant_id)`
   in a `sanket_app` session. It returns one row only when:
   - the `platform_admins` row exists and is active;
   - the user exists, is active, and belongs to that tenant;
   - that tenant's `account_kind = 'operator'` and its status is neither
     `suspended` nor `cancelled`.
3. **No row: 404** with the standard FastAPI not-found body. The console is
   never advertised. A best-effort `platform.access.denied` event is recorded
   in a separate transaction.
4. **MFA** is checked as in §4.4.
5. **Permission.** Each endpoint declares one permission through
   `require_permission("…")`. A missing permission returns 403
   `{"detail": "Your platform role does not allow this"}` and records a
   best-effort `denied` event.
6. The dependency builds `PlatformPrincipal(user_id, email, full_name, role,
   permissions, mfa_satisfied)`. Its constructor takes a module-private
   sentinel, so only the authorization dependency can create one.
7. **Rate limiting.** `POST`, `PUT`, `PATCH` and `DELETE` under `/api/v1/admin/`
   use the heavy bucket (`rate_limit_heavy_per_minute`, per user). Reads use
   the normal per-user bucket.
8. The admin router has **no paywall and no industry gate**. Admin routes never
   return 402.

An operator token used on a customer endpoint is just a user of an empty
workspace with no subscription, and the paywall applies to it as normal.

### 4.6 Permission matrix

| Permission | support | admin | super_admin |
|---|:-:|:-:|:-:|
| `platform:read`: every metadata and aggregate view | ✓ | ✓ | ✓ |
| `support:open`: open and end your own support sessions | ✓ | ✓ | ✓ |
| `tenants:write`: create, edit profile, suspend, reactivate, correct industry, mark operational | | ✓ | ✓ |
| `users:write`: invite, revoke invite, change role, enable or disable, revoke sessions | | ✓ | ✓ |
| `billing:write`: assign plan, cancel | | ✓ | ✓ |
| `data:write`: validate and import on a customer's behalf | | ✓ | ✓ |
| `jobs:write`: run a forecast, retry a failed run, queue a model evaluation, retry a release job | | ✓ | ✓ |
| `tenants:archive`: archive, unarchive | | | ✓ |
| `billing:contract`: activate an enterprise contract | | | ✓ |

No permission promotes or rolls back a model (D2).

## 5. Cross-tenant read path (D6)

### 5.1 Roles

| Role | Kind | Holds |
|---|---|---|
| `sanket_platform_reader` | `NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT` | Owns every read function (§5.3). Column-level SELECT grants (§5.2), and one `FOR SELECT TO sanket_platform_reader USING (true)` policy on each RLS table it reads. |
| `sanket_platform_writer` | `NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT` | Owns the writer functions (§6.1). SELECT on `platform_admins` and listed `users` and `tenants` columns. INSERT on `platform_audit_events`. SELECT, INSERT and UPDATE (`ended_at`, `ended_by`) on `support_access_sessions`. SELECT and DELETE on `platform_api_minute_metrics`. A policy for each of these. |
| `sanket_platform_read` | `LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT` | `USAGE` on schema `public` and `EXECUTE` on the §5.3 functions. Nothing else. The migration sets no password; operators set it, as for `sanket_scheduler`. |

`REVOKE ALL ON FUNCTION … FROM PUBLIC` applies to every new function. Each read
function is `LANGUAGE sql|plpgsql STABLE SECURITY DEFINER SET search_path =
pg_catalog, public SET row_security = on`, the same form as 0040.

`Database.assert_tenant_isolation_enforced` gains two checks. `sanket_app` must
not be a member of `sanket_platform_reader` or `sanket_platform_writer`, and must
not own any of their functions.

### 5.2 Reader column grants

These grants are given to `sanket_platform_reader` only. Nothing else gains
access.

| Table | Columns |
|---|---|
| `tenants` | `id, slug, display_name, account_kind, industry, status, tier, created_at, trial_ends_at, contract_ends_at, max_skus, max_users, settings` (functions read only `settings->'onboarding'->>'status'` and `->>'completed_at'`) |
| `users` | `id, tenant_id, email, full_name, role, is_active, last_login_at, created_at` |
| `invites` | `tenant_id, status, expires_at, created_at` |
| `skus` | `tenant_id, is_active` |
| `products` | `tenant_id` |
| `locations` | `tenant_id, is_active` |
| `historical_sales` | `tenant_id, sale_time` |
| `subscriptions` | `id, tenant_id, plan_id, status, current_period_start, current_period_end, cancel_at_period_end, cancelled_at, created_at, metadata` (functions read only `metadata->'contract'->>'reference'`) |
| `plans` | `id, display_name, base_price_cents, billing_interval, razorpay_plan_id` |
| `integration_connections` | `id, tenant_id, provider, status, last_sync_at, last_sync_status, error_code, status_changed_at, created_at` |
| `forecast_runs` | `id, tenant_id, status, created_at, started_at, completed_at, horizon_weeks, error_code, metrics` (functions read only `metrics->>'source'`, `->>'model'` and `->'model_lineage'->>'weights_revision'` / `'artifact_version'`) |
| `hybrid_forecast_runs` | `id, tenant_id, status, created_at, completed_at, horizon_weeks, error_code, trigger_source` |
| `model_release_state` | all columns |
| `model_release_jobs` | `id, tenant_id, industry, kind, status, created_at, updated_at, attempt, horizon_weeks, error_code, lease_expires_at, artifact_version, report` (functions read only the numeric and boolean report fields named in §5.3) |
| `usage_events` | `tenant_id, meter, quantity, occurred_at, metadata` (functions read only `metadata->>'module'`) |
| `audit_log` | `tenant_id, action, entity_type, occurred_at` |
| `external_signals` | `tenant_id, created_at` |
| `platform_audit_events` | all columns |
| `platform_api_minute_metrics` | all columns |

### 5.3 Read functions and their exact output columns

Every function except `sanket_platform_audit_events` excludes the operator
workspace in SQL. The tenant-level functions return `account_kind`, so the
service layer can separate customers from internal and sandbox workspaces.

| Function | Returns (exact columns) |
|---|---|
| `sanket_platform_tenants()` | `tenant_id uuid, slug text, display_name text, account_kind text, industry text, status text, tier text, created_at timestamptz, trial_ends_at timestamptz, contract_ends_at timestamptz, max_skus int, max_users int, onboarding_status text, onboarding_completed_at timestamptz` |
| `sanket_platform_tenant_stats()` | `tenant_id uuid, users_active int, users_total int, last_login_at timestamptz, pending_invites int, active_skus int, products int, active_locations int, sales_rows bigint, first_sale_at timestamptz, last_sale_at timestamptz, last_import_at timestamptz, integrations_connected int, integrations_in_error int` |
| `sanket_platform_subscriptions()` | `subscription_id uuid, tenant_id uuid, plan_id text, plan_name text, plan_price_cents int, billing_interval text, razorpay_billed boolean, status text, current_period_start timestamptz, current_period_end timestamptz, cancel_at_period_end boolean, cancelled_at timestamptz, created_at timestamptz, contract_reference text, is_current boolean` |
| `sanket_platform_users(p_query text, p_tenant uuid, p_role text, p_active boolean, p_limit int, p_offset int)` | `user_id uuid, tenant_id uuid, email text, full_name text, role text, is_active boolean, last_login_at timestamptz, created_at timestamptz, total bigint` |
| `sanket_platform_integrations()` | `connection_id uuid, tenant_id uuid, provider text, status text, last_sync_at timestamptz, last_sync_status text, error_code text, status_changed_at timestamptz, created_at timestamptz` |
| `sanket_platform_jobs(p_since timestamptz, p_limit int)` | `job_id uuid, tenant_id uuid, kind text` (`forecast`, `hybrid`, `model_train` or `model_evaluate`) `, status text, created_at timestamptz, started_at timestamptz, updated_at timestamptz, completed_at timestamptz, attempt int, horizon_weeks int, error_code text, trigger_source text, stale boolean` |
| `sanket_platform_models()` | `tenant_id uuid, industry text, active_version text, previous_version text, release_updated_at timestamptz, last_evaluated_at timestamptz, evaluated_kind text, cohort_size int, nominal_coverage numeric, coverage numeric, pinball numeric, promotable boolean, failed_requirements text[], last_forecast_at timestamptz, forecast_source text, checkpoint_revision text, served_artifact_version text` |
| `sanket_platform_usage()` | `tenant_id uuid, period_start timestamptz, api_requests numeric, api_first_recorded_at timestamptz, forecast_runs_30d int, hybrid_runs_30d int, imports_30d int, signal_rows_30d int` |
| `sanket_platform_module_usage(p_days int)` | `tenant_id uuid, module text, requests numeric, last_seen_at timestamptz` |
| `sanket_platform_search(p_query text)` | `kind text` (`tenant` or `user`) `, id uuid, tenant_id uuid, label text, secondary text` (tenant: display name and slug; user: email and full name). At most 20 rows. `p_query` needs at least 2 characters. |
| `sanket_platform_customer_actions(p_limit int)` | `tenant_id uuid, action text, entity_type text, occurred_at timestamptz` |
| `sanket_platform_audit_events(p_actor uuid, p_action text, p_tenant uuid, p_outcome text, p_from timestamptz, p_to timestamptz, p_limit int, p_offset int)` | every `platform_audit_events` column, plus `total bigint` |
| `sanket_platform_api_metrics(p_from timestamptz, p_to timestamptz)` | `minute timestamptz, route_group text, instances int, requests bigint, errors_4xx bigint, errors_5xx bigint, latency_buckets bigint[]` (summed across instances) |

Definitions used inside the functions:

- **`stale`**
  - A hybrid run is stale when it has been `pending` for more than 15 minutes,
    or `running` for more than 20.
  - A standard forecast run follows the same rule.
  - A release job is stale when it is `running` with
    `lease_expires_at <= now()`, or `queued` for more than 15 minutes.
- **`models`**
  - The evaluation is the newest `model_release_jobs` row with status
    `succeeded` and a non-null `report`.
  - `coverage` is `report->'calibrated'->>'coverage'`, `pinball` is
    `report->'calibrated'->>'pinball'`, and `cohort_size`, `nominal_coverage`
    and `promotable` are their top-level keys.
  - `failed_requirements` lists the `requirement` of each `report->'gate'`
    element whose `passed` is false.
  - The forecast is the newest `forecast_runs` row with status `completed`.
  - A contract test pins these keys to the release worker's report schema
    (`backend/ml/sanket_ml/training/release_evidence.py`, which builds the report the release worker stores).
- **`imports_30d` and `last_import_at`** count `audit_log` rows whose action is
  in (`integration.upload`, `import.confirmed`, `import.plan_confirmed`). These
  are the writers found on 2026-11-27. A test fails if a new `import.*` action
  appears without the list being updated.
- **`api_requests`** sums `quantity` of `meter = 'api_request'` since the
  current subscription's `current_period_start`, or since the start of the UTC
  month when the workspace has no subscription.
  `api_first_recorded_at` is the earliest such event ever, or null.

### 5.4 The one wrapper

`app/services/admin/platform_read.py` is the only module that touches the
platform engine. A test greps the code base to enforce that.

- `Database` gains `self._platform_engine`. It is created from
  `PLATFORM_DATABASE_URL` with pool size 2 and the same pgbouncer settings as
  the scheduler engine. It is `None` when unset.
- `platform_read.call(principal, function, **params)`:
  - requires a `PlatformPrincipal`;
  - opens `BEGIN READ ONLY`;
  - runs `SELECT * FROM public.<function>(…)` with bound parameters;
  - returns mappings;
  - caches results per process for 60 seconds, keyed on function and
    parameters, and returns `observed_at` with every result.
- **Startup probe.** This copies `worker_tenant_ids`:
  - The role must not be superuser or BYPASSRLS.
  - It must have no table privilege or column privilege on any RLS table in
    `public`.
  - It must not be a member of `sanket_app`, `sanket_identity_lookup`,
    `sanket_scheduler`, `sanket_platform_reader` or `sanket_platform_writer`.
  - It must hold EXECUTE on every §5.3 function.
- **When the probe fails, or the URL is unset:**

| Environment | Behaviour |
|---|---|
| Production | Startup aborts. The admin router is never mounted without a safe role. |
| Other environments | The router mounts. Cross-tenant views return 503 `{"detail": "Cross-customer views need PLATFORM_DATABASE_URL with a safe read-only role", "reason": …}`, and the console shows that as unavailable. Per-tenant views still work. |

### 5.5 Per-tenant path

Every `/admin/tenants/{tenant_id}/…` handler takes four steps.

1. Inside `db.session(str(tenant_id))`, as `sanket_app`, it reads
   `SELECT account_kind, status, industry FROM tenants WHERE id = :t`. Under
   RLS this returns the row only for that tenant, so no new grant is needed.
   If there is no row, or the kind is `operator`, the handler returns 404.
2. It does all its work in that same `db.session(str(tenant_id))`.
3. It resolves nested ids (users, invites, jobs, connections) inside that
   session. An id belonging to another tenant is 404.
4. For model views it builds Release Admin's `Scope(tenant_id, industry,
   actor=principal.user_id)` from the industry read in step 1, and calls
   `overview`, `list_models`, `list_jobs`, `lineage`, `list_audits` and
   `queue_job` unchanged.

**Creating a tenant** runs `db.lookup_tenant("slug", slug)` first; a match
returns 409. It then calls `create_tenant` in `db.session(new_id)`, exactly as
signup does.

## 6. Platform writes and support sessions

### 6.1 Writer functions

These are owned by `sanket_platform_writer`, and only `sanket_app` may execute
them. They run inside the caller's transaction.

| Function | Checks | Effect |
|---|---|---|
| `sanket_platform_principal(p_user uuid, p_tenant uuid)` → `user_id, email, full_name, platform_role, tenant_id` | §4.5 step 2 | none |
| `sanket_platform_record_event(p_actor uuid, p_action text, p_target_type text, p_target_id text, p_tenant uuid, p_outcome text, p_detail jsonb, p_ip inet, p_user_agent text, p_request_id text)` → `bigint` | If `p_outcome` is `success` or `failure`, the actor must be an active platform admin. If it is `denied`, any actor or null is allowed. `p_action` must match `^platform\.[a-z_.]+$`. | Inserts one row. `actor_email` and `actor_role` are read from the database, never taken from the caller. |
| `sanket_platform_open_support_session(p_actor uuid, p_tenant uuid, p_reason text, p_minutes int)` → `session_id, expires_at` | The actor is an active platform admin. The tenant exists and is not `operator`. Minutes are between 1 and 120. | Inserts the session. |
| `sanket_platform_end_support_session(p_actor uuid, p_session uuid)` → `ended_at` | The session is the actor's own, or the actor is `super_admin`. | Sets `ended_at` and `ended_by`. |
| `sanket_platform_support_session_active(p_actor uuid, p_tenant uuid)` → `session_id, reason, expires_at` | none | Returns the actor's unexpired, un-ended session for that tenant, if there is one. |
| `sanket_platform_prune_api_metrics(p_days int)` → `int` | `p_days` is between 1 and 90 | Deletes minute rows older than `p_days`. |

### 6.2 Support sessions

- **Opening one.** `POST /admin/tenants/{id}/support-sessions` takes `reason`
  (at least 10 characters) and `duration_minutes`. The default is 60, and the
  maximum is `PLATFORM_SUPPORT_SESSION_MAX_MINUTES`, which defaults to and is
  hard-capped at 120. The table's CHECK also enforces `expires_at <=
  created_at + interval '2 hours'`.
- **Gated endpoints** (🔒 in §9) need the caller's own active session for the
  tenant in the URL, checked on every request through
  `sanket_platform_support_session_active`. A session belonging to another
  operator, an expired one, or one for another tenant does not count.
- **Gated content:**
  - SKU and product lists;
  - sales rows;
  - import results with row detail;
  - data-quality findings with SKU codes;
  - forecast run detail and lineage;
  - CSV audit reports;
  - every free-text error (`forecast_runs.error_message`,
    `hybrid_forecast_runs.error`, `integration_connections.error_message`);
  - the tenant audit log's `old_value` and `new_value`.
- **Always visible** to platform roles: counts, dates, statuses, plan, limits,
  model evidence numbers and `error_code`.
- **Sessions unlock reads only.** Writes are governed by permissions, never by
  a support session.
- **Both logs record it.** Open and end each write `platform_audit_events` and
  the tenant's `audit_log`, in the same transaction. The customer sees
  `platform.support_session.opened` with the reason and the expiry.
- **The console** shows a **SUPPORT MODE** banner with the workspace name, a
  live countdown and an End session button. At expiry the banner turns into
  "Support session ended". The next gated request returns 403
  `{"detail": "A support session is required", "code": "support_session_required"}`
  and the panel offers the open form again.

## 7. Audit, lifecycle and suspension

### 7.1 Audit

```sql
CREATE TABLE platform_audit_events (
  id            bigserial PRIMARY KEY,
  occurred_at   timestamptz NOT NULL DEFAULT now(),
  actor_user_id uuid,
  actor_email   citext,
  actor_role    text,
  action        text NOT NULL CHECK (action ~ '^platform\.[a-z_.]+$'),
  target_type   text NOT NULL,
  target_id     text,
  tenant_id     uuid,
  outcome       text NOT NULL CHECK (outcome IN ('success','failure','denied')),
  detail        jsonb NOT NULL DEFAULT '{}',
  ip_address    inet,
  user_agent    text,
  request_id    text
);
```

- **Indexes:** `(occurred_at DESC)`, `(tenant_id, occurred_at DESC)`,
  `(actor_user_id, occurred_at DESC)`, `(action, occurred_at DESC)`.
- **Append-only.** The table has `no_update` and `no_delete` rules, FORCE RLS,
  and no grants to `sanket_app`. Inserts happen only through
  `sanket_platform_record_event`.
- **Writer.** `services/admin/audit.record_platform_event(session, principal,
  …)` calls the function in the caller's transaction and never swallows an
  error. For every mutation of a tenant, and every support-session open or end,
  it also calls the existing `services/audit.record(..., strict=True)` with:
  - `action`: the same `platform.*` name;
  - `user_id`: the operator;
  - `new_value`: `actor_email`, `actor_role`, `reason` and the action details.
- **Failed and denied attempts.** A failed action (409, 422 or 503 after
  authorization) is recorded with `outcome='failure'`, and a denied attempt
  with `'denied'`. Both are written best-effort in a separate transaction, so
  attempts stay visible without blocking the response.
- **What goes to the platform log only:** console sign-in (`POST
  /admin/session`), customer detail views, and searches.
- **Retention is indefinite**, matching `audit_log`. That is an open question
  for production (§16).

Action names:

- `platform.console.sign_in`, `platform.access.denied`, `platform.search`
- `platform.tenant.{create,update,view,suspend,reactivate,archive,unarchive,industry_correct,mark_operational}`
- `platform.tenant.kind_change` (CLI only)
- `platform.admin.{grant,deactivate}` (CLI only)
- `platform.invite.{create,revoke}`
- `platform.user.{role_change,disable,enable,revoke_sessions}`
- `platform.subscription.{assign,activate_contract,cancel}`
- `platform.data.{validate,import}`
- `platform.forecast.trigger`, `platform.job.retry`, `platform.model.evaluate`
- `platform.support_session.{open,end}`

### 7.2 Lifecycle and suspension

| Action | Transition | Permission | Input | Side effects |
|---|---|---|---|---|
| Suspend | `trial` or `active` → `suspended` | `tenants:write` | reason | Revoke every member's Firebase refresh tokens after commit, and clear the revocation cache |
| Reactivate | `suspended` → `active` | `tenants:write` | reason | none |
| Archive | any → `cancelled` | `tenants:archive` | reason, typed slug | Revoke tokens after commit |
| Unarchive | `cancelled` → `suspended` | `tenants:archive` | reason | Reactivate explicitly afterwards |

- These actions are refused (409) for `operator`, `sandbox` and `internal`
  workspaces.
- Suspension never touches the subscription or Razorpay.

**Enforcement is deny-only.** It can only refuse, never grant, so
`subscriptions` stays the sole entitlement authority.

- `core/entitlement.require_active_subscription` checks tenant status first and
  raises the existing `TenantSuspendedError` (402) for `suspended` or
  `cancelled`. The check runs before the subscription lookup and before the
  sandbox exemption.
- `/auth/session`, `/auth/dev-login`, `/auth/sandbox-session` and
  `/auth/accept-invite` refuse `cancelled` as they already refuse `suspended`
  (`routers/auth.py:194`, `:288`, `:374`, `:754`). Nothing sets `cancelled`
  today, so no existing tenant changes behaviour.

**Known limits.**

- Revocation reaches Firebase-mode sessions within the revocation cache TTL
  (60 s or less).
- Dev tokens cannot be revoked and last up to 60 minutes.
- Ungated setup routes (onboarding, planning, invites, billing, industry)
  remain reachable for that window.

### 7.3 Industry correction

Industry correction is allowed only while `_lock_reason` returns none. The lock
logic and the correction itself (DB update, member touch, claim sync,
revocation) move to `services/industry_correction.py`. The customer route keeps
its own dev-token re-mint for the caller, and its responses do not change. Once
the industry is locked, the console shows the lock reason and offers no action.

## 8. Migrations

All four are additive. Each `downgrade()` drops this database's functions,
policies, grants, columns and tables. Like 0040, it never drops cluster-wide
roles.

### 0044_platform_identity

1. Adds the enum `tenant_account_kind`, the column `tenants.account_kind`, the
   index `uq_tenants_single_operator`, and the `sandbox` backfill.
2. Adds the enum `platform_role`, the table `platform_admins`, and the trigger
   `platform_admins_require_operator_user`.
3. Adds the table `platform_audit_events` with its indexes and the `no_update`
   and `no_delete` rules.
4. Adds the table `support_access_sessions`:
   - `id uuid PK DEFAULT gen_random_uuid()`;
   - `tenant_id uuid NOT NULL REFERENCES tenants ON DELETE CASCADE`;
   - `admin_user_id uuid NOT NULL REFERENCES users`;
   - `reason text NOT NULL CHECK (char_length(reason) >= 10)`;
   - `created_at timestamptz NOT NULL DEFAULT now()`;
   - `expires_at timestamptz NOT NULL CHECK (expires_at > created_at AND
     expires_at <= created_at + interval '2 hours')`;
   - `ended_at timestamptz`;
   - `ended_by uuid`;
   - an index on `(tenant_id, admin_user_id, expires_at)`.
5. Sets ENABLE and FORCE RLS on all three platform tables, with no `sanket_app`
   policy and no `sanket_app` grants.
6. Creates `sanket_platform_reader`, `sanket_platform_writer` and
   `sanket_platform_read` if they are absent, then `ALTER`s them to the exact
   attributes in §5.1.
7. Adds the writer grants and policies, and the five writer functions from
   §6.1, excluding pruning. Grants EXECUTE to `sanket_app`.

*Order changed while planning (28 Nov):* the read functions reference the
`error_code`, `status_changed_at` and `trigger_source` columns and the minute
metrics table, so they come last. All four migrations land in M1.

### 0045_error_codes_and_job_provenance

1. Adds `error_code text CHECK (error_code ~ '^[a-z][a-z0-9_]{0,39}$')` on
   `forecast_runs`, `hybrid_forecast_runs` and `integration_connections`.
2. Adds `integration_connections.status_changed_at timestamptz NOT NULL DEFAULT
   now()`, plus a `BEFORE UPDATE` trigger that sets it when `status` changes.
   The backfill sets it to `updated_at`, and the migration documents that as
   the best available value for existing rows.
3. Adds `hybrid_forecast_runs.trigger_source text NOT NULL DEFAULT 'customer'
   CHECK (trigger_source IN ('customer','platform_admin','platform_retry'))`,
   `triggered_by uuid REFERENCES users ON DELETE SET NULL` and
   `retry_of uuid REFERENCES hybrid_forecast_runs ON DELETE SET NULL`.
4. Adds `invites.invitee_name text`, for display only. Acceptance still takes
   the name the invitee types.

### 0046_api_minute_metrics

1. Adds `platform_api_minute_metrics`:
   - `minute timestamptz NOT NULL`;
   - `instance_id text NOT NULL`;
   - `route_group text NOT NULL CHECK (route_group ~ '^[a-z0-9_-]{1,40}$')`;
   - `requests int NOT NULL`, `errors_4xx int NOT NULL`,
     `errors_5xx int NOT NULL`;
   - `latency_buckets int[] NOT NULL CHECK (cardinality(latency_buckets) = 9)`;
   - `PRIMARY KEY (minute, instance_id, route_group)`.
2. Grants `INSERT` only to `sanket_app`, with an RLS insert policy
   `WITH CHECK (true)` and no SELECT. Reader and writer policies are as in §5.
3. Adds `sanket_platform_prune_api_metrics`.

### 0047_platform_read_functions

1. Adds the reader column grants (§5.2) and `TO sanket_platform_reader` SELECT
   policies on every RLS table listed.
2. Adds the read functions (§5.3). Grants `EXECUTE` to `sanket_platform_read`.

**Error codes** live in one shared list, `app/core/error_codes.py`. They are
used by the forecast worker, the hybrid run, and the integration sync and
upload paths:

`timeout`, `ml_unavailable`, `ml_error`, `insufficient_data`, `invalid_input`,
`queue_unavailable`, `worker_interrupted`, `auth_failed`, `rate_limited`,
`provider_unavailable`, `provider_error`, `mapping_failed`, `internal_error`.

Writers map exception classes to codes. Anything unmapped becomes
`internal_error`. Rows written before 0045 show "code not recorded".

## 9. API under `/api/v1/admin`

🔒 means the route needs an active support session for that tenant (§6.2).

- **Pagination.** Lists take `page` and `page_size` (at most 100) and return
  `total`.
- **Idempotency.** Mutations accept `Idempotency-Key` through the existing
  middleware. The console sends one for create tenant, assign plan, import,
  run forecast, queue evaluation and retry.
- **Response models.** Every response is a Pydantic model in
  `app/schemas/admin.py`.
- **Errors.**

| Code | Meaning |
|---|---|
| 401 | Unauthenticated |
| 404 | Not an operator, missing, a nested id from another tenant, or the operator tenant |
| 403 | Permission, MFA or support session missing, each with a `code` |
| 409 | State conflict |
| 422 | Validation |
| 503 | A dependency is unconfigured or down |

| Area | Method and path | Permission |
|---|---|---|
| Session | `GET /me`: id, email, name, role, permissions, `mfa_required`, `mfa_satisfied`, `environment`, `git_sha` | platform role (MFA not required) |
| | `POST /session`: records console sign-in | `platform:read` |
| Overview | `GET /overview` (§10.1) | `platform:read` |
| | `GET /notifications` | `platform:read` |
| | `GET /search?q=` | `platform:read` |
| Customers | `GET /tenants?q&industry&status&plan&health&activity&kind&sort&page&page_size` | `platform:read` |
| | `GET /tenants/slug-available?slug=` | `platform:read` |
| | `POST /tenants` | `tenants:write` |
| | `GET /tenants/{id}` (overview tab; audited as a view) | `platform:read` |
| | `PATCH /tenants/{id}` (display name, profile, limits) | `tenants:write` |
| | `POST /tenants/{id}/suspend`, `/reactivate` | `tenants:write` |
| | `POST /tenants/{id}/archive`, `/unarchive` | `tenants:archive` |
| | `PUT /tenants/{id}/industry` (409 when locked) | `tenants:write` |
| Users | `GET /users?q&tenant&role&active` | `platform:read` |
| | `GET /tenants/{id}/users` (members and pending invites) | `platform:read` |
| | `POST /tenants/{id}/invites` (owner allowed; `delivery` is `emailed` or `not_emailed`, plus the link when not emailed) | `users:write` |
| | `DELETE /tenants/{id}/invites/{iid}` | `users:write` |
| | `PATCH /tenants/{id}/users/{uid}` (role, `is_active`; last-owner guard) | `users:write` |
| | `POST /tenants/{id}/users/{uid}/revoke-sessions` | `users:write` |
| Subscription | `GET /plans`, `GET /subscriptions?status&plan&q` | `platform:read` |
| | `GET /tenants/{id}/subscription` (current, history, entitlement) | `platform:read` |
| | `POST /tenants/{id}/subscription` (assign) | `billing:write` |
| | `POST /tenants/{id}/subscription/cancel` (`at_period_end` boolean, reason) | `billing:write` |
| | `POST /tenants/{id}/subscription/activate-contract` (end date, reference, reason) | `billing:contract` |
| Usage | `GET /usage?sort&near_limit`, `GET /usage/modules?days=30`, `GET /tenants/{id}/usage` | `platform:read` |
| Data | `GET /tenants/{id}/data` (coverage counts, dates, last import, data-quality score) | `platform:read` |
| | `GET /tenants/{id}/data/quality` 🔒, `GET /tenants/{id}/data/skus` 🔒, `GET /tenants/{id}/data/imports` 🔒 | `platform:read` |
| | `POST /tenants/{id}/imports/validate`, `POST /tenants/{id}/imports` | `data:write` |
| Integrations | `GET /integrations?status&provider`, `GET /tenants/{id}/integrations` | `platform:read` |
| | `GET /tenants/{id}/integrations/{cid}/error` 🔒 (free text) | `platform:read` |
| Jobs | `GET /jobs?tenant&kind&status&from&to` | `platform:read` |
| | `GET /tenants/{id}/jobs/{kind}/{jid}/error` 🔒 (free text) | `platform:read` |
| | `POST /tenants/{id}/forecasts` (`trigger_source=platform_admin`) | `jobs:write` |
| | `POST /tenants/{id}/jobs/{kind}/{jid}/retry` (failed hybrid run; failed or queued release job) | `jobs:write` |
| Models | `GET /models?sort` (fleet) | `platform:read` |
| | `GET /tenants/{id}/models` (Release Admin `overview` + `list_models`) | `platform:read` |
| | `GET /tenants/{id}/models/jobs` (`list_jobs`) | `platform:read` |
| | `GET /tenants/{id}/models/lineage` 🔒, `GET /tenants/{id}/models/audits` 🔒 | `platform:read` |
| | `POST /tenants/{id}/models/jobs` (`kind=evaluate` only, horizon, reason) | `jobs:write` |
| | `GET /tenants/{id}/accuracy` (`forecast_accuracy.compute_accuracy`, with window and sample size) | `platform:read` |
| Signals | `GET /tenants/{id}/signals` (counts by type and status, last arrival) | `platform:read` |
| Onboarding | `GET /onboarding` (queue), `GET /tenants/{id}/readiness` | `platform:read` |
| | `POST /tenants/{id}/onboarding/complete` | `tenants:write` |
| Support | `POST /tenants/{id}/support-sessions`, `GET /tenants/{id}/support-sessions/active`, `POST /support-sessions/{sid}/end` | `support:open` |
| Audit | `GET /audit?actor&action&tenant&outcome&from&to` | `platform:read` |
| | `GET /tenants/{id}/audit` (action, entity, user, time) and `GET /tenants/{id}/audit/{aid}` 🔒 (values) | `platform:read` |
| Metrics | `GET /metrics/api?window=1h\|24h\|7d` | `platform:read` |
| Health | `GET /health` | `platform:read` |

There are no promote or rollback routes (D2).

### 9.1 Shared code extracted from customer routers

The existing tests of each customer endpoint stay as the proof that its
behaviour does not change.

1. **`services/hybrid_forecast.enqueue_hybrid_run(…)`**, from
   `routers/hybrid_forecast.create_hybrid_run`. It gains `trigger_source`,
   `triggered_by` and `retry_of`.
2. **`services/invites.create_invite(…)`**, from `routers/invites`. The
   customer route still validates `InviteRole`, which excludes owner. The
   platform service may pass `owner`. When SMTP is configured, delivery goes
   through `services/notifications/email.py`.
3. **`services/industry_correction.py`** (§7.3).
4. **`core/entitlement.evaluate_entitlement(sub, now)`**: a pure predicate that
   the dependency and the console share. Also the deny-only status check
   (§7.2).
5. **`services/integrations/upload.ingest_upload(…)`**, from
   `routers/integrations_hub.upload_file`. Also a new dry-run
   `file_import.validate_rows(…)` that uses the same header map and row
   mappers. It reports rows received, rows it would accept, rows rejected by
   reason, in-file duplicates, and the first 50 errors.
6. **`SubscriptionManager.activate_manual_contract(…)`**, the only
   billing-engine addition. It is allowed only when:
   - the tenant's newest subscription is `incomplete`;
   - its plan has `base_price_cents == 0` and no `razorpay_plan_id`;
   - the end date is in the future and no more than 3 years out.

   It sets the subscription `active`, sets the period, and writes
   `metadata.contract = {reference, activated_by, activated_at}`.
   `PlanChangeNotSupportedError` stays. A plan change means cancel, then
   assign.
7. **`Database.scheduler_role_safe()`**: the `worker_tenant_ids` probe, split
   out so health can call it without listing tenants.

## 10. Metric definitions

### 10.1 Population and labelling

- **Customers** means `account_kind = 'customer'`. Internal and sandbox
  workspaces are counted on one separate line, for example "Not counted:
  3 internal, 1 sandbox". The operator workspace is never counted.
- **Labelling.** Each figure carries:
  - its unit;
  - its window, with day boundaries in UTC and labelled "UTC";
  - its `observed_at`;
  - its source in a disclosure, for example "From subscriptions, current
    period".
- **Sentence first.** Every Overview card leads with a plain sentence, for
  example "12 customers are active. 2 trials end this week." The figure comes
  next, then the detail behind a disclosure.

### 10.2 Overview

| Figure | Definition | Source |
|---|---|---|
| Customers, total | customer workspaces | `sanket_platform_tenants` |
| Active | `status IN ('trial','active')` and the current subscription is entitled (`active` or `trialing`, `current_period_end > now()`) | tenants and subscriptions |
| On trial | entitled through `trialing` | subscriptions |
| Suspended, archived | `status = 'suspended'`, `'cancelled'` | tenants |
| Sign-ups, last 30 days | count of `created_at` per UTC day, as a 30-bar chart. Days with no sign-ups are true zeros, because the column is complete. | tenants |
| Trials ending within 7 days | `trialing` and `current_period_end` within `now() + 7 days` | subscriptions |
| Past due | current subscription `status = 'past_due'` | subscriptions |
| MRR (INR) | Σ `plan_price_cents` over current subscriptions with `status = 'active'`, `current_period_end > now()`, `razorpay_billed` and price above 0. Monthly plans count in full; yearly plans count at ÷ 12. Labelled "Razorpay-billed plans". | subscriptions and plans |
| Manual contracts | listed by workspace with `contract_reference` and period end; not valued | subscriptions |
| Cancellations this month | `cancelled_at` within the current UTC month | subscriptions |
| Activity | each customer's `last_login_at` (latest across active users): within 7 days, within 30 days, dormant (over 30 days), or never (null) | tenant stats |
| Forecast runs today | `forecast_runs` and `hybrid_forecast_runs` with `created_at >= 00:00 UTC`, shown separately | jobs |
| Failed runs (24 h) | `status = 'failed'` and `completed_at` or `updated_at` within 24 h | jobs |
| Pending, stale jobs | non-terminal jobs; `stale` as in §5.3 | jobs |
| Models | promoted (`active_version` set); native Chronos‑2 (no active version and at least one completed forecast run); no forecast yet | models |
| Integrations in error | `status = 'error'`, oldest `status_changed_at` first | integrations |
| Health strip | §10.6 | health |
| Platform events | the last 20 `platform_audit_events` | audit |
| Customer actions | the last 20 `audit_log` rows across customers: action, entity type, workspace and time only | customer actions |

### 10.3 Customer list and health badge

- **Columns:**
  - name;
  - industry;
  - plan;
  - status;
  - health badge;
  - users against `max_users`;
  - active SKUs against `max_skus`;
  - last login;
  - last data arrival (`last_sale_at`);
  - last forecast;
  - model status (promoted, native or none).
- **Search** covers name, slug and id. **Filters:** industry, status, plan,
  health, activity and kind.
- **Health badge:**

| Badge | Conditions |
|---|---|
| **Red · Needs attention** | an integration is in error, a job failed in the last 24 h, or the account is past due |
| **Yellow · Check** | a job is stale, a limit is exceeded, or there is no entitled subscription |
| **Green · Healthy** | otherwise |

  Every badge pairs a word and an icon with its colour, and lists the reasons
  that caused it.

### 10.4 Fleet model row

There is one row per customer and industry.

- **Columns:**
  - model source (promoted or native Chronos‑2);
  - active version;
  - checkpoint revision;
  - last evaluation date;
  - sample size (`cohort_size`);
  - coverage against nominal, as "78 % against 80 %";
  - pinball loss;
  - gate result, with each failed requirement;
  - forecast freshness (age of the last completed run).
- **Sort order:**
  1. "No evidence yet" first.
  2. Then the largest `abs(coverage - nominal_coverage)`.
  3. Then the oldest `last_forecast_at`.
- **Recorded accuracy** from `forecast_accuracy`, with its window, appears in
  the customer tab, because it is computed per tenant.

### 10.5 Usage

These are per customer, and summed across customers on the Usage page.

- **Limits.** Active SKUs against `max_skus`, and active users against
  `max_users`. 80 % or more is "approaching" and 100 % or more is "over".
- **Activity counts:**
  - pending invites;
  - forecast runs and hybrid runs in 30 days;
  - imports in 30 days;
  - connected integrations;
  - tenant signal rows in 30 days;
  - sales-row volume.
- **API requests this period** come from `usage_events`. When
  `api_first_recorded_at` is null, the figure reads "Not recorded yet". When
  that date falls after the period start, it reads "Recorded since {date}".
- **Module adoption** is requests per module over 30 days, as a table of
  customer against module. A cell with no requests reads "Not used".
- **Storage bytes per tenant** are not measured and are not shown.

### 10.6 Health checks

Each component returns `status` (`ok`, `degraded`, `down` or
`not_configured`), `reason` (one line), `latency_ms` where measured, and
`checked_at`.

| Component | ok | degraded | down / not_configured |
|---|---|---|---|
| API | always: version, `git_sha`, environment | — | — |
| Database | reachable; migrations at head (`check_migration_version`); RLS enforced and runtime role safe (the `assert_tenant_isolation_enforced` probe in report mode) | latency above 500 ms, or migrations behind | unreachable, or RLS not enforced |
| Platform read role | probe passes (§5.4) | — | `not_configured` (URL unset) or `down` (probe fails) |
| Redis | ping succeeds | — | `not_configured` (in-process mode) or `down` |
| ML service | `GET /health` and `GET /ready` return 200 within 2 s each | `/health` passes but `/ready` fails | error or timeout |
| Forecast worker | `arq:queue:health-check` key present, queue depth 20 or less | queue above 20, or stale jobs | no heartbeat with Redis configured |
| Release worker | `sanket:release:health-check` present | queue above 20 | no heartbeat with Redis configured |
| Scheduler role | `scheduler_role_safe()` | — | `not_configured` or `down` |
| Integration leader lease | `sanket:leader:background-singletons` held | — | not held with Redis configured |
| SMTP | host and sender configured (no test send) | — | `not_configured` |
| MFA | enforced | not enforced outside production ("not applicable in development") | — |
| Fleet API | p95 and 5xx rate over the last 15 min from minute metrics | p95 above 2 s or 5xx above 2 % | no minute rows in 15 min |
| This API instance | Prometheus request and error counters from this process, labelled "this API instance" | — | metrics disabled |

## 11. Instrumentation (D3)

### 11.1 Module adoption

- **Fix first.** `UsageMeteringMiddleware` stops treating `"/"` as a prefix:
  exact-match free paths are kept apart from prefix free paths. A failing test
  comes first, showing that an authenticated `GET /api/v1/products` records
  nothing today.
- **Buffer by module.** The buffer key becomes `(tenant_id, module)`. Each
  flush writes one `api_request` event per key with `metadata = {"batched":
  true, "module": m}`.
- **The module map** lives in `app/core/modules.py`. It maps the mounted router
  prefix to a module name: `forecasts`, `buying_sheet`, `decisions`,
  `inventory`, `catalog`, `analytics`, `imports`, `integrations`,
  `data_quality`, `ai`, `notifications`, `release_admin`, `settings`, `other`.
  A test fails if a router mounted with the paywall has no entry.
- **Admin requests are not metered.** The operator workspace has no
  subscription, and its requests are platform work, not customer usage.

### 11.2 Fleet API latency and error rate

- **A new middleware** `ApiMinuteMetricsMiddleware` keeps in-memory counters per
  `(minute, route_group)`:
  - requests;
  - 4xx and 5xx responses;
  - latency buckets with upper bounds 25, 50, 100, 250, 500, 1000, 2500 and
    5000 ms, plus overflow.
- **Route group** is the first path segment after `/api/v1`, normalized to
  `^[a-z0-9_-]{1,40}$`. Anything else becomes `other`. There are no tenant ids,
  users or raw paths.
- **Flushing.** About 5 s after each minute closes, the middleware writes one
  row per group with `instance_id = hostname:pid`, as `sanket_app` without a
  tenant context. A failed flush is logged and dropped, so metrics never fail a
  request.
- **Pruning.** The leader loop calls
  `sanket_platform_prune_api_metrics(PLATFORM_API_METRICS_RETENTION_DAYS)`
  (default 14) once an hour.
- **p50 and p95** are interpolated from the merged buckets and labelled
  "estimated from latency buckets".

## 12. Frontend

### 12.1 Routing and guard

- **One lazy chunk.** `frontend/src/pages/admin/AdminApp.tsx` is mounted in
  `App.tsx` at `/admin/*`, outside the workspace `AppShell`, its nav and its
  paywall routes.
- **Routes:**
  - `/admin/login`, `/admin` (Overview);
  - `/admin/customers`, `/admin/customers/:id/:tab?`;
  - `/admin/onboarding`, `/admin/onboarding/new`,
    `/admin/customers/:id/onboarding`;
  - `/admin/users`, `/admin/subscriptions`, `/admin/usage`,
    `/admin/integrations`;
  - `/admin/jobs`, `/admin/models`, `/admin/health`, `/admin/audit`,
    `/admin/security`.
- **`AdminRoute`** decides what to render:

| Condition | Result |
|---|---|
| Not signed in | `/admin/login` |
| `GET /admin/me` returns 404 | The standard `NotFoundPage` |
| `mfa_satisfied: false` | `/admin/security` |
| Otherwise | The console |

  The backend is the boundary. The guard only decides what to render.
- **No customer nav entry.** The console never appears in the customer nav,
  breadcrumbs or quick actions. `config/navigation.ts` is not changed.

### 12.2 Shell

- **Left nav:** Overview, Customers, Onboarding, Users, Subscriptions, Usage,
  Integrations, Jobs, Models, System health, Audit log.
- **Top bar:**
  - global search (press `/` to focus; debounced 200 ms; tenants and users);
  - the notifications bell (`GET /admin/notifications`);
  - the operator's name and platform role;
  - sign out.
- **Permanent marker.** **INTERNAL · PLATFORM CONSOLE** and an environment
  badge (development, staging or production) appear on every page and do not
  scroll away.
- **Layout.** Astryx `Layout` with the `shell-side-nav` content layout, the
  same starting point as Release Admin.

### 12.3 Components and states

- **Astryx components:** `Layout`, `TabList`, `Table`, `Dialog`, `Badge`,
  `Card`, `MetadataList`, `Selector`, `Button`, `Text`, `Heading`, `Stack`,
  `Spinner`. Read each with `npm run astryx -- component <Name>` before use.
- **Shared token scope.** Release Admin's `workspaceTokens` mapping moves to
  `components/admin/AstryxScope.tsx`. Release Admin then imports it instead of
  keeping its own copy. The Astryx CSS loads only inside the admin and Release
  Admin chunks.
- **States.** Every view has loading, empty, error-with-retry and unavailable
  states, using `QueryBoundary`, `LoadingState`, `ErrorState` and
  `UnavailableState` from `components/ui/StateViews.tsx`. A 503 from the
  platform read path renders `UnavailableState` with the server's reason. A
  403 with `code: support_session_required` renders the support-session form.
- **Icons** come only from `components/ui/icons.tsx`. New symbols are added
  there.
- **Charts** use `components/charts/kit` and the DESIGN.md chart contract:
  - sign-ups as bars;
  - API p95 and 5xx rate as lines with units;
  - the takeaway before the plot.
- **Mutations.** Every mutation goes through a confirm dialog that states what
  will happen. Destructive actions (suspend, archive, disable user, cancel
  subscription, activate contract, revoke sessions) require a reason. Archive
  also requires the typed slug. Toasts quote the server's message.

### 12.4 Pages

| Page | Content |
|---|---|
| Overview | §10.2 cards, sentence first; the sign-ups chart; the health strip; the two feeds |
| Customers | Search, filters and the §10.3 table. Rows open the detail page. |
| Customer detail | Tabs: Overview, Users, Subscription, Usage, Data 🔒(contents), Integrations, Forecasts & models, Signals, Activity & audit, Settings. The SUPPORT MODE banner appears while a session is active. |
| Forecasts & models tab | Active and candidate versions; native or promoted; last evaluation date and sample size; coverage against nominal; pinball; gate result with failed reasons; fallback in use; recorded accuracy with window; jobs; lineage and CSV audits 🔒. Queue evaluation and retry under `jobs:write`. |
| Settings tab | Industry correction (only while unlocked, otherwise the lock reason); suspend, reactivate, archive and unarchive |
| Onboarding | The queue (customers not yet operational, with checklist progress) and the new-customer wizard (§12.6) |
| Users | Cross-customer directory: email, name, workspace, role, active, last login |
| Subscriptions | Current and history; trials; past due; manual contracts; cancellations |
| Usage | §10.5 across customers; module adoption matrix |
| Integrations | Every connection: status, last sync, error code. Errors older than 24 h come first. |
| Jobs | Forecast, hybrid and release jobs: progress, failures, codes, retry where eligible |
| Models | §10.4 fleet table |
| System health | §10.6 components |
| Audit log | Platform audit events, filtered by actor, action, workspace, outcome and dates |
| Security | Operator MFA enrolment and status |

### 12.5 MFA UI

- **Sign-in.** `/admin/login` uses the existing auth store. Dev mode posts the
  operator slug (`VITE_PLATFORM_TENANT_SLUG`, default `sanket-platform`).
  Firebase mode catches `auth/multi-factor-auth-required` and resolves it with
  a TOTP code (`TotpMultiFactorGenerator`). `Login.tsx` is not modified.
- **Enrolment.** `/admin/security` generates a TOTP secret through the Firebase
  SDK. It shows the secret, and the `otpauth://` URI as text, for manual entry,
  so no QR dependency is added. It confirms with a code and re-signs the
  operator in.
- **Verified with mocks** in Vitest and Playwright (§14).

### 12.6 Onboarding wizard

Each step persists on the server when submitted. The browser holds no progress
of its own. Each step shows its readiness from `onboarding_readiness`.

| # | Step | Behaviour |
|---|---|---|
| 1 | Create workspace | Name, slug (checked live), industry, region, timezone, SKU and seat limits, company profile in `settings.profile`. Calls `POST /tenants`. |
| 2 | Invite the owner | Name and email. The invite is emailed when SMTP is configured. Otherwise the step shows the link with a copy button, labelled **not emailed**. |
| 3 | Assign a plan | Assign a plan, or leave an enterprise contract incomplete for a super admin to activate. |
| 4 | Import history | CSV or XLSX on the customer's behalf. Dry run first (received, would accept, rejected by reason, duplicates), then "Import N rows" with the real result, then the data-quality summary. Connector sources show their status and "Customer connects this from Workspace → Integrations"; customer credentials never pass through SANKET staff. |
| 5 | First forecast | `POST /tenants/{id}/forecasts`; live status; error code and retry on failure |
| 6 | Mark operational | Enabled only when every blocking checklist item is done. It writes `settings.onboarding.status = 'complete'`, in the same shape the customer wizard writes, which locks the industry. |

**Checklist**, computed from rows and never stored:

| Item | Blocking? |
|---|---|
| Workspace exists | yes |
| Owner invited or active | yes |
| Owner signed in | no |
| Industry profile exists | yes |
| Entitled subscription | yes |
| Data source connected | yes |
| Sales rows > 0 (weeks covered shown; fewer than 12 weeks is a warning) | yes |
| First forecast completed | yes |

### 12.7 Fit and bundle

- **Widths.** Every page must fit 390, 768, 1280 and 1536 px. Tables scroll
  inside their own region, filters wrap, and below `lg` the nav becomes a
  drawer.
- **Bundle check.** `scripts/check-admin-chunk.mjs` reads the Vite manifest
  after `npm run build`. It fails if any `src/pages/admin/` or
  `src/components/admin/` module is in the customer entry chunk or its static
  imports. The report records the admin chunk's size.

## 13. Backend layout

```
app/core/platform_authz.py         PlatformRole, PERMISSIONS, PlatformPrincipal,
                                   require_platform_admin, require_permission,
                                   require_support_session, MFA evaluation
app/core/error_codes.py            the shared error-code list and exception mapping
app/core/modules.py                route prefix → module name
app/schemas/admin.py               every /admin request and response model
app/services/admin/
    platform_read.py               the only user of the platform engine
    audit.py                       record_platform_event + tenant mirror
    tenants.py                     list, detail, create, update, lifecycle
    users.py                       members, invites, roles, revocation
    billing.py                     assign, cancel, activate contract
    usage.py                       usage and module adoption
    data.py                        coverage, validate, import on behalf
    jobs.py                        unified jobs, run forecast, retry
    models.py                      fleet rows, Release Admin delegation, accuracy
    support.py                     support sessions
    health.py                      component checks
    notifications.py               computed notifications
    onboarding.py                  checklist, mark operational
app/middleware/api_minute_metrics.py
app/routers/admin/                 one module per area; __init__.py builds the
                                   router with require_platform_admin attached
app/scripts/platform_admin.py      bootstrap CLI (§4.3)
```

### 13.1 Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PLATFORM_OPERATOR_TENANT_SLUG` | `sanket-platform` | Operator workspace slug (reserved) |
| `PLATFORM_DATABASE_URL` | unset | `sanket_platform_read` connection. Required in production. |
| `PLATFORM_ADMIN_REQUIRE_MFA` | unset (on in production) | Requires a second factor on admin endpoints. Production rejects `false`. |
| `PLATFORM_SUPPORT_SESSION_MAX_MINUTES` | `120` (max 120) | Support session cap |
| `PLATFORM_API_METRICS_RETENTION_DAYS` | `14` (1 to 90) | Minute metrics retention |
| `VITE_PLATFORM_TENANT_SLUG` | `sanket-platform` | Frontend, dev-login only |

These are documented in `backend/.env.example`, the Kubernetes base config (a
`sanket-platform-db-url` secret, mirroring the scheduler secret), and a new
`docs/ADMIN_CONSOLE.md`. That file covers the boundaries, the roles, the
bootstrap runbook and MFA setup. `docs/ARCHITECTURE.md` and
`docs/OPERATIONS.md` gain pointers.

## 14. Testing and verification

The work follows strict TDD per AGENTS.md: a failing test first, then the code.
RLS is proved only through `app_role_db`, which connects as `sanket_app`, and
the platform role's own connection. The default `client` connects as a
superuser and proves nothing about RLS.

| Suite | Proves |
|---|---|
| `test_admin_route_guard.py` | Enumerates every `/api/v1/admin` route from the app. Without a token: 401. With owner, admin, analyst, viewer and api_service tokens: 404. A future unguarded route fails it. |
| `test_platform_authz.py` | Operator without a role, a deactivated role, an inactive user, or a suspended operator workspace: 404. `support` gets 403 on every write route (enumerated). `admin` gets 403 on super-admin routes. MFA required means 403 everywhere except `/me`. The trigger rejects a customer user. |
| `test_platform_roles.py` | The migration creates the three roles with the exact attributes. `sanket_platform_read` can execute only the §5.3 functions and cannot `SELECT` any table. The writer and reader roles cannot log in. `sanket_app` is a member of neither. |
| `test_platform_read_columns.py` | Each §5.3 function's output columns equal the spec's allowlist exactly. A seeded "canary" SKU name, price, `settings` secret and error text never appear in any function output. |
| `test_platform_startup_probe.py` | In production, an unsafe `PLATFORM_DATABASE_URL` aborts startup, for each of: superuser, BYPASSRLS, `sanket_app` member, direct table grant, missing function grant, unset URL. In development the router mounts and cross-tenant routes return 503. |
| `test_platform_tables_rls.py` | As `sanket_app`, the platform tables are invisible and unwritable from any tenant session. Audit UPDATE and DELETE are no-ops. A support session over 2 h is rejected by the database. |
| `test_admin_per_tenant_isolation.py` | Per-tenant reads see only the tenant in the URL. A nested id from tenant B under tenant A's URL is 404. The operator workspace is 404 everywhere. |
| `test_admin_support_sessions.py` | Gated routes return 403 without a session and 200 with one. Expired sessions, another operator's, and another tenant's all return 403. Open and end appear in both logs. |
| `test_admin_audit.py` | Every mutation writes both logs. A forced audit failure (the function made to raise) rolls back the action. Denied and failed attempts are recorded. |
| `test_admin_lifecycle.py` | Suspend, reactivate, archive and unarchive; the typed-slug rule; revocation after commit; a suspended tenant gets 402 on a gated route and on login. |
| `test_admin_users.py`, `test_admin_billing.py`, `test_admin_onboarding.py`, `test_admin_jobs.py`, `test_admin_models.py`, `test_admin_usage.py`, `test_admin_health.py` | Behaviour per §9 and §10, with a fake Razorpay client, a fake ARQ pool and a fake ML verifier where needed |
| `test_admin_secrets.py` | No admin response in the whole suite contains `password_hash`, `mfa_secret`, `firebase_uid`, `state`, `access_token_encrypted`, `token_hash`, push-token hashes or their values |
| `test_usage_metering.py` | The `"/"` prefix bug (a failing test first), and module tagging |
| `test_api_minute_metrics.py` | Buckets, flush, no tenant data, pruning |
| Existing customer-route tests | Unchanged behaviour after each §9.1 extraction |

**Frontend.**

- **Vitest:**
  - `AdminRoute` redirects and the 404 page;
  - confirm dialogs that require a reason or slug;
  - the support banner countdown and its expiry;
  - wizard step gating;
  - the checklist;
  - the MFA resolver and enrolment with a mocked Firebase SDK;
  - the unavailable state for 503;
  - the health badge words and icons.
- **Playwright** (`e2e/admin-console.spec.ts`), against the real local backend
  and a bootstrapped admin. The flow:
  1. platform login;
  2. create a customer;
  3. invite the owner ("not emailed" when there is no SMTP);
  4. open the customer;
  5. view usage;
  6. import history and run the first forecast;
  7. a customer user is blocked from `/admin` (404);
  8. the action appears in the audit log.

  The forecast assertion is "queued, status shown". "Completed" is asserted
  only if the ML service is up, and is reported as observed. Layout fit is
  checked at 390, 768, 1280 and 1536 px.

**Before claiming completion:**

- Backend: `ruff check`, `ruff format --check`, `mypy`, the full `uv run
  pytest` (Docker Desktop running, any inherited migration URL cleared), and
  `bandit`.
- Alembic `upgrade`, then `downgrade` to 0043, then `upgrade` on a scratch
  database.
- Frontend: `npm run typecheck`, `lint`, `test` and `build`, then the bundle
  check.
- Playwright admin specs, plus the existing Chromium suites, compared by test
  name against the M0 baseline.
- `docker compose config` and `kubectl kustomize` for both overlays.
- Reviews: the `security-review` skill (OWASP and STRIDE over the admin
  surface), and `superpowers:requesting-code-review` over the full diff. gstack
  `/cso` is not installed and will not be claimed.
- The report goes to `docs/audit/2026-11-27-platform-admin-console/REPORT.md`.

## 15. Milestones and git

Each milestone ends with its tests, lint, typecheck and build green. It then gets
pathspec commits as Baltej Goud
(`242931585+baltejgoud@users.noreply.github.com`, through `git -c`, leaving
repository config unchanged) and a push of `feat/platform-admin-console-v2`.
There is no force-push, no merge and no PR unless asked.

| | Scope |
|---|---|
| M0 | Land the 19 Nov work in user-approved commit groups (migrations 0040–0043 with the identity and scheduler code), cut the branch, record baseline backend, frontend and Chromium results |
| M1 | Migrations 0044–0047, roles and functions, startup probe, `platform_authz`, fail-closed audit, CLI, `/admin/me` and `/admin/session`, route guard; frontend `AdminRoute`, `/admin/login` with MFA, shell |
| M2 | Overview, search, notifications, customer list and detail read views, health, audit log, support sessions and gated tabs, both instrumentation pieces |
| M3 | Lifecycle and suspension enforcement, industry correction, users, invites, roles, session revocation |
| M4 | Subscriptions (assign, activate contract, cancel), revenue, usage |
| M5 | Error codes in writers, onboarding wizard, import on behalf, first forecast, mark operational, Jobs page |
| M6 | Models page and the Forecasts & models tab, on Release Admin services and forecast accuracy |
| M7 | Isolation suite completion, E2E, security and code review, docs, verification report |

## 16. Out of scope and open questions

**Out of scope:**

- Managing platform admins in the UI (CLI only).
- Impersonation of any kind.
- Promotion or rollback by platform staff (D2).
- In-place plan change, pause or resume.
- A Razorpay webhook event log.
- Industry change after lock, or data migration between industries.
- SKU-limit enforcement on imports and connectors (shown, not enforced).
- Per-tenant storage size.
- Outbound alerting or paging. Notifications live in the console only.
- Data export from the console.
- Live MFA verification without Identity Platform.

**Resolved in brainstorming:** D1 to D6 (§3).

**Open, for production rather than for the build:**

1. Enable Firebase Identity Platform with TOTP in the production Firebase
   project, and test enrolment live. This is a production gate.
2. Who the first platform admins are. This is a deploy-time CLI step.
3. Retention of `platform_audit_events`. The default is indefinite, matching
   `audit_log`. Legal or compliance may set a period.
4. Provision `PLATFORM_DATABASE_URL` as a managed secret. Set the
   `sanket_platform_read` password, and confirm the pooler permits the role.
5. GHCR `write_package` permission for CI image builds. Existing and not ours
   to fix. Reported if it recurs.
