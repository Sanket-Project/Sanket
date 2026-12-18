# Platform admin console v2, M2 implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give SANKET staff a read-only console over every customer workspace:
- the Overview;
- search and notifications;
- the customer list and the customer detail read views;
- system health and the platform audit log;
- support sessions, with the data they unlock;
- module adoption and fleet API latency instrumentation.

**Architecture:** Cross-customer figures come only from the M1
`sanket_platform_*` read functions, through `services/admin/platform_read.call`.
They are composed in plain Python services that are unit-tested without a
database. Per-customer views run as `sanket_app` in `db.session(tenant_id)`
(§5.5), so they keep working when the platform read role is off. Gated reads
check the caller's own active support session on every request. The frontend
adds pages to the existing lazy `/admin` chunk, using Astryx inside
`SanketAstryx`.

**Tech Stack:** Python 3.11+, FastAPI, SQLAlchemy 2 async with asyncpg,
Alembic, PostgreSQL 16 with RLS, pytest with testcontainers; React 19.3.1,
TypeScript, Vite, Astryx 0.7.14, TanStack Query, Recharts through
`components/charts/kit`, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-27-platform-admin-console-design.md`.
Read §2, §5, §6.2, §7.1, §9, §10, §11 and §12 before starting. Section numbers
below refer to it. The M1 plan
(`docs/superpowers/plans/2026-11-27-platform-admin-console-m0-m1.md`) shows the
code M2 builds on.

## Scope

M2 is the §15 row: Overview, search, notifications, the customer list and
detail read views, health, the audit log, support sessions and gated tabs, and
both instrumentation pieces. M2 includes the following tabs and pages:

| Built in M2 | Left for its milestone |
|---|---|
| Customer tabs: Overview, Users (read), Data, Integrations, Signals, Activity & audit | Settings tab and the Users directory page (M3); Subscription and Usage tabs and pages (M4); Jobs page, Integrations page and the job-error route (M5); Forecasts & models tab and the Models page (M6) |
| Pages: Overview, Customers, Customer detail, System health, Audit log, Security | Onboarding (M5) |

The console shows only built tabs and pages. Nothing reads "coming soon".

## Decisions taken while planning (18 Dec)

These fill gaps in the spec or correct it against today's code. Each is pinned
by a test in the task named.

1. **Migration 0050 (Task 4).** The spec required a test that fails when a new
   import action is not counted. M1 never wrote it, and
   `retail_v2.import.confirmed` (`services/integrations/v2/upload.py:454`) is
   missing from 0047's list. So `last_import_at` and `imports_30d` undercount.
   0050 adds the action and the guard test. It also makes
   `sanket_platform_end_support_session` return the session's `tenant_id`.
   Without that, ending a session cannot write the customer's own audit row
   (§6.2: "both logs record it").
2. **Module map (Task 2).** Paths under `integrations/import`,
   `integrations/upload` and `integrations/v2` map to `imports`. The five
   vertical routers (`fashion`, `electronics`, `pharma`, `agrocenter`,
   `hardware`) map to a new module, `industry_tools`. Without it, pharma batch
   work would read as `other`.
3. **`Database.scheduler_role_problems()`** replaces the spec's
   `scheduler_role_safe()`. It returns a list of reasons, like M1's
   `platform_role_problems()` (Task 5).
4. **Customer detail (Task 11).** The profile comes from the per-tenant path
   and always loads. The summary (counts and health badge) is that customer's
   directory row. When the read role is off, the summary is `null` with the
   reason.
5. **Notifications (Task 10).** The spec names the endpoint but not its content.
   Notifications are computed, never stored, and have no read state. Their
   sources and severity are listed in Task 10.
6. **Audit action names** follow §7.1: `platform.support_session.open` and
   `.end`. §6.2's "opened" is read as prose.
7. **Exceeded limit** means strictly over: `active_skus > max_skus` or
   `users_active > max_users`. A customer at exactly its seat count is not
   Yellow. The Usage page's "over" label at 100 % is M4's.
8. **Freshness.** `platform_read.call` gains `max_age_s` (default 60). The
   audit log and notifications read with `max_age_s=0`, so an action appears
   in the log at once.
9. **Fleet API with no rows** stays `down`, as §10.6 says, with the reason "No
   API requests recorded in the last 15 minutes. The API may be idle, or the
   metrics writer is failing."

## Global Constraints

- **AGENTS.md is binding.** Strict TDD: write the failing test, watch it fail
  for the right reason, write the minimum code, then refactor while green.
  Debug failures with `superpowers:systematic-debugging` before changing code.
- **No superuser connection in application code.** Migrations and the platform
  CLI are the only exceptions. They use `MIGRATION_DATABASE_URL` with the
  postgres superuser, never `sanket_app`.
- **Prove RLS only through `app_role_db`, `rls_engine` with `SET LOCAL ROLE
  sanket_app`, or the platform role's own connection.** The `client` and
  `db_session` fixtures connect as a superuser and prove nothing about RLS.
  Test setup may seed through `db_session`.
- **The 404 body for non-operators, missing tenants, the operator tenant and
  foreign nested ids is exactly `{"detail": "Not Found"}`.**
- **A 403 carries a `code`:** `permission_denied`, `mfa_required` or
  `support_session_required`. The support body is exactly
  `{"detail": "A support session is required", "code": "support_session_required"}`.
- **A cross-tenant 503 is M1's `PlatformReadUnavailable`**, with `detail` and
  `reason`.
- **No cross-tenant output carries row contents** (invariant 4). Free text
  (`error_message`, `error`, audit `old_value` and `new_value`) and SKU names
  appear only on 🔒 routes.
- **Every figure is labelled.** Each carries its unit, a window with "UTC",
  `observed_at`, and its source. A figure the data cannot support is `null`
  with a reason, never `0` (invariant 6). A count over a complete column is a
  true zero.
- **Customer roles** are `owner`, `admin`, `analyst`, `viewer` and
  `api_service`. **Platform roles** are `support`, `admin` and `super_admin`.
  Every M2 read route needs `platform:read`. Support routes need
  `support:open`.
- **Defaults:**
  - the operator slug is `sanket-platform`;
  - the support session cap is 120 minutes, with a default of 60;
  - API metrics retention is 14 days;
  - pages default to 25 rows, with a maximum of 100.
- **Frontend:**
  - Icons come only from `@/components/ui/icons`.
  - Use Astryx components (pinned 0.7.14). Read each one with
    `npm run astryx -- component <Name>` before first use.
  - Loading, error and unavailable states use `components/ui/StateViews`
    through `AdminQuery` (Task 18).
  - Charts use `components/charts/kit`, with the takeaway sentence before the
    plot.
  - Every page fits 390, 768, 1280 and 1536 px. Tables scroll inside their own
    region, filters wrap, and below `lg` the nav is a drawer.
  - No new npm or Python dependencies.
- **Never commit** `.env` files, `backups/`, `.claude/settings.local.json`,
  credentials, or any file that holds a secret.
- **Commits are pathspec only.** Never use `git add -A`, `git add .` or
  `git commit -a`. New files need `git add -- <paths>` first.
  - The tree was clean on 18 Dec. Before every commit,
    `git diff --cached --name-only` must show only this task's paths.
  - Every commit uses this exact form:

    ```bash
    git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
      commit -m "<conventional message>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- <paths>
    ```
- **Backend test command** (Docker Desktop running first, `docker info`):

  ```bash
  cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest <targets> -q
  ```
- **Frontend unit test command:**

  ```bash
  cd frontend && npx vitest run <files> --reporter=dot
  ```
- **Git Bash** rewrites leading-slash arguments; set `MSYS_NO_PATHCONV=1`
  when a CLI argument starts with `/`.
- **Push** only `feat/platform-admin-console-v2` to `origin`, and only in Task
  25. Never force-push. No PR unless the user asks.

## Review Focus

1. **The read role is off (every dev machine today).** Cross-customer views
   must answer 503 with the reason. Per-customer views must still load, with
   their summary marked unavailable. This is pinned in Task 8
   (`test_list_without_read_role_is_503_with_reason`) and Task 11
   (`test_detail_loads_without_the_read_role`).
2. **A support session expires while the page is open.** The next gated
   request answers 403 `support_session_required`, and the panel offers the
   open form again. It must not show a blank panel or a stale panel. This is
   pinned in Task 13 (`test_expired_session_is_refused`) and Task 23 (`it("flips
   to ended at expiry and asks again")`).
3. **A brand-new customer** has no users, no sales, no subscription and no
   stats row. Every view must render nulls as "None yet" and give a Yellow "No
   active plan or trial" badge, without crashing. This is pinned in Task 7
   (`test_bare_tenant_builds_a_row`) and Task 12 (`test_empty_tenant_coverage`).
4. **Cached figures after an action.** The 60 s cache can hide what an operator
   just did. Every response carries `observed_at`, and the UI shows "As of …
   UTC". The audit log and notifications bypass the cache. This is pinned in
   Task 15 (`test_new_event_is_listed_at_once`) and Task 18
   (`ObservedAt` test).
5. **Over 500 jobs in 24 h.** `sanket_platform_jobs` caps at 500 rows, so
   failed and pending counts can be low. The Overview flags `jobs_truncated`,
   and the UI says "at least". This is pinned in Task 9
   (`test_job_counts_flag_truncation`) and Task 20.

---

## Backend

### Task 1: Test harness for console API tests

**Files:**
- Modify: `backend/tests/platform_fixtures.py`
- Test: `backend/tests/test_admin_harness.py`

**Interfaces:**
- Produces, all in `tests/platform_fixtures.py`:
  - **`platform_client`**, a fixture that yields an `AsyncClient`. Its app was
    built with `PLATFORM_DATABASE_URL` pointing at `sanket_platform_read` with
    a fresh password, set as `platform_db` does. It also sets
    `PUBLIC_SIGNUP_ENABLED` and `SANDBOX_ENABLED` like `client`, calls
    `platform_read.clear_cache()`, and runs the lifespan. After startup it
    asserts that `app.state.platform_read_problems == []`.
  - **`platform_operator_headers(role="admin") -> tuple[uuid.UUID, dict[str, str]]`**.
    This is `operator_headers`, logged in through `platform_client`.
  - **`seed_customer(**facts) -> SeededCustomer`**, a fixture factory that
    seeds through `db_session`. Its keywords and defaults are:
    - `industry="fashion"`;
    - `kind="customer"`, which also takes `"internal"` and `"sandbox_like"`.
      `"sandbox_like"` sets `account_kind='sandbox'` with a unique slug.
    - `status="active"`;
    - `created_days_ago=0`;
    - `users=1`. These are active users, and the first is `owner`.
    - `last_login_days_ago: int | None = 1`;
    - `subscription: Literal["active", "trialing", "past_due"] | None = "active"`;
    - `plan_price_cents=0`, `billing_interval="month"`, `period_end_days=30`;
    - `contract_reference: str | None = None`;
    - `skus=0`. It creates one product per SKU, with `sku_code=f"SKU-{i}"`,
      and the product name `CANARY-SKU-NAME-{i}`.
    - `sales_weeks=0`. That is one sale per week per SKU, going back from
      today.
    - `integration_status: str | None = None`. The connection row always
      stores `access_token_encrypted="CANARY-TOKEN"`. When the status is
      `"error"`, it also gets an `error_code` and
      `error_message="CANARY-ERROR-TEXT"`.
    - `failed_job=False`, a `forecast_runs` row that `failed` 1 h ago;
    - `stale_job=False`, a `forecast_runs` row `pending` for 30 min;
    - `pending_invite=False`;
    - `signals=0`, which creates `external_signals` rows.

    Plans are inserted per call, with ids `test-plan-{uuid8}`, so prices never
    collide.
  - **`SeededCustomer`**, a frozen dataclass:
    `tenant_id, slug, display_name, owner_user_id, owner_email,
    connection_id: uuid.UUID | None, audit_id: int | None`. `audit_id` is an
    `import.confirmed` audit row, inserted when `skus > 0`.

- [ ] **Step 1: Write the failing tests**

```python
async def test_platform_client_reads_across_tenants(platform_client, seed_customer):
    seeded = await seed_customer(subscription="past_due", integration_status="error", failed_job=True)
    engine = platform_client._transport.app.state.db.platform_engine
    subs = await platform_read.execute_read_only(engine, "SELECT * FROM sanket_platform_subscriptions()", {})
    assert any(r["tenant_id"] == seeded.tenant_id and r["status"] == "past_due" for r in subs)
    jobs = await platform_read.execute_read_only(
        engine, "SELECT * FROM sanket_platform_jobs(now() - interval '1 day', 500)", {})
    assert any(r["tenant_id"] == seeded.tenant_id and r["status"] == "failed" for r in jobs)

async def test_platform_operator_can_call_me(platform_client, platform_operator_headers):
    _, headers = await platform_operator_headers("support")
    assert (await platform_client.get("/api/v1/admin/me", headers=headers)).status_code == 200
```

- [ ] **Step 2: Run them and watch them fail**

Run: `pytest tests/test_admin_harness.py`
Expected: an error that the fixture `platform_client` was not found.

- [ ] **Step 3: Implement the fixtures in `tests/platform_fixtures.py`**

Reuse `conftest.grant_active_subscription`'s insert shape for subscriptions,
with status and period as parameters.

- [ ] **Step 4: Run them and watch them pass**

Run: `pytest tests/test_admin_harness.py`
Expected: 2 passed.

- [ ] **Step 5: Commit**

`test(admin): console API harness with a live platform read role` with
paths `backend/tests/platform_fixtures.py backend/tests/test_admin_harness.py`.

### Task 2: Usage metering records requests, tagged by module (§11.1)

**Files:**
- Create: `backend/app/core/modules.py`
- Modify: `backend/app/middleware/usage_metering.py`
- Test: `backend/tests/test_usage_metering.py`

**Interfaces:**
- Produces, in `app/core/modules.py`:
  - **`MODULE_NAMES: Final[frozenset[str]]`** holds the §11.1 list plus
    `industry_tools`.
  - **`MODULE_BY_PREFIX: Final[dict[str, str]]`** is keyed by the path after
    `/api/v1/`, with no leading slash. Every value is in `MODULE_NAMES`. These
    are the exact entries:

| Prefixes | Module |
|---|---|
| `integrations/import`, `integrations/upload`, `integrations/v2` | `imports` |
| `integrations`, `webhooks` | `integrations` |
| `forecast`, `forecasts`, `scenarios`, `anomaly` | `forecasts` |
| `buying-sheet` | `buying_sheet` |
| `decisions`, `roi`, `management` | `decisions` |
| `inventory`, `locations`, `alerts` | `inventory` |
| `products`, `skus` | `catalog` |
| `analytics`, `financial`, `export`, `trends`, `signals` | `analytics` |
| `data-quality` | `data_quality` |
| `ai` | `ai` |
| `notifications`, `communications` | `notifications` |
| `release-admin` | `release_admin` |
| `auth`, `billing`, `industry`, `invites`, `team`, `onboarding`, `planning`, `demo-requests` | `settings` |
| `fashion`, `electronics`, `pharma`, `agrocenter`, `hardware` | `industry_tools` |

  - **`module_for_path(path: str) -> str | None`** uses the longest matching
    prefix, matched on whole segments. It returns `None` for anything outside
    `/api/v1/`, and for `/api/v1/admin` and below. An unknown `/api/v1/`
    segment returns `"other"`.
- Changes, in `usage_metering.py`:
  - The exact free paths are `{"/"}`. The prefix free paths are `("/health",
    "/livez", "/metrics", "/docs", "/redoc", "/openapi.json", "/ws")`.
  - A request is metered only when `tenant_id` is set, the path is not free,
    and `module_for_path` is not `None`.
  - The buffer is `dict[tuple[uuid.UUID, str], int]`.
  - `_flush` writes one `api_request` event per key, with
    `metadata={"batched": True, "module": m}`.

- [ ] **Step 1: Write the bug test first**

Drive the middleware directly. Construct
`mw = UsageMeteringMiddleware(app=_ok_app, flush_every=1000, flush_interval_s=3600)`.
Build a `Request` from a scope whose path is `/api/v1/products` and whose
`state` has `tenant_id`. Call `await mw.dispatch(request, _ok)`, then
`await mw._flush(SimpleNamespace(state=SimpleNamespace(db=app_role_db)))`.
Then assert:

```python
async def test_an_authenticated_product_read_is_metered(app_role_db, make_tenant, db_session):
    ...
    count = await db_session.scalar(text(
        "SELECT count(*) FROM usage_events WHERE tenant_id = :t AND meter = 'api_request'"), {"t": tenant})
    assert count == 1
```

- [ ] **Step 2: Run it and watch it fail for the right reason**

Run: `pytest tests/test_usage_metering.py::test_an_authenticated_product_read_is_metered`
Expected: FAIL with `assert 0 == 1`. The `"/"` prefix check skipped the request.

- [ ] **Step 3: Write the remaining tests**

```python
def test_module_for_path_uses_the_longest_whole_segment_prefix():
    assert module_for_path("/api/v1/integrations/upload/analyze") == "imports"
    assert module_for_path("/api/v1/integrations/shopify/sync") == "integrations"
    assert module_for_path("/api/v1/integrationsx") == "other"
    assert module_for_path("/api/v1/skus/123") == "catalog"
    assert module_for_path("/api/v1/admin/overview") is None
    assert module_for_path("/health") is None

def test_every_mounted_api_segment_has_an_explicit_module():
    from tests.test_admin_route_guard import _all_routes
    segments = {p.split("/")[3] for _, p in _all_routes(create_app().routes) if p.startswith("/api/v1/")}
    missing = sorted(s for s in segments - {"admin", "health"} if s not in MODULE_BY_PREFIX)
    assert missing == []
    assert set(MODULE_BY_PREFIX.values()) <= MODULE_NAMES

async def test_requests_are_tagged_by_module(...):
    # /api/v1/products and /api/v1/forecasts/x, then flush:
    # two events, metadata {"batched": true, "module": "catalog"} and {"batched": true, "module": "forecasts"}

async def test_admin_and_free_paths_are_not_metered(...):
    # /api/v1/admin/overview, /, /health/detailed, /livez with tenant_id set, then flush: zero events

async def test_module_usage_reads_the_tag(platform_db, ...):
    # after a flush for "catalog", sanket_platform_module_usage(30) has a row (tenant, "catalog", 1)
```

- [ ] **Step 4: Implement `app/core/modules.py` and the middleware change**
- [ ] **Step 5: Run the tests and watch them pass**

Run: `pytest tests/test_usage_metering.py tests/test_usage*.py`
Expected: all passed. The existing usage tests are unchanged.

- [ ] **Step 6: Commit**

`fix(metering): record every API request and tag it by module` with the three paths.

### Task 3: Fleet API minute metrics (§11.2)

**Files:**
- Create: `backend/app/middleware/api_minute_metrics.py`
- Modify: `backend/app/main.py`. Add the middleware immediately after
  `app.add_middleware(UsageMeteringMiddleware)`, so it wraps tenant context and
  counts its 401s. Add pruning to `_run_singletons`.
- Test: `backend/tests/test_api_minute_metrics.py`

**Interfaces:**
- Produces, in `app/middleware/api_minute_metrics.py`:
  - **`LATENCY_BOUNDS_MS: Final = (25, 50, 100, 250, 500, 1000, 2500, 5000)`**.
    Each upper bound is inclusive. Index 8 is the overflow bucket.
  - **`bucket_index(ms: float) -> int`**.
  - **`route_group(path: str) -> str | None`**. It takes the first segment
    after `/api/v1/`. If that segment matches `^[a-z0-9_-]{1,40}$`, it returns
    the segment, and otherwise `"other"`. It returns `None` outside `/api/v1/`.
  - **`estimate_percentile(buckets: Sequence[int], q: float) -> float | None`**.
    It interpolates linearly inside the bucket that holds the q-th request,
    with a lower bound of 0 for bucket 0. In the overflow bucket it returns
    5000.0. It returns `None` when the total is 0.
  - **`ApiMinuteMetricsMiddleware(app, *, instance_id: str | None = None,
    flush_delay_s: float = 5.0, clock: Callable[[], datetime] = _utc_now)`**.
    The default `instance_id` is `f"{socket.gethostname()}:{os.getpid()}"`.
  - **`async def flush_closed(self, db, now: datetime) -> int`**. It writes one
    row per `(minute, route_group)` whose `minute + 60 s + flush_delay_s <=
    now`, in `db.session()` with no tenant, and returns the rows written. On
    any error it logs `api_metrics.flush.failed` with the error type, drops
    those minutes, and returns 0. It never raises.
  - **`async def prune(db, days: int) -> int`** calls
    `sanket_platform_prune_api_metrics(:days)`.
  - **`async def maybe_prune(db, *, days: int, last_tick: float, now: float) ->
    float`**. It prunes when `now - last_tick >= 3600` and returns the new
    tick. It logs and swallows errors.
- Dispatch:
  - It times `call_next`. An exception counts as a 5xx and is re-raised.
  - After it records, if a closed minute is due and no flush is in flight, it
    starts `flush_closed` with `asyncio.create_task`. It keeps the task in
    `self._tasks` until it finishes.

- [ ] **Step 1: Write the failing tests**

```python
def test_bucket_bounds_are_inclusive_upper_bounds():
    assert [bucket_index(v) for v in (0, 25, 25.1, 5000, 5000.1)] == [0, 0, 1, 7, 8]

def test_route_group_never_carries_ids_or_raw_paths():
    assert route_group("/api/v1/skus/123e4567-e89b-12d3-a456-426614174000") == "skus"
    assert route_group("/api/v1/Buying Sheet/x") == "other"
    assert route_group("/api/v1/" + "a" * 41) == "other"
    assert route_group("/health") is None

def test_percentile_interpolates_and_handles_empty():
    assert estimate_percentile([0] * 9, 0.95) is None
    assert estimate_percentile([0, 0, 10, 0, 0, 0, 0, 0, 0], 0.5) == pytest.approx(75.0)
    assert estimate_percentile([0] * 8 + [3], 0.95) == 5000.0

async def test_counts_flush_after_the_minute_closes(db_session, app_role_db):
    # fake clock at 10:00:10 UTC; requests to /api/v1/skus answering 200, 404 and 500
    # flush_closed(app_role_db, 10:01:04) == 0; flush_closed(app_role_db, 10:01:06) == 1
    # the row has requests 3, errors_4xx 1, errors_5xx 1, cardinality(latency_buckets) 9,
    # instance_id matches r"^.+:\d+$"

async def test_flush_failure_never_raises(caplog): ...   # a db whose session() raises; returns 0

async def test_prune_keeps_recent_rows(db_session, app_role_db):
    # rows 20 days and 1 day old; prune(app_role_db, 14) == 1; one row remains

async def test_maybe_prune_runs_hourly(...):  # last_tick=0, now=3599 -> no call; now=3600 -> one call
```

- [ ] **Step 2: Run them and watch them fail**

Expected: `ModuleNotFoundError: app.middleware.api_minute_metrics`.

- [ ] **Step 3: Implement the module, then wire it into `main.py`**

In `_run_singletons`, keep `last_metrics_prune = 0.0` and call
`last_metrics_prune = await maybe_prune(db,
days=settings.platform_api_metrics_retention_days, last_tick=last_metrics_prune,
now=loop.time())` on each tick.

- [ ] **Step 4: Run the tests, plus the app smoke tests, and watch them pass**

Run: `pytest tests/test_api_minute_metrics.py tests/test_api_minute_metrics_migration.py tests/test_health*.py`
Expected: all passed.

- [ ] **Step 5: Commit**

`feat(metrics): per-minute fleet API latency and error counts` with the three paths.

### Task 4: Migration 0050: counted import actions and support-session tenant

**Files:**
- Create: `backend/app/core/import_actions.py`
- Create: `backend/alembic/versions/0050_platform_import_actions_and_support_end.py`
- Modify: `backend/tests/test_platform_writer_functions.py`, at lines 96–120.
  The end function now returns a row.
- Test: `backend/tests/test_platform_import_actions.py`

**Interfaces:**
- Produces:
  - **`IMPORT_ACTIONS: Final = ("integration.upload", "import.confirmed",
    "import.plan_confirmed", "retail_v2.import.confirmed")`**, in
    `app/core/import_actions.py`.
  - **`sanket_platform_end_support_session(p_actor uuid, p_session uuid) RETURNS
    TABLE(ended_at timestamptz, tenant_id uuid)`**. It keeps the same checks
    and error codes, `42501` and `P0002`.
- The migration:
  - It copies the tuple as a literal, because migrations do not import `app`.
  - It rebuilds `sanket_platform_tenant_stats()` and `sanket_platform_usage()`
    from 0047's `DIRECTORY_FUNCTIONS` and `ACTIVITY_FUNCTIONS` texts. It swaps
    0047's `_IMPORT_ACTIONS` string for the new list, then runs `DROP
    FUNCTION` and `m47._create({...}, executable=True)`, as 0049 does.
  - It drops and recreates the end function with the new return type. It
    repeats 0044's ownership steps: `GRANT CREATE` to `sanket_platform_writer`
    for the transfer, `ALTER … OWNER`, `REVOKE ALL … FROM PUBLIC`, then `GRANT
    EXECUTE … TO sanket_app`, then revoke `CREATE` again.
  - `downgrade()` restores 0047's two functions and 0044's end function
    exactly.

- [ ] **Step 1: Write the failing tests**

```python
_ACTION = re.compile(r'action\s*=\s*"([a-z0-9_.]*import[a-z0-9_.]*|integration\.upload)"')

def test_every_import_audit_action_is_counted():
    app_dir = Path(__file__).resolve().parents[1] / "app"
    found = {m for p in app_dir.rglob("*.py") for m in _ACTION.findall(p.read_text(encoding="utf-8"))}
    assert found <= set(IMPORT_ACTIONS)
    assert _migration("0050").IMPORT_ACTIONS == IMPORT_ACTIONS

async def test_retail_v2_imports_count(platform_db, seed_customer, db_session):
    # audit_log row action 'retail_v2.import.confirmed' for the seeded tenant
    # sanket_platform_tenant_stats(): last_import_at is not None
    # sanket_platform_usage(): imports_30d == 1
```

In `test_platform_writer_functions.py`, change the three calls to `SELECT *
FROM sanket_platform_end_support_session(:a, :s)`. Assert that
`row.tenant_id` is the session's tenant.

- [ ] **Step 2: Run them and watch them fail**

Expected: the source scan fails on `retail_v2.import.confirmed`, and the writer
test fails because `tenant_id` is missing.

- [ ] **Step 3: Implement the constant and the migration**
- [ ] **Step 4: Run the tests and watch them pass**

Run: `pytest tests/test_platform_import_actions.py tests/test_platform_writer_functions.py tests/test_platform_read_functions.py tests/test_platform_roles*.py tests/test_platform_role_probe.py`
Expected: all passed. The column allowlist test is unchanged and green.

- [ ] **Step 5: Run a migration round trip on the test container**

Run: `pytest tests/test_platform_identity_migration.py -q`
Expected: passed. It downgrades below 0044 and upgrades through 0050.

- [ ] **Step 6: Commit**

`fix(platform): count v2 imports and return the tenant when a support session ends` with the four paths.

### Task 5: Report-mode database probes (§9.1 item 7, §10.6)

**Files:**
- Modify: `backend/app/core/database.py`
- Test: `backend/tests/test_database_probes.py`

**Interfaces:**
- Produces:
  - **`async def tenant_isolation_problems(self) -> list[str]`** returns `[]`
    when the role is safe. The texts are `"the database role is a superuser"`,
    `"the database role has BYPASSRLS"` and `"tenants is not FORCE ROW LEVEL
    SECURITY"`. When the database is unreachable it returns `"could not check:
    <ExceptionType>"`.
  - **`async def scheduler_role_problems(self) -> list[str]`** returns
    `["SCHEDULER_DATABASE_URL is not configured"]` when there is no scheduler
    engine. Otherwise it returns one text per failing flag of today's probe:
    `"the scheduler role is a superuser"`, `"… has BYPASSRLS"`, `"… can read
    customer tables directly"`, `"… is a member of sanket_app"` and `"… is a
    member of sanket_identity_lookup"`.
- `assert_tenant_isolation_enforced(strict=…)` and `worker_tenant_ids` call
  these. Their behaviour and messages do not change.

- [ ] **Step 1: Write the failing tests**

```python
async def test_app_role_has_no_isolation_problems(app_role_db):
    assert await app_role_db.tenant_isolation_problems() == []

async def test_superuser_is_reported(setup_schema):  # Database on DATABASE_URL (container superuser)
    assert "the database role is a superuser" in await db.tenant_isolation_problems()

async def test_scheduler_unset_is_reported(app_role_db):
    assert await app_role_db.scheduler_role_problems() == ["SCHEDULER_DATABASE_URL is not configured"]

async def test_unsafe_scheduler_is_reported(app_role_db):  # scheduler_database_url = superuser URL
    assert "the scheduler role is a superuser" in problems
```

- [ ] **Step 2: Run them and watch them fail with `AttributeError`**
- [ ] **Step 3: Implement both, and refactor the two callers onto them**
- [ ] **Step 4: Run the tests and watch them pass**

Run: `pytest tests/test_database_probes.py tests/test_worker_tenant_scope.py tests/test_rls*.py tests/test_startup*.py`
Expected: all passed.

- [ ] **Step 5: Commit**

`refactor(db): report isolation and scheduler role problems without raising` with the two paths.

### Task 6: System health and fleet API metrics (§10.6, §11.2)

**Files:**
- Create: `backend/app/services/admin/health.py`
- Create: `backend/app/routers/admin/health.py`
- Modify: `backend/app/routers/admin/__init__.py`, `backend/app/schemas/admin.py`
- Test: `backend/tests/test_admin_health.py`

**Interfaces:**
- Consumes: Task 3 `estimate_percentile`, Task 5 probes, and
  `platform_read.call(..., "api_metrics", from_at=…, to_at=…)`.
- Produces:
  - **`ComponentStatus = Literal["ok", "degraded", "down", "not_configured"]`**.
  - **`@dataclass(frozen=True) class Component`**: `key: str`, `name: str`,
    `status: ComponentStatus`, `reason: str`, `latency_ms: int | None` and
    `checked_at: datetime`.
  - **`HEALTH_KEYS: Final`**, in this order: `api`, `database`,
    `platform_read`, `redis`, `ml`, `forecast_worker`, `release_worker`,
    `scheduler_role`, `leader_lease`, `smtp`, `mfa`, `fleet_api` and
    `this_instance`.
  - **`async def check_all(request: Request, principal: PlatformPrincipal) ->
    list[Component]`**. It runs every check concurrently, each under a 2 s
    timeout. A check that raises or times out becomes `down`, with the reason
    `"check failed: <ExceptionType>"`. It never raises.
  - **`def overall(components) -> Literal["ok", "degraded", "down"]`**. It
    returns the worst status, with `not_configured` counted as `ok`.
  - **Schemas:** `HealthComponentOut`, and `HealthOut{overall, components,
    checked_at}`.
  - **Route:** `GET /admin/health`, which needs `platform:read`.
  - **`GET /admin/metrics/api?window=1h|24h|7d`** needs `platform:read`. It
    returns `ApiMetricsOut{window, step_minutes, points: [{start, requests,
    errors_5xx_rate, p50_ms, p95_ms}], by_group: [{route_group, requests,
    errors_5xx, p95_ms}], estimated: true, observed_at}`.
    - The steps are 1 min for `1h`, 15 min for `24h` and 120 min for `7d`.
      The buckets are merged per step and per group.
    - A step with no rows is left out; it is not shown as zero.
    - `errors_5xx_rate` is a fraction from 0 to 1.
    - When the read role is off, it answers M1's 503.
- **Rules.** These follow the §10.6 table exactly, using
  `request.app.state.redis` (a raw client: `ping`, `exists`, `zcard`):
  - Forecast queue depth is `zcard("arq:queue")`, and the heartbeat key is
    `arq:queue:health-check`.
  - Release depth is `zcard("sanket:release")`, and the heartbeat key is
    `sanket:release:health-check`.
  - The leader key is `sanket:leader:background-singletons`.
  - ML is checked with `GET {ml_api_url}/health` and `/ready` through
    `request.app.state.http`.
  - Fleet API reads the last 15 minutes of minute rows. Its p95 comes from the
    merged buckets, and its 5xx rate is `errors_5xx / requests`.
  - This API instance reads `sanket_http_requests_total` samples from the
    observability registry.
  - These exact reasons are tested:

| Condition | Status | Reason |
|---|---|---|
| Redis unset | `not_configured` | `Redis is not configured; queues run in-process` |
| Forecast queue above 20 | `degraded` | `{n} jobs waiting (over 20)` |
| MFA off outside production | `degraded` | `Not enforced. Not applicable in development` |
| SMTP host or sender empty | `not_configured` | `Email is not configured; invites show a link instead` |
| Read role off | `not_configured` | the `platform_read_problems` text |
| Fleet API with no rows | `down` | Decision 9's text |

  Fleet API is `not_configured` when the read role is off.

- [ ] **Step 1: Write the failing tests**

Use `platform_client` for the endpoint and fakes on `app.state` for the
components:

```python
async def test_health_lists_every_component_in_order(platform_client, platform_operator_headers): ...
    # body["components"] keys == list(HEALTH_KEYS); every component has checked_at; support role 200
async def test_redis_unset_marks_queue_parts_not_configured(...): ...
async def test_busy_forecast_queue_is_degraded(...):  # fake redis: exists -> 1, zcard -> 25
async def test_ml_ready_failure_is_degraded(...):     # httpx.MockTransport: /health 200, /ready 503
async def test_fleet_api_without_rows_is_down(...):
async def test_slow_fleet_api_is_degraded(...):       # minute rows whose buckets give p95 > 2000
async def test_read_role_off_reports_the_reason(client, operator_headers): ...
    # platform_read and fleet_api are not_configured; the endpoint still answers 200
async def test_api_metrics_merge_steps_and_skip_empty_ones(...):
    # 1h window, minute rows at t-10 and t-5 for groups skus and forecasts -> two points;
    # by_group has both groups; window=2h -> 422
```

- [ ] **Step 2: Run them and watch them fail with 404**
- [ ] **Step 3: Implement the service, schemas and route**
- [ ] **Step 4: Run the tests and watch them pass**

Run: `pytest tests/test_admin_health.py tests/test_admin_route_guard.py`
Expected: all passed. The guard test covers the new route.

- [ ] **Step 5: Commit**

`feat(admin): system health and fleet API latency` with the paths.

### Task 7: Customer directory composition (§10.1, §10.3)

**Files:**
- Create: `backend/app/services/admin/tenants.py`
- Test: `backend/tests/test_admin_directory.py`. These are pure tests on dict
  rows, with no database.

**Interfaces:**
- Produces:
  - **`REASON_TEXT: Final[dict[str, str]]`** maps each reason code to its text:

| Code | Text |
|---|---|
| `integration_error` | An integration is in error |
| `job_failed_24h` | A job failed in the last 24 hours |
| `past_due` | Payment is past due |
| `job_stale` | A job is stuck |
| `limit_exceeded` | Over its SKU or seat limit |
| `no_entitlement` | No active plan or trial |

  - **`BADGE_LABEL = {"red": "Needs attention", "yellow": "Check", "green":
    "Healthy"}`**.
  - **`@dataclass(frozen=True) class HealthBadge`**: `level: Literal["red",
    "yellow", "green"]` and `reasons: tuple[str, ...]`. The reasons list every
    code that fired, red codes first.
  - **`health_badge(*, integrations_in_error: int, failed_jobs_24h: int,
    past_due: bool, stale_jobs: int, over_limit: bool, entitled: bool) ->
    HealthBadge`**.
  - **`is_entitled(sub: Mapping | None, now: datetime) -> bool`**. It is true
    when `status in ("active", "trialing")` and `current_period_end > now`. M3
    moves it to `core/entitlement.evaluate_entitlement`.
  - **`activity_bucket(last_login_at: datetime | None, now: datetime) ->
    Literal["7d", "30d", "dormant", "never"]`**. The bounds are inclusive:
    `<= 7 days` is `"7d"` and `<= 30 days` is `"30d"`.
  - **`model_status(rows: Sequence[Mapping]) -> Literal["promoted", "native",
    "none"]`**.
  - **`@dataclass(frozen=True) class CustomerRow`** has these fields:
    `tenant_id, slug, display_name, account_kind, industry, status,
    created_at, onboarding_status, plan_id, plan_name, subscription_status,
    period_end, entitled, users_active, max_users, active_skus, max_skus,
    last_login_at, last_sale_at, last_forecast_at, model_status, badge,
    integrations_in_error, failed_jobs_24h, stale_jobs`.
  - **`@dataclass(frozen=True) class Directory`**: `customers:
    list[CustomerRow]` (kind `customer` only), `others: list[CustomerRow]`
    (internal and sandbox), and `not_counted: dict[str, int]` (keys
    `internal` and `sandbox`).
  - **`build_directory(*, tenants, stats, subscriptions, jobs, integrations,
    models, now) -> Directory`**. It takes the raw rows of the six read
    functions. A row with kind `operator` is dropped defensively.
  - **`filter_rows(rows, *, q=None, industry=None, status=None, plan=None,
    health=None, activity=None, now) -> list[CustomerRow]`**. `q` matches the
    display name or slug case-insensitively, or the full tenant id string.
  - **`SORTS: Final = ("health", "name", "last_login", "last_data",
    "last_forecast", "created")`**, and **`sort_rows(rows, sort) ->
    list[CustomerRow]`**:
    - `health` orders red, yellow, green, then by `display_name.casefold()`.
    - The date sorts put the newest first, with nulls last.
  - **`async def load_directory(request, principal, *, now, max_age_s: float =
    CACHE_TTL_S) -> tuple[Directory, datetime]`**. It calls the six functions,
    passing `max_age_s` through. Task 10 adds `max_age_s` to
    `platform_read.call`, so Task 7 uses the default until then. For `jobs` it passes
    `since=now - 24 h` and `limit=500`. It returns the oldest `observed_at`.
    It is tested in Task 8.

- [ ] **Step 1: Write the failing tests**

```python
def test_red_beats_yellow_and_lists_every_reason():
    badge = health_badge(integrations_in_error=1, failed_jobs_24h=0, past_due=False,
                         stale_jobs=2, over_limit=False, entitled=True)
    assert badge == HealthBadge("red", ("integration_error", "job_stale"))

def test_no_entitlement_is_yellow():  # subscription None, and trialing with period_end in the past
def test_at_the_limit_is_not_over(): # active_skus == max_skus -> green; max_skus None -> never over
def test_population_separates_internal_and_sandbox():
    # directory.customers excludes them; not_counted == {"internal": 1, "sandbox": 1}
def test_model_status():  # active_version -> promoted; last_forecast_at only -> native; nothing -> none
def test_filter_q_matches_name_slug_and_id():
def test_activity_bucket_edges():  # exactly 7 days -> "7d"; 31 days -> "dormant"; None -> "never"
def test_health_sort_puts_red_first_then_name():
def test_bare_tenant_builds_a_row():
    # a tenants row with no stats, subscription, jobs, integrations or models rows
    # -> users_active None, last_sale_at None, model_status "none", badge yellow ("no_entitlement",)
```

- [ ] **Step 2: Run them and watch them fail with `ImportError`**
- [ ] **Step 3: Implement `tenants.py`**
- [ ] **Step 4: Run the tests and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin): customer directory with health badges and population rules` with the two paths.

### Task 8: `GET /admin/tenants` (§9, §10.3)

**Files:**
- Create: `backend/app/routers/admin/tenants.py`
- Modify: `backend/app/routers/admin/__init__.py`, `backend/app/schemas/admin.py`
- Test: `backend/tests/test_admin_tenants.py`

**Interfaces:**
- Consumes: Task 7 `load_directory`, `filter_rows` and `sort_rows`.
- Produces these schemas:
  - **`ReasonOut{code, text}`**.
  - **`HealthBadgeOut{level, label, reasons: list[ReasonOut]}`**.
  - **`CustomerRowOut`**, with every `CustomerRow` field and the badge as
    `HealthBadgeOut`.
  - **`NotCountedOut{internal: int, sandbox: int}`**.
  - **`CustomerListOut{items, total, page, page_size, not_counted,
    observed_at}`**.
- The route `GET /admin/tenants` takes `q`, `industry`, `status`, `plan`,
  `health` (`red`, `yellow` or `green`), `activity` (`7d`, `30d`, `dormant`
  or `never`), `kind` (`customer`, `internal` or `sandbox`; default
  `customer`), `sort` (one of `SORTS`; default `health`), `page >= 1` and
  `page_size` from 1 to 100 (default 25).
  - `kind=customer` lists `directory.customers`. The other kinds list the
    matching rows of `directory.others`.

- [ ] **Step 1: Write the failing tests**

```python
async def test_list_orders_red_first_and_separates_internal(platform_client, platform_operator_headers, seed_customer):
    red = await seed_customer(integration_status="error")
    green = await seed_customer()
    internal = await seed_customer(kind="internal")
    body = (await platform_client.get("/api/v1/admin/tenants", headers=h)).json()
    ids = [r["tenant_id"] for r in body["items"]]
    assert ids.index(str(red.tenant_id)) < ids.index(str(green.tenant_id))
    assert str(internal.tenant_id) not in ids and body["not_counted"]["internal"] >= 1
    assert body["items"][ids.index(str(red.tenant_id))]["badge"]["label"] == "Needs attention"

async def test_kind_internal_lists_internal(...):
async def test_filters_and_paging(...):   # health=red, q=<slug>, page_size=1 -> total and one item
async def test_page_size_over_100_is_422(...):
async def test_operator_workspace_is_never_listed(...):
async def test_list_without_read_role_is_503_with_reason(client, operator_headers):
    r = await client.get("/api/v1/admin/tenants", headers=h)
    assert r.status_code == 503 and r.json()["reason"] == "PLATFORM_DATABASE_URL is not configured"
```

- [ ] **Step 2: Run them and watch them fail with 404**
- [ ] **Step 3: Implement the schemas and route**
- [ ] **Step 4: Run the tests and watch them pass**

Run: `pytest tests/test_admin_tenants.py tests/test_admin_route_guard.py`

- [ ] **Step 5: Commit**

`feat(admin): customer list with search, filters, sorting and health` with the paths.

### Task 9: Overview (§10.2)

**Files:**
- Create: `backend/app/services/admin/overview.py`
- Create: `backend/app/routers/admin/overview.py`
- Modify: `backend/app/routers/admin/__init__.py`, `backend/app/schemas/admin.py`
- Test: `backend/tests/test_admin_overview.py`

**Interfaces:**
- Consumes: Task 7 `load_directory` and Task 6 `check_all`, plus
  `platform_read` `subscriptions`, `jobs`, `customer_actions(limit=20)` and
  `audit_events(limit=20, offset=0, all filters None)`.
- Produces:
  - **Pure helpers:** `signups_by_day(created: list[datetime], now) ->
    list[tuple[date, int]]` gives exactly 30 UTC days, oldest first,
    including today. `job_counts(rows, now) -> JobCounts(pending, stale,
    failed_24h, forecast_today, hybrid_today, truncated)`. Pending means the
    status is `pending`, `queued` or `running`. `truncated` is
    `len(rows) >= 500`. `mrr_cents(subscriptions, now) -> tuple[int, int]`
    returns the amount and the count.
  - **`async def build_overview(request, principal, *, now, max_age_s: float =
    CACHE_TTL_S) -> OverviewOut`**.
  - **`PlatformEventOut`** carries every `platform_audit_events` column:
    `id, occurred_at, actor_user_id, actor_email, actor_role, action,
    target_type, target_id, tenant_id, outcome, detail, ip_address,
    user_agent, request_id`. Task 15 reuses it.
  - **`OverviewOut`** has these exact fields:

```
observed_at: datetime
customers: {total, active, on_trial, suspended, archived}     # kind customer only
not_counted: NotCountedOut
signups_30d: list[{day: date, count: int}]                     # 30 entries; empty days are 0
trials_ending_7d: list[{tenant_id, display_name, slug, due_at}]
past_due: list[{tenant_id, display_name, slug, due_at}]        # due_at = current_period_end
mrr: {amount_cents: int, currency: "INR", subscriptions_counted: int}
manual_contracts: list[{tenant_id, display_name, contract_reference, period_end}]
cancellations_this_month: int                                  # cancelled_at in the current UTC month
activity: {last_7d, last_30d, dormant, never}
forecast_runs_today: {forecast: int, hybrid: int}              # created_at >= 00:00 UTC today
failed_runs_24h: int
jobs: {pending: int, stale: int}
jobs_truncated: bool
models: {promoted, native, none}
integrations_in_error: list[{tenant_id, display_name, provider, error_code, since}]  # oldest first, max 10
integrations_in_error_total: int
health_strip: list[{key, name, status}]
platform_events: list[PlatformEventOut]                        # the last 20
customer_actions: list[{tenant_id, display_name, action, entity_type, occurred_at}]  # the last 20
```

  - **Counting rules:**
    - `active` counts tenants with status `trial` or `active` that are
      entitled.
    - `on_trial` counts current subscriptions that are `trialing` and
      entitled.
    - MRR counts current subscriptions that are `active`, have
      `current_period_end > now` and `plan_price_cents > 0`. A monthly plan
      counts in full. A plan with `billing_interval == "year"` counts at
      `round(price / 12)`.
  - **Route:** `GET /admin/overview`.

- [ ] **Step 1: Write the failing tests**

```python
def test_signups_have_thirty_utc_days_with_true_zeros(): ...
def test_job_counts_flag_truncation():
    assert job_counts([_job("failed")] * 500, NOW).truncated is True
def test_mrr_counts_priced_active_plans_only():
    # monthly 1_00_000 counts; yearly 12_00_000 counts 1_00_000; trialing and price 0 do not
async def test_overview_endpoint(platform_client, platform_operator_headers, seed_customer):
    # a trial ending in 3 days is listed, and one in 10 days is not; past_due is listed;
    # an internal tenant is not in customers.total; the console sign-in
    # (POST /admin/session) is in platform_events; observed_at is present
```

- [ ] **Step 2: Run them and watch them fail**
- [ ] **Step 3: Implement the helpers, `build_overview`, the schemas and the route**
- [ ] **Step 4: Run the tests and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin): overview of customers, revenue, runs, models and health` with the paths.

### Task 10: Search and notifications

**Files:**
- Create: `backend/app/services/admin/notifications.py`
- Create: `backend/app/routers/admin/search.py`, `backend/app/routers/admin/notifications.py`
- Modify: `backend/app/services/admin/platform_read.py`. Add `max_age_s: float
  = CACHE_TTL_S` to `call`. When the cached entry is older than `max_age_s`, it
  reads again. Then pass it through `load_directory` and `build_overview`.
- Modify: `backend/app/routers/admin/__init__.py`, `backend/app/schemas/admin.py`
- Test: `backend/tests/test_admin_search.py`, `backend/tests/test_admin_notifications.py`

**Interfaces:**
- **Search:** `GET /admin/search?q=` takes `min_length=2` and
  `max_length=100`, and returns `SearchOut{results: list[{kind, id,
  tenant_id, label, secondary, href}]}`.
  - A tenant's `href` is `/admin/customers/{id}`. A user's is
    `/admin/customers/{tenant_id}/users`.
  - It records `platform.search` in the platform log only, in `db.session()`,
    with `detail={"query": q, "results": n}` and `target_type="search"`.
- **Notifications:**
  - **`@dataclass(frozen=True) class Notification`**: `id: str` (a sha1 of
    the kind, subject and day, first 16 hex characters), `severity:
    Literal["critical", "warning", "info"]`, `title: str`, `href: str` and
    `occurred_at: datetime | None`.
  - **`compute_notifications(directory, overview: OverviewOut, health:
    list[Component], now) -> list[Notification]`**. It is pure. It sorts by
    severity, then by `occurred_at` (newest first, `None` last), and keeps 50.
    The sources and titles are exact:

| Source | Severity | Title | Link |
|---|---|---|---|
| health component `down` | critical | `{name} is down` | `/admin/health` |
| integration in error | warning | `{workspace}: {provider} has been in error since {d MMM}` | `/admin/customers/{id}/integrations` |
| failed jobs in 24 h, per tenant | warning | `{workspace}: {n} job(s) failed in the last 24 hours` | `/admin/customers/{id}` |
| stale jobs, per tenant | warning | `{workspace}: a job is stuck` | `/admin/customers/{id}` |
| past due | warning | `{workspace}: payment is past due` | `/admin/customers/{id}` |
| trial ends within 7 days | info | `{workspace}: trial ends {d MMM}` | `/admin/customers/{id}` |
| health component `degraded` | info | `{name} needs a look` | `/admin/health` |

  - **`GET /admin/notifications`** returns `NotificationsOut{items,
    attention: int, observed_at}`. `attention` counts critical and warning
    items. It builds the directory and overview with `max_age_s=0`.

- [ ] **Step 1: Write the failing tests**

```python
async def test_search_finds_tenant_and_user_and_is_audited(...):
    # q = slug fragment -> a tenant result with href /admin/customers/<id>;
    # q = email fragment -> a user result; a platform_audit_events row with action platform.search
    # and detail.query == q; no tenant_audit row
async def test_search_needs_two_characters(...):   # q="a" -> 422
async def test_search_never_returns_the_operator_workspace(...):
def test_notifications_order_and_titles(): ...      # pure: critical before warning before info; exact titles
async def test_notifications_endpoint(...):         # past_due and integration error appear; attention == 2
async def test_max_age_zero_bypasses_the_cache(platform_db, ...):
```

- [ ] **Step 2: Run them and watch them fail**
- [ ] **Step 3: Implement them**
- [ ] **Step 4: Run the tests and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin): global search and computed notifications` with the paths.

### Task 11: Per-tenant scope and customer detail (§5.5)

**Files:**
- Create: `backend/app/services/admin/tenant_scope.py`
- Create: `backend/app/routers/admin/customer.py`
- Modify: `backend/app/routers/admin/__init__.py`, `backend/app/schemas/admin.py`
- Test: `backend/tests/test_admin_customer_detail.py`, `backend/tests/test_admin_per_tenant_isolation.py`

**Interfaces:**
- Produces:
  - **`@dataclass(frozen=True) class TenantRef`**: `id, slug, display_name,
    account_kind, status, industry: IndustryCode, tier, created_at,
    trial_ends_at, contract_ends_at, max_skus, max_users, onboarding_status,
    onboarding_completed_at`.
  - **`@asynccontextmanager async def tenant_session(request, tenant_id:
    uuid.UUID) -> AsyncIterator[tuple[AsyncSession, TenantRef]]`**. It opens
    `db.session(str(tenant_id))` and reads the tenant row under RLS. A missing
    row, or kind `operator`, raises 404 `Not Found`.
  - **`async def bind_tenant(session, tenant_id) -> TenantRef | None`**. Inside
    an open transaction it runs `set_config('app.current_tenant_id', :t,
    true)`, then the same read. Task 13 uses it.
  - **`TenantProfileOut`** carries the `TenantRef` fields.
  - **`SupportSessionOut{session_id, tenant_id, reason, expires_at}`** is
    defined here, as a schema only. Task 13 fills it.
  - **`TenantDetailOut{profile, summary: CustomerRowOut | None,
    summary_unavailable_reason: str | None, observed_at: datetime | None,
    support_session: SupportSessionOut | None}`**. `support_session` is
    always `None` until Task 13 fills it.
  - **Route:** `GET /admin/tenants/{tenant_id}`.
    - Inside the tenant session it records `platform.tenant.view` (platform
      log only, `target_type="tenant"`) and builds the profile.
    - The summary is the tenant's row from `load_directory`, found in either
      `customers` or `others`. `PlatformReadUnavailable` sets
      `summary_unavailable_reason` to its `reason`.

- [ ] **Step 1: Write the failing tests**

```python
async def test_detail_shows_the_profile_and_summary(platform_client, ..., seed_customer): ...
async def test_detail_view_is_in_the_platform_log_only(...):
    # platform_audit_events has platform.tenant.view for the tenant; audit_log has no such row
async def test_operator_and_unknown_tenants_are_404(...):
async def test_detail_loads_without_the_read_role(client, operator_headers, seed_customer):
    body = r.json()
    assert r.status_code == 200 and body["summary"] is None
    assert body["summary_unavailable_reason"] == "PLATFORM_DATABASE_URL is not configured"
async def test_tenant_session_sees_only_the_url_tenant(app_role_db, seed_customer):
    # through tenant_session with tenant A, SELECT count(*) FROM users returns only A's users
```

- [ ] **Step 2: Run them and watch them fail**
- [ ] **Step 3: Implement them**
- [ ] **Step 4: Run the tests and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin): per-customer scope and the customer overview tab` with the paths.

### Task 12: Ungated customer tabs

**Files:**
- Create: `backend/app/services/admin/users.py`, `data.py`, `integrations.py`,
  `signals.py` and `tenant_audit.py` (all under `services/admin/`)
- Modify: `backend/app/routers/admin/customer.py`, `backend/app/schemas/admin.py`
- Test: `backend/tests/test_admin_customer_tabs.py`

**Interfaces:**
- Consumes: Task 11 `tenant_session`, and Task 4 `IMPORT_ACTIONS`.
- Produces routes, all with `platform:read`:

| Route | Response |
|---|---|
| `GET /admin/tenants/{id}/users` | `TenantUsersOut{members: [{user_id, email, full_name, role, is_active, last_login_at, created_at}], pending_invites: [{invite_id, email, role, invitee_name, expires_at, created_at}]}` |
| `GET /admin/tenants/{id}/data` | `DataCoverageOut{active_skus, products, active_locations, sales_rows, first_sale_at, last_sale_at, weeks_covered, last_import_at, quality: {score, grade, critical, warnings, issues_found} \| null, quality_unavailable_reason}` |
| `GET /admin/tenants/{id}/integrations` | `list[ConnectionOut{connection_id, provider, status, last_sync_at, last_sync_status, error_code, status_changed_at, created_at, has_error_detail}]` |
| `GET /admin/tenants/{id}/signals` | `SignalsOut{total, last_30d, last_arrival_at, by_type: [{signal_type, status, count}]}` |
| `GET /admin/tenants/{id}/audit?action&page&page_size` | `TenantAuditPageOut{items: [{audit_id: int, action, entity_type, entity_id, user_email, occurred_at, has_values}], total, page, page_size}`, newest first |

- **Rules:**
  - `weeks_covered` is `count(DISTINCT date_trunc('week', sale_time))`, or
    `null` when there are no sales.
  - `last_import_at` is the newest `audit_log.occurred_at` whose action is in
    `IMPORT_ACTIONS`.
  - `quality` is `data_quality_audit.audit(session, tenant_id=…,
    industry=ref.industry.value)`, cut
    down to the five summary keys. Its findings are left out, because they
    carry SKU codes. If `audit` raises, `quality` is `null` and
    `quality_unavailable_reason` is `"Data quality could not be checked:
    <ExceptionType>"`.
  - `has_error_detail` is `error_message IS NOT NULL`.
  - `has_values` is `old_value IS NOT NULL OR new_value IS NOT NULL`.

- [ ] **Step 1: Write the failing tests**

```python
async def test_users_tab_lists_members_and_pending_invites_only_for_the_tenant(...):
    # seed A (pending_invite=True) and B; A's response has A's owner and invite only;
    # "token_hash" and "password_hash" are not in r.text
async def test_data_tab_counts_and_dates(...):   # skus=2, sales_weeks=4 -> active_skus 2, weeks_covered 4, last_import_at set
async def test_empty_tenant_coverage(...):       # zero counts; first_sale_at, last_sale_at, weeks_covered None; quality present
async def test_integrations_tab_shows_codes_not_text(...):
    # error_code present; "CANARY-ERROR-TEXT" and "error_message" are not in r.text; has_error_detail True
async def test_signals_tab_groups_by_type_and_status(...):
async def test_audit_tab_has_no_values(...):    # "old_value" and "new_value" are not in r.text; has_values True
```

- [ ] **Step 2: Run them and watch them fail with 404**
- [ ] **Step 3: Implement the services and routes**
- [ ] **Step 4: Run the tests and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin): customer users, data, integrations, signals and activity tabs` with the paths.

### Task 13: Support sessions (§6.2)

**Files:**
- Create: `backend/app/services/admin/support.py`, `backend/app/routers/admin/support.py`
- Modify: `backend/app/core/platform_authz.py`. Add `require_support_session`.
- Modify: `backend/app/routers/admin/customer.py`. The detail route fills
  `support_session`.
- Modify: `backend/app/routers/admin/__init__.py`, `backend/app/schemas/admin.py`
- Test: `backend/tests/test_admin_support_sessions.py`

**Interfaces:**
- Consumes: Task 4's end function row, Task 11 `tenant_session` and
  `bind_tenant`, and M1 `audit.record_tenant_mutation`.
- Produces:
  - It uses Task 11's `SupportSessionOut`, and adds
    **`OpenSupportSessionIn{reason: str (min_length 10, max_length 500),
    duration_minutes: int = 60 (ge 1)}`** and
    **`SupportSessionEndedOut{session_id, tenant_id, ended_at}`**.
  - A duration over `settings.platform_support_session_max_minutes` is a 422,
    with `detail` `"Support sessions last at most {cap} minutes"`.
  - **`open_session(request, principal, tenant_id, body) -> SupportSessionOut`**
    calls `sanket_platform_open_support_session` inside `tenant_session`. Then
    it calls `record_tenant_mutation(action="platform.support_session.open",
    entity_type="support_session", entity_id=str(session_id),
    reason=body.reason, details={"expires_at": …, "duration_minutes": …})`.
  - **`active_session(request, principal, tenant_id) -> SupportSessionOut |
    None`**.
  - **`end_session(request, principal, session_id) -> SupportSessionEndedOut`**.
    In `db.session()` it calls the end function. `P0002` becomes 404. Then it
    calls `bind_tenant` and `record_tenant_mutation(action=
    "platform.support_session.end", reason="Support session ended", details={})`.
  - **`async def require_support_session(request: Request, tenant_id:
    uuid.UUID, principal: CurrentPrincipal) -> SupportGrant`**, a dependency.
    `SupportGrant` is a frozen dataclass of `session_id` and `expires_at`. It
    calls `sanket_platform_support_session_active` in `db.session()`. With no
    row it raises `PlatformAccessError("A support session is required",
    "support_session_required")`.
  - **Routes:**
    - `POST /admin/tenants/{id}/support-sessions` answers 201 and needs
      `support:open`.
    - `GET /admin/tenants/{id}/support-sessions/active` returns
      `{"session": SupportSessionOut | null}` and needs `support:open`.
    - `POST /admin/support-sessions/{sid}/end` needs `support:open`.

- [ ] **Step 1: Write the failing tests**

Test `require_support_session` through a throwaway route,
`@probe.get("/probe/{tenant_id}")`, on a test-only `APIRouter` built inside
the test module:

```python
async def test_open_writes_both_logs(...):         # platform_audit_events and audit_log both have platform.support_session.open
async def test_reason_and_duration_rules(...):     # "too short" -> 422; 121 -> 422 with the exact detail; support role -> 201
async def test_gate_requires_your_own_live_session(...):
    # none -> 403 support_session_required; after open -> 200; another operator's session -> 403;
    # a session for another tenant -> 403
async def test_expired_session_is_refused(...):     # row inserted with created_at now()-2h, expires_at now()-1h -> 403
async def test_end_writes_both_logs_and_closes_the_gate(...):
async def test_only_owner_or_super_admin_can_end(...):  # another admin -> 404; super_admin -> 200
async def test_detail_shows_the_active_session(...):
```

- [ ] **Step 2: Run them and watch them fail**
- [ ] **Step 3: Implement them**
- [ ] **Step 4: Run the tests and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin): time-boxed support sessions recorded in both audit logs` with the paths.

### Task 14: Gated reads 🔒

**Files:**
- Modify: `backend/app/services/admin/data.py`, `integrations.py` and `tenant_audit.py`
- Modify: `backend/app/routers/admin/customer.py`, `backend/app/schemas/admin.py`
- Test: `backend/tests/test_admin_gated_reads.py`

**Interfaces:**
- Every route below declares `require_permission("platform:read")` and
  `Depends(require_support_session)`:

| Route | Response |
|---|---|
| `GET /admin/tenants/{id}/data/quality` | `DataQualityReportOut`, the full `data_quality_audit.audit()` dict |
| `GET /admin/tenants/{id}/data/skus?q&page&page_size` | `SkuPageOut{items: [{sku_id, sku_code, product_name, category, is_active, created_at}], total}`; `q` matches `sku_code` or the product name, case-insensitively |
| `GET /admin/tenants/{id}/data/imports?page&page_size` | `ImportPageOut{items: [{audit_id, action, user_email, occurred_at, detail: dict}], total}`; `detail` is the row's `new_value` |
| `GET /admin/tenants/{id}/integrations/{cid}/error` | `IntegrationErrorDetailOut{connection_id, provider, error_code, error_message, status_changed_at}` |
| `GET /admin/tenants/{id}/audit/{aid}` | `TenantAuditDetailOut{audit_id, action, entity_type, entity_id, user_email, occurred_at, old_value, new_value, request_id}` |

- A `cid` or `aid` from another tenant is not visible in the tenant session,
  so it is a 404.

- [ ] **Step 1: Write the failing tests**

```python
GATED = ["/data/quality", "/data/skus", "/data/imports", "/integrations/{cid}/error", "/audit/{aid}"]

async def test_every_gated_route_needs_a_session(...):
    # each -> 403 with exactly {"detail": "A support session is required", "code": "support_session_required"}
async def test_gated_routes_show_contents_with_a_session(...):
    # skus contains "CANARY-SKU-NAME-0"; the integration error contains "CANARY-ERROR-TEXT"; audit/{aid} has new_value
async def test_nested_ids_from_another_tenant_are_404(...):
    # open a session on A; GET A/integrations/{B.connection_id}/error -> 404; A/audit/{B.audit_id} -> 404
```

- [ ] **Step 2: Run them and watch them fail**
- [ ] **Step 3: Implement them**
- [ ] **Step 4: Run the tests and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin): support-session gated data, error text and audit values` with the paths.

### Task 15: Platform audit log

**Files:**
- Create: `backend/app/routers/admin/audit.py`
- Modify: `backend/app/routers/admin/__init__.py`, `backend/app/schemas/admin.py`
- Test: `backend/tests/test_admin_audit_log.py`

**Interfaces:**
- Consumes: Task 9 `PlatformEventOut`.
- **`AuditPageOut{items: list[PlatformEventOut], total, page, page_size,
  observed_at}`**.
- **`GET /admin/audit`** takes `actor` (uuid), `action`, `tenant` (uuid),
  `outcome` (`success`, `failure` or `denied`), `from` and `to` (datetimes),
  `page` and `page_size` (up to 100). It calls
  `platform_read.call(..., "audit_events", ..., limit=page_size,
  offset=(page-1)*page_size, max_age_s=0)`. `total` comes from the
  function's `total` column, and is 0 when there are no rows.

- [ ] **Step 1: Write the failing tests**

```python
async def test_new_event_is_listed_at_once(...):
    # GET /admin/audit, then POST /admin/session, then GET again: the sign-in is the first item
async def test_filters_by_outcome_and_tenant(...):   # a customer probing /admin -> outcome=denied lists it
async def test_paging_reports_total(...):
```

- [ ] **Step 2: Run them and watch them fail**
- [ ] **Step 3: Implement them**
- [ ] **Step 4: Run the tests and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin): platform audit log with filters` with the paths.

### Task 16: No admin response leaks a secret or customer contents

**Files:**
- Test: `backend/tests/test_admin_secrets.py`

**Interfaces:**
- Consumes: `tests.test_admin_route_guard.admin_routes()` and Task 1
  `seed_customer`.

- [ ] **Step 1: Write the test**

Seed a customer with `skus=1`, `integration_status="error"`,
`pending_invite=True` and `signals=1`. Its connection carries the
`"CANARY-TOKEN"` token. Call every `GET`
admin route with `{tenant_id}`, `{cid}` and `{aid}` filled with that tenant's
ids, and any other parameter set to a random uuid.

```python
FORBIDDEN_KEYS = {"password_hash", "mfa_secret", "firebase_uid", "state",
                  "access_token_encrypted", "token_hash"}

async def test_no_admin_response_carries_secret_fields_or_values(...):
    # with a support session open; walk JSON keys recursively; none in FORBIDDEN_KEYS;
    # the seeded password hash, invite token hash and "CANARY-TOKEN" are not in any r.text
async def test_without_a_session_no_response_carries_customer_contents(...):
    # no session; "CANARY-SKU-NAME" and "CANARY-ERROR-TEXT" are not in any r.text
```

- [ ] **Step 2: Run it**

Expected: PASS. If it fails, a route leaks. Fix that route test-first under
`superpowers:systematic-debugging`. Do not weaken the test.

- [ ] **Step 3: Commit**

`test(admin): no console response carries secrets or ungated contents` with the path.

---

## Frontend

### Task 17: Admin API client

**Files:**
- Modify: `frontend/src/api/admin.ts`
- Test: `frontend/src/api/admin.test.ts`

**Interfaces:**
- Produces:
  - **TypeScript types** named like the Pydantic models without `Out`:
    `CustomerRow`, `CustomerList`, `HealthBadge`, `Overview`, `HealthReport`,
    `HealthComponent`, `SearchResult`, `Notifications`, `TenantDetail`,
    `TenantProfile`, `TenantUsers`, `DataCoverage`, `Connection`, `Signals`,
    `TenantAuditPage`, `SupportSession`, `DataQualityReport`, `SkuPage`, `ApiMetrics`,
    `ImportPage`, `IntegrationErrorDetail`, `TenantAuditDetail`,
    `PlatformEvent` and `PlatformAuditPage`. Field names stay snake_case, as
    the API sends them.
  - **`CustomerListParams`** and **`AuditParams`**, with every field optional.
  - **`adminKeys`** gains `overview`, `customers(params)`, `customer(id)`,
    `customerTab(id, tab, params?)`, `search(q)`, `notifications`, `health`,
    `audit(params)` and `support(id)`.
  - **`adminApi`** gains `overview`, `customers`, `customer`,
    `customerUsers`, `customerData`, `customerIntegrations`,
    `customerSignals`, `customerAudit`, `search`, `notifications`, `health`,
    `apiMetrics(window)`, `audit`, `activeSupportSession`, `openSupportSession`,
    `endSupportSession`, `dataQuality`, `skus`, `imports`,
    `integrationError` and `auditEntry`. Each takes an optional `signal`. A
    parameter that is `undefined` is left out of the query string.
  - **`AdminFailure`** is one of `{kind: "unavailable"; reason: string}`,
    `{kind: "support_session_required"}`, `{kind: "mfa_required"}`,
    `{kind: "not_found"}` or `{kind: "other"; message: string}`.
  - **`classifyAdminError(error: unknown): AdminFailure`** reads the axios
    error's status and body.

- [ ] **Step 1: Write the failing tests**

```ts
it("classifies a 503 with its reason", () => {
  expect(classifyAdminError(axiosError(503, { detail: "…", reason: "PLATFORM_DATABASE_URL is not configured" })))
    .toEqual({ kind: "unavailable", reason: "PLATFORM_DATABASE_URL is not configured" });
});
it("classifies the support-session 403", () => { /* code support_session_required */ });
it("drops undefined params from the customer list query", () => { /* apiClient.get called with params {health:"red"} only */ });
```

- [ ] **Step 2: Run them and watch them fail**
- [ ] **Step 3: Implement them**
- [ ] **Step 4: Run them and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin-ui): typed client for the console read API` with the two paths.

### Task 18: Shared console components

**Files:**
- Create: `frontend/src/components/admin/AdminQuery.tsx`,
  `HealthBadge.tsx`, `Figure.tsx`, `format.ts` and `testUtils.tsx` (all under
  `components/admin/`)
- Test: `frontend/src/components/admin/AdminQuery.test.tsx`, `HealthBadge.test.tsx`, `format.test.ts`

**Interfaces:**
- Produces:
  - **`AdminQuery<T>({query, title, isEmpty?, empty?, onSupportRequired?,
    children: (data: T) => ReactNode})`**. It wraps `QueryBoundary`, and
    sends errors through `classifyAdminError`:
    - `unavailable` renders `UnavailableState(title, reason)`.
    - `support_session_required` renders `onSupportRequired?.()`, or
      otherwise the text "Open a support session to see this."
    - Anything else renders `ErrorState` with retry.
  - **`HealthBadge({badge, showReasons = true})`** shows a coloured `Badge`
    with the label word, and an icon with `aria-hidden`. Red uses
    `AlertTriangle`, yellow `Clock` and green `CheckCircle2`. The reason texts
    follow as a list.
  - **`Figure({label, value, unit, window, source, unavailableReason?})`**.
    When `value` is `null` it shows "Not available" and the reason. `source`
    sits behind a disclosure, "Where this comes from".
  - **`ObservedAt({at})`** renders "As of 14:05 UTC".
  - **`format.ts`:**
    - `formatUtcDate(iso)` gives "18 Dec 2026".
    - `formatUtcDateTime(iso)` gives "18 Dec 2026, 14:05 UTC".
    - `formatAge(iso, now)` gives "just now", "5 min ago", "3 h ago", "2 days
      ago" or "never" for null.
    - `formatCount(n)` uses `en-IN` grouping.
    - `formatInr(paise)` gives "₹1,00,000".
    - `NONE_YET = "None yet"`.
  - **`renderAdmin(ui, {route = "/admin", path = "/admin/*", me = operator})`**,
    in `testUtils.tsx`. It wraps the UI in a fresh `QueryClient` (no retries),
    a `MemoryRouter`, `Routes` and `AdminPrincipalContext`.

- [ ] **Step 1: Write the failing tests**

```tsx
it("shows the unavailable reason for a 503", async () => { /* screen.getByText("PLATFORM_DATABASE_URL is not configured") */ });
it("renders the support form slot for support_session_required", async () => {});
it("pairs every badge with a word and lists reasons", () => {
  render(<HealthBadge badge={{ level: "red", label: "Needs attention", reasons: [{ code: "past_due", text: "Payment is past due" }] }} />);
  expect(screen.getByText("Needs attention")).toBeInTheDocument();
  expect(screen.getByText("Payment is past due")).toBeInTheDocument();
});
it("formats", () => { expect(formatInr(10000000)).toBe("₹1,00,000"); expect(formatAge(null, now)).toBe("never"); });
it("ObservedAt labels UTC", () => { /* "As of 14:05 UTC" */ });
```

- [ ] **Step 2: Run them and watch them fail**
- [ ] **Step 3: Implement them**
- [ ] **Step 4: Run them and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin-ui): query states, health badge, figures and UTC formatting` with the paths.

### Task 19: Shell navigation, global search and notifications

**Files:**
- Modify: `frontend/src/components/admin/AdminShell.tsx` and `AdminShell.test.tsx`
- Modify: `frontend/src/pages/admin/AdminApp.tsx`. Add the routes `index`,
  `customers`, `customers/:id/:tab?`, `health`, `audit` and `security`. Pages
  that come in later tasks render `NotFoundPage` until they land.
- Create: `frontend/src/components/admin/GlobalSearch.tsx`,
  `NotificationsBell.tsx` and their tests

**Interfaces:**
- **NAV**, in this order: Overview (`LayoutDashboard`), Customers
  (`Building2`), System health (`Activity`), Audit log (`FileText`) and
  Security (`ShieldCheck`).
- **Below `lg`:** use Astryx `AppShell`'s own mobile navigation if it has one.
  Read `npm run astryx -- component AppShell` to check. Otherwise use a
  `Drawer` opened by a `Menu` icon button in the top bar.
- **`GlobalSearch`:**
  - The input is labelled "Search customers and people".
  - `/` focuses it unless focus is already in an input or textarea.
  - It debounces by 200 ms and queries only at 2 or more characters.
  - Results are a list of links to `href`. Escape clears and closes the list.
- **`NotificationsBell`:**
  - A button named `Notifications (${attention})`, using the `Bell` icon. It
    opens a `Popover` listing titles with links.
  - When the list is empty it says "Nothing needs attention."
  - It refetches every 60 s.

- [ ] **Step 1: Write the failing tests**

```tsx
it("lists the five console pages in the nav", () => {});
it("focuses search on / but not while typing elsewhere", async () => {});
it("debounces search by 200 ms and needs two characters", async () => { /* fake timers: 0 calls at 199 ms, 1 at 200 */ });
it("opens a result", async () => { /* click -> location /admin/customers/<id> */ });
it("shows how many notifications need attention", async () => { /* "Notifications (2)" */ });
```

- [ ] **Step 2: Run them and watch them fail**
- [ ] **Step 3: Implement them**
- [ ] **Step 4: Run them and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin-ui): console nav, global search and notifications` with the paths.

### Task 20: Overview page

**Files:**
- Create: `frontend/src/pages/admin/AdminOverview.tsx`, `AdminOverview.test.tsx`
  and `frontend/src/components/admin/SignupsChart.tsx`
- Modify: `frontend/src/pages/admin/AdminApp.tsx`. The index route becomes
  `AdminOverviewPage`.
- Delete: `frontend/src/pages/admin/AdminHome.tsx`. Its "What your role can
  do" card moves to the Security page in Task 24.

**Interfaces:**
- Consumes: Task 17 `adminApi.overview` and Task 18 components.
- **Card sentences, exact.** Each has singular and plural forms, and is
  tested. Each card shows its sentence first, then the figure, then the detail
  behind a disclosure.

| Card | Sentence |
|---|---|
| Customers | `{active} customers are active.` / `1 customer is active.`, then ` {n} trials end this week.` / ` 1 trial ends this week.` only when n > 0 |
| Not counted | `Not counted: {internal} internal, {sandbox} sandbox`. Zero parts and the whole line are left out when they are 0. |
| Sign-ups | `{n} new workspaces in the last 30 days (UTC).`, then the 30-bar chart |
| Revenue | `Monthly revenue from priced plans the team switched on: {formatInr}.`; the disclosure says "From subscriptions, current period", then the contracts list |
| Runs | `{forecast + hybrid} forecasts ran today (UTC). {failed} failed in the last 24 hours.`, with "at least " before each count when `jobs_truncated` |
| Jobs | `{pending} jobs waiting, {stale} stuck.` |
| Models | `{promoted} use a promoted model, {native} use native Chronos‑2, {none} have no forecast yet.` |
| Integrations | `{n} integrations are in error.` or `No integration is in error.` |
| Activity | `{last_7d} customers signed in this week. {dormant} have gone quiet for over 30 days. {never} never signed in.` |

- **Below the cards:**
  - The health strip: one chip per component, with a status word and icon,
    linking to `/admin/health`.
  - Two feeds: "Platform events" (actor, action, time) and "Customer actions"
    (workspace, action, time).
- `ObservedAt` sits under the page title.

- [ ] **Step 1: Write the failing tests**

```tsx
it("leads with sentences, singular and plural", async () => {});
it("says 'at least' when jobs are truncated", async () => {});
it("shows the reason when the read role is off", async () => { /* 503 -> reason text */ });
it("renders 30 sign-up bars with the takeaway first", async () => {});
```

- [ ] **Step 2: Run them and watch them fail**
- [ ] **Step 3: Implement them**
- [ ] **Step 4: Run them and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin-ui): overview page, sentence first` with the paths.

### Task 21: Customers page

**Files:**
- Create: `frontend/src/pages/admin/AdminCustomers.tsx`, `AdminCustomers.test.tsx`
- Modify: `frontend/src/pages/admin/AdminApp.tsx`

**Interfaces:**
- **State lives in the URL search params:** `q`, `industry`, `status`,
  `plan`, `health`, `activity`, `kind`, `sort` and `page`. Search input is
  debounced by 200 ms.
- **Filters** are Astryx `Selector`s and wrap on narrow screens. The kind
  choices are Customers, Internal and Sandbox.
- **Table columns** follow §10.3:
  - Name, which shows the slug under the display name.
  - Industry and Plan.
  - Status.
  - Health, a `HealthBadge` with its reasons.
  - Users, shown as `3 / 10`, or `3 / no limit`.
  - Active SKUs, shown the same way.
  - Last login, as `formatAge`.
  - Last data, from `last_sale_at`.
  - Last forecast.
  - Model, which reads "Promoted", "Native Chronos‑2" or "No forecast yet".
- The table scrolls in its own region. Clicking a row, or pressing Enter on
  it, opens `/admin/customers/{id}`.
- `Pagination` sits under the table, and the "Not counted" line under that.
- The empty state reads "No customers match these filters."

- [ ] **Step 1: Write the failing tests**

```tsx
it("sends filters from the URL and writes changes back", async () => {});
it("opens a customer from its row", async () => {});
it("shows limits as used / allowed", async () => { /* "3 / 10", "120 / no limit" */ });
it("shows the empty state", async () => {});
```

- [ ] **Step 2: Run them and watch them fail**
- [ ] **Step 3: Implement them**
- [ ] **Step 4: Run them and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin-ui): customers list with filters and health` with the paths.

### Task 22: Customer detail, with the Overview, Users, Integrations and Signals tabs

**Files:**
- Create: `frontend/src/pages/admin/AdminCustomer.tsx`, and under
  `frontend/src/pages/admin/customer/`: `OverviewTab.tsx`, `UsersTab.tsx`,
  `IntegrationsTab.tsx`, `SignalsTab.tsx` and `errorCodes.ts`, each with its
  test
- Modify: `frontend/src/pages/admin/AdminApp.tsx`

**Interfaces:**
- **`AdminCustomer`** reads `:id` and `:tab`, which defaults to `overview`.
  The heading is the display name, plus the industry and status. `TabList`
  shows the tabs built so far: Overview, Users, Integrations and Signals.
  Task 23 adds Data and Activity & audit.
- **The Overview tab** shows:
  - the profile in a `MetadataList`;
  - the `HealthBadge`;
  - the summary figures (users, SKUs, sales and dates, last forecast, model
    status);
  - `ObservedAt`.
  When `summary` is `null`, it shows `UnavailableState` with
  `summary_unavailable_reason`, and the profile still renders.
- **The Users tab** has a members table and a pending invites table. Empty
  values read "None yet".
- **The Integrations tab** shows the provider, status, last sync, error code
  and since. **`ERROR_CODE_TEXT`**, in `errorCodes.ts`, gives a plain meaning
  for each of the 13 §8 codes, for example `timeout` → "The provider took too
  long to answer". An error row whose `error_code` is `null` reads "code not
  recorded".
- **The Signals tab** shows a type × status count table, the total, the last
  30 days and the last arrival.

- [ ] **Step 1: Write the failing tests**

```tsx
it("keeps the profile when the summary is unavailable", async () => {});
it("switches tabs through the URL", async () => {});
it("explains error codes in plain words and marks missing codes", async () => {});
it("shows None yet for a customer with no data", async () => {});
```

- [ ] **Step 2: Run them and watch them fail**
- [ ] **Step 3: Implement them**
- [ ] **Step 4: Run them and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin-ui): customer detail with overview, users, integrations and signals` with the paths.

### Task 23: Support mode, the Data tab and the Activity & audit tab

**Files:**
- Create: `frontend/src/components/admin/SupportBanner.tsx` and
  `SupportSessionForm.tsx`; `frontend/src/pages/admin/customer/DataTab.tsx`
  and `ActivityTab.tsx`. Each gets a test.
- Modify: `frontend/src/pages/admin/AdminCustomer.tsx`. It adds the tabs and
  the banner.
- Modify: `frontend/src/pages/admin/customer/IntegrationsTab.tsx`. It adds the
  error-text button.

**Interfaces:**
- **`SupportSessionForm({tenantId, workspaceName, onOpened})`:**
  - The reason field is a `TextArea` labelled "Why do you need to see this
    customer's data?". Its help text is "The customer sees this reason in
    their own audit log." Submit stays disabled until the reason has 10 or more
    characters.
  - The duration selector offers 15, 30, 60 (the default) and 120 minutes.
  - The button reads "Open support session".
  - Before posting, a confirm `Dialog` says: "You will see {workspace}'s SKUs,
    sales, imports, error messages and audit values for {n} minutes. This is
    recorded in both audit logs."
- **`SupportBanner({session, workspaceName, onEnd})`:**
  - It sticks under the top bar. It reads `SUPPORT MODE · {workspace} · ends
    in mm:ss`, with an "End session" button, and ticks every second.
  - At expiry it reads "Support session ended" and invalidates
    `adminKeys.support(id)` and every gated query.
- **The Data tab** shows coverage figures, always visible: counts, dates,
  weeks covered (a warning below 12), last import, and the quality
  score and grade. Under them are three gated sections, each an `AdminQuery`
  whose `onSupportRequired` renders `SupportSessionForm`:
  - "Data quality findings";
  - "SKUs", searchable and paged;
  - "Import history".
- **The Activity & audit tab** shows the audit table (action, entity, user,
  time) with an action filter. A row with `has_values` has a "Show values"
  button. It opens a `Dialog` that shows `old_value` and `new_value` as
  formatted JSON, gated in the same way.
- **The Integrations tab:** a row with `has_error_detail` gets a "Read the
  error message" button, which opens a gated `Dialog`.

- [ ] **Step 1: Write the failing tests**

```tsx
it("keeps submit disabled until the reason has 10 characters", async () => {});
it("confirms before opening and shows the banner", async () => {});
it("flips to ended at expiry and asks again", async () => {
  // fake timers past expires_at -> "Support session ended"; the gated section shows the form again
});
it("shows the form instead of a gated section without a session", async () => {});
it("ends the session from the banner", async () => {});
```

- [ ] **Step 2: Run them and watch them fail**
- [ ] **Step 3: Implement them**
- [ ] **Step 4: Run them and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin-ui): support mode with gated data, error text and audit values` with the paths.

### Task 24: System health, the Audit log and the Security page's access card

**Files:**
- Create: `frontend/src/pages/admin/AdminHealth.tsx` and `AdminAudit.tsx`, with tests
- Modify: `frontend/src/pages/admin/AdminSecurity.tsx`. Add the "What your
  role can do" card from the deleted `AdminHome`.
- Modify: `frontend/src/components/admin/AdminShell.test.tsx` and
  `frontend/src/pages/admin/AdminApp.tsx`

**Interfaces:**
- **Health:**
  - The page leads with "Everything is working." or "{n} parts need a look."
    The count includes components that are `down` or `degraded`.
  - Then one row per component: the name, a status word and icon ("Working",
    "Needs a look", "Down", "Not set up"), the reason, the latency and
    "Checked {time} UTC".
  - A "Check again" button refetches.
  - Under the list is the "API speed and errors" chart from `apiMetrics`. A
    `SegmentedControl` picks the window: last hour, 24 hours or 7 days. The
    takeaway comes first: "In the last hour, 95 % of requests finished within
    {p95} ms, and {rate} % failed with a server error." It has two lines with
    units, p95 in ms and the 5xx rate in %. They are labelled "Estimated from
    latency buckets, all API instances". Empty steps are gaps, not zeros. A
    503 shows the reason.
- **Audit log:**
  - The filters are action (text), outcome (`Selector`), from and to
    (`DateInput`, read as UTC days), and workspace, taken from `?tenant=`.
    The customer page links here with it set.
  - The table shows time, the actor's email and role, the action, the target,
    the workspace, the outcome as a word with an icon, and the details behind
    a disclosure.
  - It pages with `Pagination`.

- [ ] **Step 1: Write the failing tests**

```tsx
it("leads with the overall sentence and lists every component", async () => {});
it("shows not set up with its reason", async () => {});
it("leads the API chart with its takeaway and switches windows", async () => {});
it("filters the audit log by outcome and keeps it in the URL", async () => {});
it("lists what the role can do on the security page", async () => {});
```

- [ ] **Step 2: Run them and watch them fail**
- [ ] **Step 3: Implement them**
- [ ] **Step 4: Run them and watch them pass**
- [ ] **Step 5: Commit**

`feat(admin-ui): system health with API speed, audit log and role summary` with the paths.

---

## Task 25: Verify, review, report and push

**Files:**
- Create: `docs/audit/2026-11-27-platform-admin-console/m2.md` and screenshots
  in `docs/audit/2026-11-27-platform-admin-console/m2/`
- Modify: `docs/superpowers/plans/2026-11-27-platform-admin-console-index.md`.
  Mark M2 as written and done.

- [ ] **Step 1: Run the backend gates**

```bash
cd backend && uv run --locked --no-sync ruff check app && uv run --locked --no-sync ruff format --check app \
  && uv run --locked --no-sync mypy app
cd .. && uvx --from "bandit[toml]" bandit -r backend/app backend/ml/sanket_ml -ll -ii -x '**/tests/**'
cd backend
env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest -q
```

Expected: no lint, format or type errors, and no new bandit findings. pytest
passes everything: the 1,959 from M1, plus M2's tests.

- [ ] **Step 2: Run a migration round trip on a scratch database**

Upgrade to head (0050), downgrade to 0043, then upgrade to head again.
Expected: every step succeeds.

- [ ] **Step 3: Run the frontend gates**

```bash
cd frontend && npm run typecheck && npm run lint && npx vitest run --reporter=dot && npm run build && npm run check:admin-chunk
```

Expected: everything green. Lint shows no new warnings over M1's 5. The admin
chunk is absent from the customer entry, and its size is recorded.

- [ ] **Step 4: Stop and ask before migrating the dev database**

The live walk needs `sanket_recovered_20261026` at 0050. Ask the user. On a
yes, back up first to `backups/sanket_recovered_20261026-pre0050-<date>.dump`,
then migrate with `MIGRATION_DATABASE_URL`. Set the `sanket_platform_read`
password and `PLATFORM_DATABASE_URL` in the git-ignored local env only.

- [ ] **Step 5: Do the live walk**

Run the stack with `sanket-dev-stack-alt` (API 8020, web 5180). Sign in as
`operator@sanket-dev.com`. In the Browser pane, visit Overview, Customers, a
customer's six tabs, System health (with the API chart) and the Audit log. Then:
- open a support session and view the Data tab's gated sections;
- end the session;
- confirm the audit log lists the open and the end.
Screenshot every page at 390, 768, 1280 and 1536 px. Then sign in as a
customer and confirm `/admin` shows the 404 page. Record what you saw, not
what you expected, including anything broken.

- [ ] **Step 6: Review**

Run `superpowers:requesting-code-review` over `git diff 18736a8..HEAD`. Fix
the findings test-first, and list each ruling in m2.md.

- [ ] **Step 7: Write `m2.md`**

It covers what was built, every gate's real output, the decisions (this plan's
list), the screenshots, deferred minors, and the open item: the dev DB at 0050
only if the user approved it.

- [ ] **Step 8: Commit, scan and push**

Commit m2.md, the screenshots and the index change as `docs(admin): M2
verification report`. Then run the secret scan over the commits to be pushed:

```bash
git diff origin/feat/platform-admin-console-v2..HEAD | grep -n -E 'rzp_live_|BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}|sanket_platform_read:[^@]+@'
```

Expected: no output. Then run `git push origin feat/platform-admin-console-v2`
(no force).
