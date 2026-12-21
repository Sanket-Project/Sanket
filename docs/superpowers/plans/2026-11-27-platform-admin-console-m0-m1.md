# Platform admin console v2, M0 and M1 implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land the 19 Nov baseline, cut `feat/platform-admin-console-v2`, and
build the console's security foundation:
- migrations 0044–0047;
- the platform roles and capability functions, with their startup probe;
- operator authorization with MFA;
- the fail-closed platform audit writer;
- the cross-tenant read wrapper and the bootstrap CLI;
- `/api/v1/admin/me` and `/session`;
- a lazily loaded `/admin` shell with sign-in, MFA enrolment and a 404 for
  non-operators.

**Architecture:** Operators are users of the one `account_kind='operator'`
workspace who hold an active `platform_admins` row. Every `/api/v1/admin`
request resolves that through the `sanket_platform_principal` definer function.
Cross-tenant reads go only through `services/admin/platform_read.py`, on the
`sanket_platform_read` login role. Platform writes go through
`sanket_platform_writer` functions inside the action's own transaction.

**Tech Stack:** Python 3.11+, FastAPI, SQLAlchemy 2 async with asyncpg,
Alembic, PostgreSQL 16 with RLS, pytest with testcontainers; React 19.3.1,
TypeScript, Vite, Astryx 0.7.14, TanStack Query, Firebase JS SDK 11, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-27-platform-admin-console-design.md`.
Read §2–§9 before starting. Section numbers below refer to it.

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
- **The 404 body for non-operators is exactly `{"detail": "Not Found"}`.** That
  is FastAPI's body for an unknown route.
- **Customer roles** are `owner`, `admin`, `analyst`, `viewer` and
  `api_service`. **Platform roles** are `support`, `admin` and `super_admin`.
- **Defaults:**
  - the operator slug is `sanket-platform` (`PLATFORM_OPERATOR_TENANT_SLUG`);
  - the support session cap is 120 minutes;
  - API metrics retention is 14 days;
  - MFA is required in production, and production refuses `false`.
- **Frontend:**
  - Icons come only from `@/components/ui/icons`.
  - Use Astryx components (pinned 0.7.14) inside `AstryxScope`.
  - Loading, error and unavailable states use `components/ui/StateViews`.
  - No new npm or Python dependencies.
- **Never commit** `.env` files, `backups/`, `.claude/settings.local.json`,
  credentials, or any file that holds a secret.
- **Commits are pathspec only.** Never use `git add -A`, `git add .` or
  `git commit -a`. New files need `git add -- <paths>` first.
  - Before every commit, `git diff --cached --name-only` must show only the
    user's own staged paths: on 2026-11-27 that was
    `backups/backend.env.before-timeout`. Leave them staged and untouched.
  - Every commit uses this exact form:

    ```bash
    git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
      commit -m "<conventional message>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- <paths>
    ```
- **Backend test command:**

  ```bash
  cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest <targets> -q
  ```

  Docker Desktop must be running first (`docker info`). Each test session builds
  its schema with `alembic upgrade head` in a disposable container, so a new
  migration is exercised as soon as the file exists.
- **Frontend unit test command:**

  ```bash
  cd frontend && npx vitest run <files> --reporter=dot
  ```
- **Push target and branch rules.** Push only `feat/platform-admin-console-v2`
  to `origin`. Never force-push. Never push to `main` or `codex/ai-phase-2`.
  No PR unless the user asks.

---

## Milestone M0: baseline

### Task 0.1: Inventory the 19 Nov work and propose commit groups (stop for approval)

**Files:**
- Create (scratch only): `$SCRATCH/wip-status.txt` and `$SCRATCH/wip-groups.md`.
  `$SCRATCH` is the session scratchpad. Nothing in this task touches the
  repository.

- [ ] **Step 1: Capture the working tree**

```bash
cd /c/Users/admin/Desktop/Prisma
git status --porcelain=v1 -uall > "$SCRATCH/wip-status.txt"
wc -l < "$SCRATCH/wip-status.txt"
git diff --cached --name-only
git log --oneline -1
```

Expected: about 500 lines. The cached list shows only the user's own staged
path(s). HEAD is `211c785` or later.

- [ ] **Step 2: Sort every path into an area**

For each path, run `git diff --stat HEAD -- <path>`, or for untracked files read
the file. Assign each path to exactly one group:

| Group | Contents |
|---|---|
| G1 identity and scheduler capabilities | `backend/alembic/versions/0040_identity_capabilities.py`, `0041_buying_sheet_scheduler.py` and `0043_model_release_admin.py`; `app/core/database.py`; `app/config.py`; every caller moved from `session_no_rls()` to `lookup_tenant` / `worker_tenant_ids` / `email_registered`; their tests (`test_rls_capabilities.py`, `test_worker_tenant_scope.py`, and so on) |
| G2 Release Admin | `app/routers/release_admin.py`, `app/services/release_admin.py`, `backend/ml/sanket_ml/inference/release_worker.py`, `frontend/src/pages/ReleaseAdmin.tsx`, `frontend/src/components/release-admin/`, `frontend/src/api/releaseAdmin.ts`, `e2e/release-admin.spec.ts`, `tests/test_release_admin.py`, `docs/audit/2026-11-19-release-admin-readiness.md` |
| G3 buying-sheet send | buying-sheet scheduler and send code and tests |
| G4 deploy pipeline | `.github/workflows/*`, `infra/kubernetes/**`, `backend/Dockerfile` and other Dockerfiles, `infra/kubernetes/render_release.py`, `check_release_secrets.py` and their tests |
| G5 frontend stack | `frontend/package.json`, `frontend/package-lock.json`, and the source edits that only adapt to React 19, Astryx or StyleX |
| G6 other, listed by area | everything else. The user decides each one. |

A file that carries two areas goes in the group whose behaviour it changes most.
Name it in the proposal so the user can decide.

- [ ] **Step 3: Run the secret check over every candidate path**

```bash
cut -c4- "$SCRATCH/wip-status.txt" | grep -Ev '(^|/)\.env|^backups/|settings\.local\.json|credentials.*\.json|\.pem$' > "$SCRATCH/candidates.txt"
xargs -a "$SCRATCH/candidates.txt" -d '\n' grep -l -E 'rzp_live_|BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}' 2>/dev/null
xargs -a "$SCRATCH/candidates.txt" -d '\n' grep -n -i -E '(password|secret|token)[a-z_]*\s*[:=]\s*\S{12,}' 2>/dev/null | head -50
```

Expected: the first command prints nothing. Read every line the second one
prints: fixture constants such as `GoodPass123!` in tests are fine, and real
credentials are not. A file with a real secret is excluded from every group and
reported to the user.

- [ ] **Step 4: Write the proposal and stop**

Write `$SCRATCH/wip-groups.md` with:
- one table per group, listing paths and line counts;
- the proposed conventional-commit message for each group;
- the excluded paths, with the reason for each;
- the three deleted root PDFs, as their own question.

Show it to the user and ask for an explicit yes per group. **Do not commit
anything until the user approves.** G1 must stay one commit, because 0040
without its code makes every login find no user (the 495ba27 revert).

### Task 0.2: Land the approved groups

**Files:** exactly the paths the user approved, group by group.

- [ ] **Step 1: Commit each approved group in the approved order (G1 first)**

```bash
cd /c/Users/admin/Desktop/Prisma
git diff --cached --name-only                    # user's own staged paths only
git add -- <the group's untracked paths>
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "<approved message>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- <every path in the group>
git show --stat --format='%h %an <%ae> | %cn <%ce> | %s' HEAD | head -5
```

Expected: the author and committer line reads `Baltej Goud
<242931585+baltejgoud@users.noreply.github.com>`, and the file list matches the
group.

- [ ] **Step 2: Verify the committed tree stands alone**

```bash
git worktree add "$SCRATCH/verify-baseline" HEAD
cd "$SCRATCH/verify-baseline/backend" && uv run --locked alembic heads && uv run --locked python -c "import app.main; print('import ok')"
cd /c/Users/admin/Desktop/Prisma && git worktree remove --force "$SCRATCH/verify-baseline"
```

Expected: `0043 (head)` and `import ok`. If either fails, a group is missing a
file. Report it to the user and fix it with an additional pathspec commit,
never by amending.

- [ ] **Step 3: Report what is left**

Run `git status --short | wc -l` and list the paths still uncommitted, with the
reason for each (excluded, declined by the user, or secret).

### Task 0.3: Cut the branch and commit the design documents

**Files:**
- Commit: `docs/superpowers/specs/2026-11-27-platform-admin-console-design.md`
- Commit: `docs/superpowers/specs/2026-09-10-platform-admin-console-design.md`
  (the superseded banner)
- Commit: `docs/superpowers/plans/2026-11-27-platform-admin-console-index.md`
- Commit: `docs/superpowers/plans/2026-11-27-platform-admin-console-m0-m1.md`
- Commit: `docs/strategy/platform-admin-console-build-prompt.md`

- [ ] **Step 1: Create the branch from the baseline**

```bash
cd /c/Users/admin/Desktop/Prisma
git switch -c feat/platform-admin-console-v2 upgrade/2026-11-18-models
git branch --show-current
```

Expected: `feat/platform-admin-console-v2`. The old
`feat/platform-admin-console` branch is not touched.

- [ ] **Step 2: Commit the documents**

```bash
P="docs/superpowers/specs/2026-11-27-platform-admin-console-design.md docs/superpowers/specs/2026-09-10-platform-admin-console-design.md docs/superpowers/plans/2026-11-27-platform-admin-console-index.md docs/superpowers/plans/2026-11-27-platform-admin-console-m0-m1.md docs/strategy/platform-admin-console-build-prompt.md"
git add -- $P
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "docs(admin): platform admin console v2 design and M0/M1 plan" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 0.4: Record the baseline results

**Files:**
- Create: `docs/audit/2026-11-27-platform-admin-console/baseline.md`

- [ ] **Step 1: Check the ports and Docker**

```bash
docker info --format '{{.ServerVersion}}'
netstat -ano | grep -E ':(8000|8001|8010|5173) ' | grep LISTEN
```

Record which process IDs own each port. A stack you did not start invalidates a
live test. Stop it, or ask the user first.

- [ ] **Step 2: Run the backend suite in the background**

```bash
cd /c/Users/admin/Desktop/Prisma/backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest -q --tb=line -p no:cacheprovider > "$SCRATCH/baseline-backend.txt" 2>&1; tail -5 "$SCRATCH/baseline-backend.txt"
```

Expected: a pass/fail summary line. Keep the failing test IDs.

- [ ] **Step 3: Run the frontend checks**

```bash
cd /c/Users/admin/Desktop/Prisma/frontend
npm run typecheck > "$SCRATCH/baseline-typecheck.txt" 2>&1; echo "typecheck exit $?"
npm run lint > "$SCRATCH/baseline-lint.txt" 2>&1; echo "lint exit $?"
npx vitest run --reporter=dot > "$SCRATCH/baseline-vitest.txt" 2>&1; tail -6 "$SCRATCH/baseline-vitest.txt"
npm run build > "$SCRATCH/baseline-build.txt" 2>&1; echo "build exit $?"
```

- [ ] **Step 4: Run the existing Chromium suites**

```bash
npx playwright test --list | tail -3
npx playwright test chart-readability.spec.ts sku-board.spec.ts workspace-controls.spec.ts quick-actions.spec.ts premium-minimal.spec.ts release-admin.spec.ts --reporter=list > "$SCRATCH/baseline-e2e.txt" 2>&1; tail -8 "$SCRATCH/baseline-e2e.txt"
grep -E '✘|failed' "$SCRATCH/baseline-e2e.txt" | sort -u > "$SCRATCH/baseline-e2e-failures.txt"
```

19 Nov recorded 105 passed and 22 failed. Record today's real numbers and the
failing test names.

- [ ] **Step 5: Write `baseline.md` and commit**

The file records:
- the date and HEAD SHA;
- each command;
- the pass, fail and skip counts;
- every failing test ID (backend and E2E) and each lint warning count;
- the port owners;
- anything that could not run, and why.

```bash
cd /c/Users/admin/Desktop/Prisma
git add -- docs/audit/2026-11-27-platform-admin-console/baseline.md
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "docs(audit): record platform console baseline test results" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- docs/audit/2026-11-27-platform-admin-console/baseline.md
```

---

## Milestone M1: foundation

### Task 1.1: Platform settings

**Files:**
- Modify: `backend/app/config.py` (fields next to `scheduler_database_url`; a
  validator after `reject_weak_secrets_in_production`; a property after
  `is_development`)
- Modify: `backend/.env.example`
- Test: `backend/tests/test_platform_config.py`

**Interfaces:**
- Produces:
  - the fields `Settings.platform_operator_tenant_slug: str`,
    `platform_database_url: str | None`,
    `platform_admin_require_mfa: bool | None`,
    `platform_support_session_max_minutes: int` and
    `platform_api_metrics_retention_days: int`;
  - the property `Settings.platform_mfa_required -> bool`.

- [ ] **Step 1: Write the failing test**

```python
"""Platform console settings: MFA is mandatory in production."""

import pytest

from app.config import Settings
from tests.test_production_secret_refusal import STRONG


def production(**overrides) -> Settings:
    return Settings(_env_file=None, **{**STRONG, **overrides})


def test_platform_defaults():
    settings = Settings(_env_file=None, app_env="development")
    assert settings.platform_operator_tenant_slug == "sanket-platform"
    assert settings.platform_database_url is None
    assert settings.platform_support_session_max_minutes == 120
    assert settings.platform_api_metrics_retention_days == 14
    assert settings.platform_mfa_required is False


def test_production_requires_mfa_when_unset():
    assert production().platform_mfa_required is True


def test_production_refuses_disabling_mfa():
    with pytest.raises(ValueError, match="PLATFORM_ADMIN_REQUIRE_MFA"):
        production(platform_admin_require_mfa=False)


def test_development_may_opt_in_to_mfa():
    settings = Settings(_env_file=None, app_env="development", platform_admin_require_mfa=True)
    assert settings.platform_mfa_required is True


@pytest.mark.parametrize("minutes", [0, 121])
def test_support_session_cap_is_bounded(minutes):
    with pytest.raises(ValueError):
        Settings(_env_file=None, platform_support_session_max_minutes=minutes)


@pytest.mark.parametrize("days", [0, 91])
def test_metrics_retention_is_bounded(days):
    with pytest.raises(ValueError):
        Settings(_env_file=None, platform_api_metrics_retention_days=days)
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_config.py -q`
Expected: FAIL with `AttributeError: 'Settings' object has no attribute 'platform_operator_tenant_slug'`.

- [ ] **Step 3: Implement**

In `app/config.py`, directly below `scheduler_database_url: str | None = None`:

```python
    # ── Platform admin console (docs/superpowers/specs/2026-11-27-…) ───────
    # The one operator workspace's slug; signup may never claim it.
    platform_operator_tenant_slug: str = "sanket-platform"
    # sanket_platform_read login role. It may only EXECUTE the reviewed
    # sanket_platform_* functions. Required in production.
    platform_database_url: str | None = None
    # Unset means required in production, off elsewhere. Production refuses false.
    platform_admin_require_mfa: bool | None = None
    platform_support_session_max_minutes: int = Field(default=120, ge=1, le=120)
    platform_api_metrics_retention_days: int = Field(default=14, ge=1, le=90)
```

After `reject_weak_secrets_in_production`:

```python
    @model_validator(mode="after")
    def require_platform_mfa_in_production(self) -> Settings:
        """Platform operators can reach every customer's metadata: no opt-out."""
        if self.app_env == "production" and self.platform_admin_require_mfa is False:
            raise ValueError(
                "PLATFORM_ADMIN_REQUIRE_MFA=false is not allowed in production; "
                "platform operators must sign in with a second factor"
            )
        return self
```

After `is_development`:

```python
    @property
    def platform_mfa_required(self) -> bool:
        if self.platform_admin_require_mfa is None:
            return self.is_production
        return self.platform_admin_require_mfa
```

Append to `backend/.env.example`:

```dotenv
# ── Platform admin console ───────────────────────────────────────────────
# Operator workspace slug (reserved; signup cannot claim it).
PLATFORM_OPERATOR_TENANT_SLUG=sanket-platform
# Login role sanket_platform_read. It can only EXECUTE sanket_platform_* functions.
# Set its password with: ALTER ROLE sanket_platform_read PASSWORD '...';
# Required in production; unset locally means cross-customer views say "unavailable".
PLATFORM_DATABASE_URL=
# Unset: required in production, off elsewhere. Production refuses false.
PLATFORM_ADMIN_REQUIRE_MFA=
PLATFORM_SUPPORT_SESSION_MAX_MINUTES=120
PLATFORM_API_METRICS_RETENTION_DAYS=14
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_config.py tests/test_production_secret_refusal.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
git add -- backend/tests/test_platform_config.py
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): platform console settings with mandatory production MFA" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/config.py backend/.env.example backend/tests/test_platform_config.py
```

### Task 1.2: Migration 0044, part 1: workspace kind, plus test fixtures

**Files:**
- Create: `backend/alembic/versions/0044_platform_identity.py`
- Create: `backend/tests/platform_fixtures.py`
- Test: `backend/tests/test_platform_identity_migration.py`

**Interfaces:**
- Produces:
  - the column `tenants.account_kind` (enum `tenant_account_kind`);
  - the index `uq_tenants_single_operator`;
  - the trigger `trg_tenants_account_kind_guard`.
- Produces these fixtures (import them into a test module to use them):
  - `operator_tenant -> uuid.UUID`, the one operator workspace, created if
    absent;
  - `make_operator(role="admin", *, active=True) -> (user_id, email)`;
  - `operator_headers(role="admin", *, active=True) -> (user_id, headers)`;
  - `customer_headers(role) -> (tenant_id, user_id, headers)`;
  - `platform_db -> Database`, connected as `sanket_platform_read` (used from
    Task 1.8).
- The constant `OPERATOR_PASSWORD`.

- [ ] **Step 1: Write the fixtures module**

`backend/tests/platform_fixtures.py`:

```python
"""Fixtures for platform-console tests.

The schema allows exactly one operator workspace, and the test database lives
for the whole session, so `operator_tenant` creates it once and reuses it.
Each test gets fresh operator users. Import the fixtures you need into the test
module, for example `from tests.platform_fixtures import operator_headers  # noqa: F401`.
"""

from __future__ import annotations

import uuid

import pytest_asyncio
from sqlalchemy import text

from app.config import get_settings
from app.core.security import hash_password

OPERATOR_PASSWORD = "OperatorPass123!"  # noqa: S105 - disposable test container only


@pytest_asyncio.fixture
async def operator_tenant(db_session) -> uuid.UUID:
    existing = await db_session.scalar(text("SELECT id FROM tenants WHERE account_kind = 'operator'"))
    if existing is not None:
        return existing
    tenant_id = uuid.uuid4()
    await db_session.execute(
        text(
            "INSERT INTO tenants (id, slug, display_name, tier, status, industry, account_kind) "
            "VALUES (:id, :slug, 'SANKET Platform', 'enterprise', 'active', 'fashion', 'operator')"
        ),
        {"id": tenant_id, "slug": get_settings().platform_operator_tenant_slug},
    )
    await db_session.commit()
    return tenant_id


@pytest_asyncio.fixture
async def make_operator(db_session, operator_tenant):
    async def _make(role: str | None = "admin", *, active: bool = True) -> tuple[uuid.UUID, str]:
        user_id = uuid.uuid4()
        email = f"op-{user_id.hex[:12]}@sanket.test"
        await db_session.execute(
            text(
                "INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, "
                "active_industry, is_active) VALUES (:id, :t, :e, :h, 'Synthetic operator', "
                "'owner', 'fashion', TRUE)"
            ),
            {"id": user_id, "t": operator_tenant, "e": email,
             "h": hash_password(OPERATOR_PASSWORD, get_settings())},
        )
        if role is not None:
            await db_session.execute(
                text(
                    "INSERT INTO platform_admins (user_id, role, is_active) "
                    "VALUES (:u, CAST(:r AS platform_role), :a)"
                ),
                {"u": user_id, "r": role, "a": active},
            )
        await db_session.commit()
        return user_id, email

    return _make


@pytest_asyncio.fixture
async def operator_headers(client, make_operator):
    async def _headers(role: str | None = "admin", *, active: bool = True):
        user_id, email = await make_operator(role, active=active)
        response = await client.post(
            "/api/v1/auth/dev-login",
            json={"email": email, "password": OPERATOR_PASSWORD,
                  "tenant_slug": get_settings().platform_operator_tenant_slug},
        )
        assert response.status_code == 200, response.text
        return user_id, {"Authorization": f"Bearer {response.json()['access_token']}"}

    return _headers


@pytest_asyncio.fixture
async def customer_headers(client, db_session, make_tenant):
    async def _headers(role: str):
        tenant_id = await make_tenant()
        slug = await db_session.scalar(text("SELECT slug FROM tenants WHERE id = :t"), {"t": tenant_id})
        user_id = uuid.uuid4()
        email = f"{role}-{user_id.hex[:12]}@customer.test"
        await db_session.execute(
            text(
                "INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, "
                "active_industry, is_active) VALUES (:id, :t, :e, :h, 'Synthetic customer', "
                "CAST(:role AS user_role), 'fashion', TRUE)"
            ),
            {"id": user_id, "t": tenant_id, "e": email, "role": role,
             "h": hash_password(OPERATOR_PASSWORD, get_settings())},
        )
        await db_session.commit()
        response = await client.post(
            "/api/v1/auth/dev-login",
            json={"email": email, "password": OPERATOR_PASSWORD, "tenant_slug": slug},
        )
        assert response.status_code == 200, response.text
        return tenant_id, user_id, {"Authorization": f"Bearer {response.json()['access_token']}"}

    return _headers


@pytest_asyncio.fixture
async def platform_db(app_role_db, db_session):
    """A Database whose platform engine connects as sanket_platform_read."""
    from sqlalchemy.engine import make_url

    from app.core.database import Database

    password = uuid.uuid4().hex
    await db_session.execute(text(f"ALTER ROLE sanket_platform_read PASSWORD '{password}'"))
    await db_session.commit()
    url = make_url(app_role_db._settings.database_url).set(
        username="sanket_platform_read", password=password
    )
    settings = app_role_db._settings.model_copy(
        update={"platform_database_url": url.render_as_string(hide_password=False)}
    )
    db = Database(settings)
    try:
        yield db
    finally:
        await db.close()
```

- [ ] **Step 2: Write the failing test**

`backend/tests/test_platform_identity_migration.py`:

```python
"""Migration 0044: workspace kinds, platform roles, platform audit, support sessions."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError

from tests.platform_fixtures import operator_tenant  # noqa: F401


async def test_new_workspaces_are_customers_and_sandbox_is_backfilled(db_session, make_tenant):
    tenant_id = await make_tenant()
    kind = await db_session.scalar(text("SELECT account_kind::text FROM tenants WHERE id = :t"), {"t": tenant_id})
    assert kind == "customer"
    sandbox = await db_session.scalar(text("SELECT account_kind::text FROM tenants WHERE slug = 'sandbox'"))
    assert sandbox == "sandbox"


async def test_only_one_operator_workspace_can_exist(db_session, operator_tenant):
    with pytest.raises(IntegrityError):
        await db_session.execute(
            text(
                "INSERT INTO tenants (id, slug, display_name, tier, status, industry, account_kind) "
                "VALUES (:id, :slug, 'Second operator', 'enterprise', 'active', 'fashion', 'operator')"
            ),
            {"id": uuid.uuid4(), "slug": f"second-operator-{uuid.uuid4().hex[:8]}"},
        )
    await db_session.rollback()


async def test_app_role_cannot_change_its_workspace_kind(app_role_db, make_tenant):
    tenant_id = await make_tenant()
    with pytest.raises(DBAPIError, match="platform CLI"):
        async with app_role_db.session(str(tenant_id)) as session:
            await session.execute(
                text("UPDATE tenants SET account_kind = 'internal' WHERE id = :t"), {"t": tenant_id}
            )


async def test_app_role_cannot_create_an_operator_workspace(app_role_db):
    tenant_id = uuid.uuid4()
    with pytest.raises(DBAPIError, match="platform CLI"):
        async with app_role_db.session(str(tenant_id)) as session:
            await session.execute(
                text(
                    "INSERT INTO tenants (id, slug, display_name, tier, status, industry, account_kind) "
                    "VALUES (:id, :slug, 'Forged', 'growth', 'active', 'fashion', 'operator')"
                ),
                {"id": tenant_id, "slug": f"forged-{tenant_id.hex[:8]}"},
            )
```

- [ ] **Step 3: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_identity_migration.py -q`
Expected: FAIL. `column "account_kind" does not exist`.

- [ ] **Step 4: Implement the migration's first part**

`backend/alembic/versions/0044_platform_identity.py`:

```python
"""Platform operator identity, platform audit and support sessions (spec §4, §6, §7).

Adds the workspace kind (at most one operator workspace), platform roles, the
append-only platform audit log and support sessions. sanket_app has no grant on
the platform tables; it reaches them only through the writer functions, which
re-check the acting operator on every call.
"""

# ruff: noqa: S608 -- SQL contains only fixed migration identifiers.
from alembic import op

revision = "0044"
down_revision = "0043"
branch_labels = None
depends_on = None


def _workspace_kind_up() -> None:
    op.execute("CREATE TYPE tenant_account_kind AS ENUM ('customer', 'operator', 'sandbox', 'internal')")
    op.execute("ALTER TABLE tenants ADD COLUMN account_kind tenant_account_kind NOT NULL DEFAULT 'customer'")
    op.execute(
        "CREATE UNIQUE INDEX uq_tenants_single_operator ON tenants (account_kind) "
        "WHERE account_kind = 'operator'"
    )
    op.execute("UPDATE tenants SET account_kind = 'sandbox' WHERE slug = 'sandbox'")
    # The app role may create customers and must never change a kind: only the
    # platform CLI (migration credential) may.
    op.execute("""CREATE FUNCTION tenants_account_kind_guard() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
        BEGIN
            IF current_user = 'sanket_app' AND NEW.account_kind IS DISTINCT FROM
               (CASE WHEN TG_OP = 'INSERT' THEN 'customer'::tenant_account_kind
                     ELSE OLD.account_kind END) THEN
                RAISE EXCEPTION 'workspace kind is managed by the platform CLI'
                    USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER trg_tenants_account_kind_guard
        BEFORE INSERT OR UPDATE OF account_kind ON tenants
        FOR EACH ROW EXECUTE FUNCTION tenants_account_kind_guard()""")


def _workspace_kind_down() -> None:
    op.execute("DROP TRIGGER trg_tenants_account_kind_guard ON tenants")
    op.execute("DROP FUNCTION tenants_account_kind_guard()")
    op.execute("DROP INDEX uq_tenants_single_operator")
    op.execute("ALTER TABLE tenants DROP COLUMN account_kind")
    op.execute("DROP TYPE tenant_account_kind")


def upgrade() -> None:
    _workspace_kind_up()


def downgrade() -> None:
    _workspace_kind_down()
```

- [ ] **Step 5: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_identity_migration.py tests/test_rls_isolation.py -q`
Expected: all pass. The RLS isolation suite still passes, because tenants
inserted as `sanket_app` default to `customer`.

- [ ] **Step 6: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="backend/alembic/versions/0044_platform_identity.py backend/tests/platform_fixtures.py backend/tests/test_platform_identity_migration.py"
git add -- $P
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): workspace kinds with a single operator workspace" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.3: Migration 0044, part 2: platform tables

**Files:**
- Modify: `backend/alembic/versions/0044_platform_identity.py`
- Test: `backend/tests/test_platform_identity_migration.py` (append)

**Interfaces:**
- Produces:
  - the tables `platform_admins`, `platform_audit_events` and
    `support_access_sessions`, as in spec §4.2, §7.1 and §8;
  - the enum `platform_role`;
  - the trigger `trg_platform_admins_require_operator_user`.

- [ ] **Step 1: Write the failing tests (append)**

```python
from tests.platform_fixtures import make_operator  # noqa: E402,F401

PLATFORM_TABLES = ("platform_admins", "platform_audit_events", "support_access_sessions")


async def test_platform_role_requires_an_operator_workspace_user(db_session, make_tenant):
    tenant_id = await make_tenant()
    user_id = uuid.uuid4()
    await db_session.execute(
        text(
            "INSERT INTO users (id, tenant_id, email, full_name, role, active_industry, is_active) "
            "VALUES (:id, :t, :e, 'Customer', 'owner', 'fashion', TRUE)"
        ),
        {"id": user_id, "t": tenant_id, "e": f"c-{user_id.hex[:8]}@customer.test"},
    )
    await db_session.commit()
    with pytest.raises(DBAPIError, match="operator workspace"):
        await db_session.execute(
            text("INSERT INTO platform_admins (user_id, role) VALUES (:u, 'super_admin')"), {"u": user_id}
        )
    await db_session.rollback()


@pytest.mark.parametrize("table", PLATFORM_TABLES)
async def test_platform_tables_are_invisible_to_the_app_role(app_role_db, make_tenant, table):
    tenant_id = await make_tenant()
    with pytest.raises(DBAPIError, match="permission denied"):
        async with app_role_db.session(str(tenant_id)) as session:
            await session.execute(text(f"SELECT 1 FROM {table} LIMIT 1"))  # noqa: S608


async def test_platform_audit_events_are_append_only(db_session):
    event_id = await db_session.scalar(
        text(
            "INSERT INTO platform_audit_events (action, target_type, outcome) "
            "VALUES ('platform.test.append_only', 'test', 'success') RETURNING id"
        )
    )
    await db_session.execute(text("UPDATE platform_audit_events SET action = 'platform.test.changed' WHERE id = :id"), {"id": event_id})
    await db_session.execute(text("DELETE FROM platform_audit_events WHERE id = :id"), {"id": event_id})
    await db_session.commit()
    action = await db_session.scalar(text("SELECT action FROM platform_audit_events WHERE id = :id"), {"id": event_id})
    assert action == "platform.test.append_only"


async def test_platform_audit_action_must_be_a_platform_name(db_session):
    with pytest.raises(IntegrityError):
        await db_session.execute(
            text("INSERT INTO platform_audit_events (action, target_type, outcome) VALUES ('user.login', 'x', 'success')")
        )
    await db_session.rollback()


async def test_support_sessions_longer_than_two_hours_are_rejected(db_session, make_tenant, make_operator):
    tenant_id = await make_tenant()
    user_id, _ = await make_operator("support")
    with pytest.raises(IntegrityError):
        await db_session.execute(
            text(
                "INSERT INTO support_access_sessions (tenant_id, admin_user_id, reason, expires_at) "
                "VALUES (:t, :u, 'Investigating a failed import', now() + interval '3 hours')"
            ),
            {"t": tenant_id, "u": user_id},
        )
    await db_session.rollback()


async def test_support_session_reason_needs_ten_characters(db_session, make_tenant, make_operator):
    tenant_id = await make_tenant()
    user_id, _ = await make_operator("support")
    with pytest.raises(IntegrityError):
        await db_session.execute(
            text(
                "INSERT INTO support_access_sessions (tenant_id, admin_user_id, reason, expires_at) "
                "VALUES (:t, :u, 'short', now() + interval '1 hour')"
            ),
            {"t": tenant_id, "u": user_id},
        )
    await db_session.rollback()
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_identity_migration.py -q`
Expected: the new tests FAIL with `relation "platform_admins" does not exist`.

- [ ] **Step 3: Implement**

Add to `0044_platform_identity.py` after `_workspace_kind_down`:

```python
PLATFORM_TABLES = ("platform_admins", "platform_audit_events", "support_access_sessions")


def _platform_tables_up() -> None:
    op.execute("CREATE TYPE platform_role AS ENUM ('support', 'admin', 'super_admin')")
    op.execute("""CREATE TABLE platform_admins (
        user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        role platform_role NOT NULL,
        is_active boolean NOT NULL DEFAULT true,
        granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
    )""")
    op.execute("""CREATE FUNCTION platform_admins_require_operator_user() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM public.users u JOIN public.tenants t ON t.id = u.tenant_id
                WHERE u.id = NEW.user_id AND t.account_kind = 'operator'
            ) THEN
                RAISE EXCEPTION 'platform roles are limited to users of the operator workspace'
                    USING ERRCODE = '23514';
            END IF;
            NEW.updated_at := now();
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER trg_platform_admins_require_operator_user
        BEFORE INSERT OR UPDATE ON platform_admins
        FOR EACH ROW EXECUTE FUNCTION platform_admins_require_operator_user()""")

    op.execute("""CREATE TABLE platform_audit_events (
        id bigserial PRIMARY KEY,
        occurred_at timestamptz NOT NULL DEFAULT now(),
        actor_user_id uuid,
        actor_email citext,
        actor_role text,
        action text NOT NULL CHECK (action ~ '^platform\\.[a-z_.]+$'),
        target_type text NOT NULL,
        target_id text,
        tenant_id uuid,
        outcome text NOT NULL CHECK (outcome IN ('success', 'failure', 'denied')),
        detail jsonb NOT NULL DEFAULT '{}'::jsonb,
        ip_address inet,
        user_agent text,
        request_id text
    )""")
    for name, columns in (
        ("occurred", "occurred_at DESC"),
        ("tenant", "tenant_id, occurred_at DESC"),
        ("actor", "actor_user_id, occurred_at DESC"),
        ("action", "action, occurred_at DESC"),
    ):
        op.execute(f"CREATE INDEX ix_platform_audit_events_{name} ON platform_audit_events ({columns})")
    op.execute("CREATE RULE platform_audit_events_no_update AS ON UPDATE TO platform_audit_events DO INSTEAD NOTHING")
    op.execute("CREATE RULE platform_audit_events_no_delete AS ON DELETE TO platform_audit_events DO INSTEAD NOTHING")

    op.execute("""CREATE TABLE support_access_sessions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        admin_user_id uuid NOT NULL REFERENCES users(id),
        reason text NOT NULL CHECK (char_length(reason) >= 10),
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL
            CHECK (expires_at > created_at AND expires_at <= created_at + interval '2 hours'),
        ended_at timestamptz,
        ended_by uuid
    )""")
    op.execute("CREATE INDEX ix_support_access_sessions_lookup ON support_access_sessions (tenant_id, admin_user_id, expires_at)")

    for table in PLATFORM_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON {table} FROM PUBLIC")
        op.execute(f"REVOKE ALL ON {table} FROM sanket_app")


def _platform_tables_down() -> None:
    op.execute("DROP TABLE support_access_sessions")
    op.execute("DROP TABLE platform_audit_events")
    op.execute("DROP TABLE platform_admins")
    op.execute("DROP FUNCTION platform_admins_require_operator_user()")
    op.execute("DROP TYPE platform_role")
```

Change `upgrade()` and `downgrade()` to:

```python
def upgrade() -> None:
    _workspace_kind_up()
    _platform_tables_up()


def downgrade() -> None:
    _platform_tables_down()
    _workspace_kind_down()
```

The `'^platform\\.[a-z_.]+$'` sits inside a Python string, so PostgreSQL
receives `^platform\.[a-z_.]+$`.

- [ ] **Step 4: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_identity_migration.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="backend/alembic/versions/0044_platform_identity.py backend/tests/test_platform_identity_migration.py"
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): platform roles, append-only platform audit and support sessions" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.4: Migration 0044, part 3: roles and writer functions

**Files:**
- Modify: `backend/alembic/versions/0044_platform_identity.py`
- Test: `backend/tests/test_platform_writer_functions.py`

**Interfaces:**
- Produces these SQL functions, which `sanket_app` may EXECUTE:
  - `sanket_platform_principal(p_user uuid, p_tenant uuid)` returns
    `(user_id uuid, email text, full_name text, platform_role text, tenant_id uuid)`;
  - `sanket_platform_record_event(p_actor uuid, p_action text, p_target_type text, p_target_id text, p_tenant uuid, p_outcome text, p_detail jsonb, p_ip inet, p_user_agent text, p_request_id text)`
    returns `bigint`;
  - `sanket_platform_open_support_session(p_actor uuid, p_tenant uuid, p_reason text, p_minutes integer)`
    returns `(session_id uuid, expires_at timestamptz)`;
  - `sanket_platform_end_support_session(p_actor uuid, p_session uuid)`
    returns `timestamptz`;
  - `sanket_platform_support_session_active(p_actor uuid, p_tenant uuid)`
    returns `(session_id uuid, reason text, expires_at timestamptz)`.
- Also produces:
  - the internal helper `sanket_platform_actor_role(uuid)`, with no grants;
  - the roles `sanket_platform_reader`, `sanket_platform_writer` and
    `sanket_platform_read`.

- [ ] **Step 1: Write the failing test**

`backend/tests/test_platform_writer_functions.py`:

```python
"""Writer capability functions: they re-check the operator on every call (spec §6.1)."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from tests.platform_fixtures import make_operator, operator_tenant  # noqa: F401


async def _principal(app_role_db, user_id, tenant_id):
    async with app_role_db.session() as session:
        return (await session.execute(
            text("SELECT * FROM sanket_platform_principal(:u, :t)"), {"u": user_id, "t": tenant_id}
        )).mappings().first()


async def test_principal_resolves_an_active_operator(app_role_db, make_operator, operator_tenant):
    user_id, email = await make_operator("super_admin")
    row = await _principal(app_role_db, user_id, operator_tenant)
    assert row["platform_role"] == "super_admin"
    assert row["email"] == email
    assert row["tenant_id"] == operator_tenant


async def test_principal_is_empty_for_inactive_roles_and_wrong_tenants(app_role_db, make_operator, operator_tenant, make_tenant):
    inactive, _ = await make_operator("admin", active=False)
    assert await _principal(app_role_db, inactive, operator_tenant) is None
    no_role, _ = await make_operator(None)
    assert await _principal(app_role_db, no_role, operator_tenant) is None
    active, _ = await make_operator("admin")
    assert await _principal(app_role_db, active, await make_tenant()) is None


async def test_principal_is_empty_while_the_operator_workspace_is_suspended(rls_engine, make_operator, operator_tenant):
    user_id, _ = await make_operator("admin")
    async with rls_engine.connect() as conn:
        transaction = await conn.begin()
        await conn.execute(text("UPDATE tenants SET status = 'suspended' WHERE id = :t"), {"t": operator_tenant})
        await conn.execute(text("SET LOCAL ROLE sanket_app"))
        row = (await conn.execute(
            text("SELECT * FROM sanket_platform_principal(:u, :t)"), {"u": user_id, "t": operator_tenant}
        )).first()
        await transaction.rollback()
    assert row is None


async def test_record_event_fills_the_actor_from_the_database(app_role_db, db_session, make_operator):
    user_id, email = await make_operator("admin")
    async with app_role_db.session() as session:
        event_id = await session.scalar(text(
            "SELECT sanket_platform_record_event(:a, 'platform.test.recorded', 'test', NULL, NULL, "
            "'success', '{}'::jsonb, NULL, NULL, NULL)"), {"a": user_id})
    row = (await db_session.execute(
        text("SELECT actor_email::text, actor_role, outcome FROM platform_audit_events WHERE id = :id"), {"id": event_id}
    )).one()
    assert tuple(row) == (email, "admin", "success")


async def test_record_event_refuses_a_success_by_a_non_operator(app_role_db, make_tenant):
    with pytest.raises(DBAPIError, match="not an active platform admin"):
        async with app_role_db.session() as session:
            await session.scalar(text(
                "SELECT sanket_platform_record_event(:a, 'platform.test.forged', 'test', NULL, NULL, "
                "'success', '{}'::jsonb, NULL, NULL, NULL)"), {"a": uuid.uuid4()})


async def test_record_event_accepts_a_denied_attempt_by_anyone(app_role_db):
    async with app_role_db.session() as session:
        event_id = await session.scalar(text(
            "SELECT sanket_platform_record_event(:a, 'platform.access.denied', 'console', '/api/v1/admin/me', "
            "NULL, 'denied', '{}'::jsonb, NULL, NULL, NULL)"), {"a": uuid.uuid4()})
    assert event_id is not None


async def test_support_session_open_check_and_end(app_role_db, make_operator, make_tenant):
    user_id, _ = await make_operator("support")
    tenant_id = await make_tenant()
    async with app_role_db.session() as session:
        opened = (await session.execute(text(
            "SELECT * FROM sanket_platform_open_support_session(:a, :t, 'Customer asked about a failed import', 30)"
        ), {"a": user_id, "t": tenant_id})).mappings().one()
    async with app_role_db.session() as session:
        active = (await session.execute(text(
            "SELECT * FROM sanket_platform_support_session_active(:a, :t)"), {"a": user_id, "t": tenant_id}
        )).mappings().one()
        assert active["session_id"] == opened["session_id"]
        await session.scalar(text("SELECT sanket_platform_end_support_session(:a, :s)"),
                             {"a": user_id, "s": opened["session_id"]})
    async with app_role_db.session() as session:
        assert (await session.execute(text(
            "SELECT * FROM sanket_platform_support_session_active(:a, :t)"), {"a": user_id, "t": tenant_id}
        )).first() is None


async def test_another_operator_cannot_end_a_session_but_a_super_admin_can(app_role_db, make_operator, make_tenant):
    owner, _ = await make_operator("support")
    other, _ = await make_operator("admin")
    boss, _ = await make_operator("super_admin")
    tenant_id = await make_tenant()
    async with app_role_db.session() as session:
        opened = (await session.execute(text(
            "SELECT * FROM sanket_platform_open_support_session(:a, :t, 'Checking a stale forecast job', 15)"
        ), {"a": owner, "t": tenant_id})).mappings().one()
    with pytest.raises(DBAPIError, match="support session not found"):
        async with app_role_db.session() as session:
            await session.scalar(text("SELECT sanket_platform_end_support_session(:a, :s)"),
                                 {"a": other, "s": opened["session_id"]})
    async with app_role_db.session() as session:
        assert await session.scalar(text("SELECT sanket_platform_end_support_session(:a, :s)"),
                                    {"a": boss, "s": opened["session_id"]}) is not None


@pytest.mark.parametrize("minutes", [0, 121])
async def test_support_session_duration_is_bounded(app_role_db, make_operator, make_tenant, minutes):
    user_id, _ = await make_operator("support")
    tenant_id = await make_tenant()
    with pytest.raises(DBAPIError, match="duration"):
        async with app_role_db.session() as session:
            await session.execute(text(
                "SELECT * FROM sanket_platform_open_support_session(:a, :t, 'Reason long enough here', :m)"
            ), {"a": user_id, "t": tenant_id, "m": minutes})


async def test_support_session_cannot_target_the_operator_workspace(app_role_db, make_operator, operator_tenant):
    user_id, _ = await make_operator("super_admin")
    with pytest.raises(DBAPIError, match="workspace not found"):
        async with app_role_db.session() as session:
            await session.execute(text(
                "SELECT * FROM sanket_platform_open_support_session(:a, :t, 'Reason long enough here', 10)"
            ), {"a": user_id, "t": operator_tenant})


async def test_app_role_cannot_call_the_internal_role_helper(app_role_db):
    with pytest.raises(DBAPIError, match="permission denied"):
        async with app_role_db.session() as session:
            await session.scalar(text("SELECT sanket_platform_actor_role(:a)"), {"a": uuid.uuid4()})


async def test_platform_roles_have_exact_attributes(db_session):
    rows = (await db_session.execute(text(
        "SELECT rolname, rolsuper, rolbypassrls, rolcanlogin, rolinherit FROM pg_roles "
        "WHERE rolname IN ('sanket_platform_reader', 'sanket_platform_writer', 'sanket_platform_read') ORDER BY rolname"
    ))).all()
    assert [tuple(r) for r in rows] == [
        ("sanket_platform_read", False, False, True, False),
        ("sanket_platform_reader", False, False, False, False),
        ("sanket_platform_writer", False, False, False, False),
    ]
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_writer_functions.py -q`
Expected: FAIL with `function sanket_platform_principal(uuid, uuid) does not exist`.

- [ ] **Step 3: Implement**

Add to `0044_platform_identity.py`:

```python
_DEFINER = "SECURITY DEFINER SET search_path = pg_catalog, public SET row_security = on"
WRITER_FUNCTIONS = (
    "sanket_platform_actor_role(uuid)",
    "sanket_platform_principal(uuid,uuid)",
    "sanket_platform_record_event(uuid,text,text,text,uuid,text,jsonb,inet,text,text)",
    "sanket_platform_open_support_session(uuid,uuid,text,integer)",
    "sanket_platform_end_support_session(uuid,uuid)",
    "sanket_platform_support_session_active(uuid,uuid)",
)
APP_CALLABLE = WRITER_FUNCTIONS[1:]
_ACTIVE_OPERATOR = """FROM public.platform_admins pa
        JOIN public.users u ON u.id = pa.user_id
        JOIN public.tenants t ON t.id = u.tenant_id
        WHERE pa.is_active AND u.is_active AND t.account_kind = 'operator'
          AND t.status NOT IN ('suspended', 'cancelled')"""


def _roles_up() -> None:
    op.execute("""DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sanket_platform_reader') THEN
            CREATE ROLE sanket_platform_reader NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
        END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sanket_platform_writer') THEN
            CREATE ROLE sanket_platform_writer NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
        END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sanket_platform_read') THEN
            CREATE ROLE sanket_platform_read LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
        END IF;
    END $$""")
    for role in ("sanket_platform_reader", "sanket_platform_writer"):
        op.execute(f"ALTER ROLE {role} NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE")
    op.execute("ALTER ROLE sanket_platform_read LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE")
    op.execute("GRANT USAGE ON SCHEMA public TO sanket_platform_reader, sanket_platform_writer, sanket_platform_read")
    op.execute("DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO sanket_platform_read', current_database()); END $$")


def _writer_up() -> None:
    op.execute("GRANT SELECT ON platform_admins TO sanket_platform_writer")
    op.execute("GRANT SELECT (id, tenant_id, email, full_name, is_active) ON users TO sanket_platform_writer")
    op.execute("GRANT SELECT (id, account_kind, status) ON tenants TO sanket_platform_writer")
    op.execute("GRANT SELECT, INSERT ON platform_audit_events TO sanket_platform_writer")
    op.execute("GRANT USAGE ON SEQUENCE platform_audit_events_id_seq TO sanket_platform_writer")
    op.execute("GRANT SELECT, INSERT ON support_access_sessions TO sanket_platform_writer")
    op.execute("GRANT UPDATE (ended_at, ended_by) ON support_access_sessions TO sanket_platform_writer")
    for table in ("platform_admins", "users", "tenants"):
        op.execute(f"CREATE POLICY platform_writer_read ON {table} FOR SELECT TO sanket_platform_writer USING (true)")
    for table in ("platform_audit_events", "support_access_sessions"):
        op.execute(f"CREATE POLICY platform_writer_all ON {table} FOR ALL TO sanket_platform_writer USING (true) WITH CHECK (true)")

    op.execute(f"""CREATE FUNCTION public.sanket_platform_actor_role(p_actor uuid) RETURNS text
        LANGUAGE sql STABLE {_DEFINER} AS $$
        SELECT pa.role::text {_ACTIVE_OPERATOR} AND pa.user_id = p_actor $$""")
    op.execute(f"""CREATE FUNCTION public.sanket_platform_principal(p_user uuid, p_tenant uuid)
        RETURNS TABLE(user_id uuid, email text, full_name text, platform_role text, tenant_id uuid)
        LANGUAGE sql STABLE {_DEFINER} AS $$
        SELECT u.id, u.email::text, u.full_name, pa.role::text, u.tenant_id
        {_ACTIVE_OPERATOR} AND pa.user_id = p_user AND u.tenant_id = p_tenant $$""")
    op.execute(f"""CREATE FUNCTION public.sanket_platform_record_event(
            p_actor uuid, p_action text, p_target_type text, p_target_id text, p_tenant uuid,
            p_outcome text, p_detail jsonb, p_ip inet, p_user_agent text, p_request_id text)
        RETURNS bigint LANGUAGE plpgsql VOLATILE {_DEFINER} AS $$
        #variable_conflict use_column
        DECLARE v_role text; v_email text; v_id bigint;
        BEGIN
            IF p_outcome NOT IN ('success', 'failure', 'denied') THEN
                RAISE EXCEPTION 'invalid platform audit outcome' USING ERRCODE = '22023';
            END IF;
            v_role := public.sanket_platform_actor_role(p_actor);
            IF v_role IS NULL AND p_outcome <> 'denied' THEN
                RAISE EXCEPTION 'actor is not an active platform admin' USING ERRCODE = '42501';
            END IF;
            SELECT u.email::text INTO v_email FROM public.users u WHERE u.id = p_actor;
            INSERT INTO public.platform_audit_events
                (actor_user_id, actor_email, actor_role, action, target_type, target_id, tenant_id,
                 outcome, detail, ip_address, user_agent, request_id)
            VALUES (p_actor, v_email, v_role, p_action, p_target_type, p_target_id, p_tenant,
                    p_outcome, COALESCE(p_detail, '{{}}'::jsonb), p_ip, p_user_agent, p_request_id)
            RETURNING id INTO v_id;
            RETURN v_id;
        END $$""")
    op.execute(f"""CREATE FUNCTION public.sanket_platform_open_support_session(
            p_actor uuid, p_tenant uuid, p_reason text, p_minutes integer)
        RETURNS TABLE(session_id uuid, expires_at timestamptz)
        LANGUAGE plpgsql VOLATILE {_DEFINER} AS $$
        #variable_conflict use_column
        DECLARE v_kind text;
        BEGIN
            IF public.sanket_platform_actor_role(p_actor) IS NULL THEN
                RAISE EXCEPTION 'actor is not an active platform admin' USING ERRCODE = '42501';
            END IF;
            SELECT t.account_kind::text INTO v_kind FROM public.tenants t WHERE t.id = p_tenant;
            IF v_kind IS NULL OR v_kind = 'operator' THEN
                RAISE EXCEPTION 'workspace not found' USING ERRCODE = 'P0002';
            END IF;
            IF p_minutes IS NULL OR p_minutes < 1 OR p_minutes > 120 THEN
                RAISE EXCEPTION 'support session duration must be 1 to 120 minutes' USING ERRCODE = '22023';
            END IF;
            RETURN QUERY
                INSERT INTO public.support_access_sessions AS s (tenant_id, admin_user_id, reason, expires_at)
                VALUES (p_tenant, p_actor, p_reason, now() + make_interval(mins => p_minutes))
                RETURNING s.id, s.expires_at;
        END $$""")
    op.execute(f"""CREATE FUNCTION public.sanket_platform_end_support_session(p_actor uuid, p_session uuid)
        RETURNS timestamptz LANGUAGE plpgsql VOLATILE {_DEFINER} AS $$
        #variable_conflict use_column
        DECLARE v_role text; v_ended timestamptz;
        BEGIN
            v_role := public.sanket_platform_actor_role(p_actor);
            IF v_role IS NULL THEN
                RAISE EXCEPTION 'actor is not an active platform admin' USING ERRCODE = '42501';
            END IF;
            UPDATE public.support_access_sessions s SET ended_at = now(), ended_by = p_actor
             WHERE s.id = p_session AND s.ended_at IS NULL
               AND (s.admin_user_id = p_actor OR v_role = 'super_admin')
            RETURNING s.ended_at INTO v_ended;
            IF v_ended IS NULL THEN
                RAISE EXCEPTION 'support session not found' USING ERRCODE = 'P0002';
            END IF;
            RETURN v_ended;
        END $$""")
    op.execute(f"""CREATE FUNCTION public.sanket_platform_support_session_active(p_actor uuid, p_tenant uuid)
        RETURNS TABLE(session_id uuid, reason text, expires_at timestamptz)
        LANGUAGE sql STABLE {_DEFINER} AS $$
        SELECT s.id, s.reason, s.expires_at FROM public.support_access_sessions s
        WHERE s.admin_user_id = p_actor AND s.tenant_id = p_tenant
          AND s.ended_at IS NULL AND s.expires_at > now()
          AND public.sanket_platform_actor_role(p_actor) IS NOT NULL
        ORDER BY s.expires_at DESC LIMIT 1 $$""")

    # Same ownership dance as 0040: the owner needs CREATE only while it takes ownership.
    op.execute("GRANT CREATE ON SCHEMA public TO sanket_platform_writer")
    for signature in WRITER_FUNCTIONS:
        op.execute(f"ALTER FUNCTION public.{signature} OWNER TO sanket_platform_writer")
        op.execute(f"REVOKE ALL ON FUNCTION public.{signature} FROM PUBLIC")
    for signature in APP_CALLABLE:
        op.execute(f"GRANT EXECUTE ON FUNCTION public.{signature} TO sanket_app")
    op.execute("REVOKE CREATE ON SCHEMA public FROM sanket_platform_writer")


def _writer_down() -> None:
    for signature in reversed(WRITER_FUNCTIONS):
        op.execute(f"DROP FUNCTION public.{signature}")
    for table in ("platform_admins", "users", "tenants"):
        op.execute(f"DROP POLICY platform_writer_read ON {table}")
    for table in ("platform_audit_events", "support_access_sessions"):
        op.execute(f"DROP POLICY platform_writer_all ON {table}")
    op.execute("REVOKE SELECT (id, tenant_id, email, full_name, is_active) ON users FROM sanket_platform_writer")
    op.execute("REVOKE SELECT (id, account_kind, status) ON tenants FROM sanket_platform_writer")


def _roles_down() -> None:
    op.execute("DO $$ BEGIN EXECUTE format('REVOKE CONNECT ON DATABASE %I FROM sanket_platform_read', current_database()); END $$")
    op.execute("REVOKE USAGE ON SCHEMA public FROM sanket_platform_reader, sanket_platform_writer, sanket_platform_read")
    # Roles are cluster-wide and may serve another database: never dropped here (as 0040).
```

The `'{{}}'::jsonb` is inside an f-string, so PostgreSQL receives `'{}'::jsonb`.

Change `upgrade()` and `downgrade()` to:

```python
def upgrade() -> None:
    _workspace_kind_up()
    _platform_tables_up()
    _roles_up()
    _writer_up()


def downgrade() -> None:
    _writer_down()
    _platform_tables_down()
    _roles_down()
    _workspace_kind_down()
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_writer_functions.py tests/test_platform_identity_migration.py tests/test_rls_capabilities.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="backend/alembic/versions/0044_platform_identity.py backend/tests/test_platform_writer_functions.py"
git add -- backend/tests/test_platform_writer_functions.py
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): platform roles and operator-checked writer functions" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.5: Migration 0045: error codes and job provenance

**Files:**
- Create: `backend/alembic/versions/0045_error_codes_and_job_provenance.py`
- Test: `backend/tests/test_error_codes_migration.py`

**Interfaces:**
- Produces:
  - `error_code` columns on `forecast_runs`, `hybrid_forecast_runs` and
    `integration_connections`;
  - `integration_connections.status_changed_at`, kept by a trigger;
  - `hybrid_forecast_runs.trigger_source`, `triggered_by` and `retry_of`;
  - `invites.invitee_name`.

- [ ] **Step 1: Write the failing test**

```python
"""Migration 0045: error codes cannot hold free text; integration status changes are dated."""

from __future__ import annotations

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.models.enums import IndustryCode
from app.models.integration import IntegrationConnection
from app.models.trend import HybridForecastRun


async def _connection(db_session, tenant_id) -> IntegrationConnection:
    connection = IntegrationConnection(tenant_id=tenant_id, provider="csv_upload", status="connected",
                                       target_industry=IndustryCode.fashion)
    db_session.add(connection)
    await db_session.commit()
    return connection


@pytest.mark.parametrize("table", ["forecast_runs", "hybrid_forecast_runs", "integration_connections"])
async def test_error_code_column_rejects_free_text(db_session, table):
    rows = (await db_session.execute(text(
        "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = :name"
    ), {"name": f"{table}_error_code_format"})).scalars().all()
    assert rows == ["CHECK ((error_code ~ '^[a-z][a-z0-9_]{0,39}$'::text))"]


async def test_integration_error_code_accepts_a_code_and_rejects_a_message(db_session, make_tenant):
    connection = await _connection(db_session, await make_tenant())
    await db_session.execute(text("UPDATE integration_connections SET error_code = 'auth_failed' WHERE id = :id"), {"id": connection.id})
    await db_session.commit()
    with pytest.raises(IntegrityError):
        await db_session.execute(text(
            "UPDATE integration_connections SET error_code = 'Token for shop x expired' WHERE id = :id"
        ), {"id": connection.id})
    await db_session.rollback()


async def test_status_changed_at_moves_only_when_status_changes(db_session, make_tenant):
    connection = await _connection(db_session, await make_tenant())
    before = await db_session.scalar(text("SELECT status_changed_at FROM integration_connections WHERE id = :id"), {"id": connection.id})
    await db_session.execute(text("UPDATE integration_connections SET last_sync_status = 'ok' WHERE id = :id"), {"id": connection.id})
    await db_session.commit()
    same = await db_session.scalar(text("SELECT status_changed_at FROM integration_connections WHERE id = :id"), {"id": connection.id})
    await db_session.execute(text("UPDATE integration_connections SET status = 'error' WHERE id = :id"), {"id": connection.id})
    await db_session.commit()
    after = await db_session.scalar(text("SELECT status_changed_at FROM integration_connections WHERE id = :id"), {"id": connection.id})
    assert same == before
    assert after > before


async def test_hybrid_runs_default_to_customer_and_reject_unknown_sources(db_session, make_tenant):
    run = HybridForecastRun(tenant_id=await make_tenant(), industry=IndustryCode.fashion, horizon_weeks=12, status="pending")
    db_session.add(run)
    await db_session.commit()
    source = await db_session.scalar(text("SELECT trigger_source FROM hybrid_forecast_runs WHERE id = :id"), {"id": run.id})
    assert source == "customer"
    with pytest.raises(IntegrityError):
        await db_session.execute(text("UPDATE hybrid_forecast_runs SET trigger_source = 'somebody' WHERE id = :id"), {"id": run.id})
    await db_session.rollback()


async def test_invites_gain_a_display_name(db_session):
    column = await db_session.scalar(text(
        "SELECT data_type FROM information_schema.columns WHERE table_name = 'invites' AND column_name = 'invitee_name'"
    ))
    assert column == "text"
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_error_codes_migration.py -q`
Expected: FAIL. The constraint list is empty, and `column "status_changed_at" does not exist`.

- [ ] **Step 3: Implement**

`backend/alembic/versions/0045_error_codes_and_job_provenance.py`:

```python
"""Safe error codes, dated integration status changes, and job provenance (spec §8)."""

# ruff: noqa: S608 -- SQL contains only fixed migration identifiers.
from alembic import op

revision = "0045"
down_revision = "0044"
branch_labels = None
depends_on = None

_ERROR_TABLES = ("forecast_runs", "hybrid_forecast_runs", "integration_connections")
_CODE_CHECK = "CHECK (error_code ~ '^[a-z][a-z0-9_]{0,39}$')"


def upgrade() -> None:
    for table in _ERROR_TABLES:
        op.execute(f"ALTER TABLE {table} ADD COLUMN error_code text CONSTRAINT {table}_error_code_format {_CODE_CHECK}")

    op.execute("ALTER TABLE integration_connections ADD COLUMN status_changed_at timestamptz")
    # Best available value for existing rows: the last time the row changed at all.
    op.execute("UPDATE integration_connections SET status_changed_at = updated_at")
    op.execute("""ALTER TABLE integration_connections
        ALTER COLUMN status_changed_at SET DEFAULT now(),
        ALTER COLUMN status_changed_at SET NOT NULL""")
    op.execute("""CREATE FUNCTION integration_connections_status_changed() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
        BEGIN
            IF NEW.status IS DISTINCT FROM OLD.status THEN
                NEW.status_changed_at := now();
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER trg_integration_connections_status_changed
        BEFORE UPDATE OF status ON integration_connections
        FOR EACH ROW EXECUTE FUNCTION integration_connections_status_changed()""")

    op.execute("""ALTER TABLE hybrid_forecast_runs
        ADD COLUMN trigger_source text NOT NULL DEFAULT 'customer'
            CONSTRAINT hybrid_forecast_runs_trigger_source_check
            CHECK (trigger_source IN ('customer', 'platform_admin', 'platform_retry')),
        ADD COLUMN triggered_by uuid REFERENCES users(id) ON DELETE SET NULL,
        ADD COLUMN retry_of uuid REFERENCES hybrid_forecast_runs(id) ON DELETE SET NULL""")
    op.execute("ALTER TABLE invites ADD COLUMN invitee_name text")


def downgrade() -> None:
    op.execute("ALTER TABLE invites DROP COLUMN invitee_name")
    op.execute("ALTER TABLE hybrid_forecast_runs DROP COLUMN retry_of, DROP COLUMN triggered_by, DROP COLUMN trigger_source")
    op.execute("DROP TRIGGER trg_integration_connections_status_changed ON integration_connections")
    op.execute("DROP FUNCTION integration_connections_status_changed()")
    op.execute("ALTER TABLE integration_connections DROP COLUMN status_changed_at")
    for table in _ERROR_TABLES:
        op.execute(f"ALTER TABLE {table} DROP COLUMN error_code")
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_error_codes_migration.py -q`
Expected: all pass. If the constraint-text assertion differs only in the cast
PostgreSQL prints, compare against `pg_get_constraintdef`'s actual output. Fix
the assertion only if the regex itself is identical.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="backend/alembic/versions/0045_error_codes_and_job_provenance.py backend/tests/test_error_codes_migration.py"
git add -- $P
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): safe error codes, dated integration status, job provenance" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.6: Migration 0046: API minute metrics table

**Files:**
- Create: `backend/alembic/versions/0046_api_minute_metrics.py`
- Test: `backend/tests/test_api_minute_metrics_migration.py`

**Interfaces:**
- Produces:
  - the table `platform_api_minute_metrics`, into which `sanket_app` may only
    INSERT;
  - `sanket_platform_prune_api_metrics(p_days integer) RETURNS integer`, which
    `sanket_app` may execute.

- [ ] **Step 1: Write the failing test**

```python
"""Migration 0046: the app writes minute metrics but cannot read them back (spec §11.2)."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

ROW = ("INSERT INTO platform_api_minute_metrics (minute, instance_id, route_group, requests, errors_4xx, errors_5xx, latency_buckets) "
       "VALUES (:minute, :instance, :group, 5, 1, 0, ARRAY[1,1,1,1,1,0,0,0,0])")


async def test_app_role_inserts_but_cannot_read(app_role_db):
    instance = f"test-{uuid.uuid4().hex[:8]}"
    async with app_role_db.session() as session:
        await session.execute(text(ROW), {"minute": "2026-11-28T10:00:00Z", "instance": instance, "group": "forecasts"})
    with pytest.raises(DBAPIError, match="permission denied"):
        async with app_role_db.session() as session:
            await session.execute(text("SELECT 1 FROM platform_api_minute_metrics"))


async def test_route_group_cannot_carry_a_path(app_role_db):
    with pytest.raises(DBAPIError):
        async with app_role_db.session() as session:
            await session.execute(text(ROW), {"minute": "2026-11-28T10:01:00Z", "instance": "x", "group": "tenants/123/skus"})


async def test_prune_deletes_only_old_minutes(app_role_db, db_session):
    instance = f"prune-{uuid.uuid4().hex[:8]}"
    async with app_role_db.session() as session:
        await session.execute(text(ROW), {"minute": "2020-01-01T00:00:00Z", "instance": instance, "group": "health"})
        await session.execute(text(ROW.replace(":minute", "now()")), {"instance": instance, "group": "health"})
    async with app_role_db.session() as session:
        deleted = await session.scalar(text("SELECT sanket_platform_prune_api_metrics(14)"))
    assert deleted >= 1
    remaining = await db_session.scalar(text(
        "SELECT count(*) FROM platform_api_minute_metrics WHERE instance_id = :i"), {"i": instance})
    assert remaining == 1


async def test_prune_retention_is_bounded(app_role_db):
    with pytest.raises(DBAPIError, match="retention"):
        async with app_role_db.session() as session:
            await session.scalar(text("SELECT sanket_platform_prune_api_metrics(0)"))
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_api_minute_metrics_migration.py -q`
Expected: FAIL with `relation "platform_api_minute_metrics" does not exist`.

- [ ] **Step 3: Implement**

`backend/alembic/versions/0046_api_minute_metrics.py`:

```python
"""Per-minute API request metrics per instance, for fleet health (spec §11.2).

No tenant id, user or raw path is stored: only a route group such as "forecasts".
"""

from alembic import op

revision = "0046"
down_revision = "0045"
branch_labels = None
depends_on = None

_PRUNE = "sanket_platform_prune_api_metrics(integer)"


def upgrade() -> None:
    op.execute("""CREATE TABLE platform_api_minute_metrics (
        minute timestamptz NOT NULL,
        instance_id text NOT NULL CHECK (char_length(instance_id) BETWEEN 1 AND 200),
        route_group text NOT NULL CHECK (route_group ~ '^[a-z0-9_-]{1,40}$'),
        requests integer NOT NULL CHECK (requests >= 0),
        errors_4xx integer NOT NULL CHECK (errors_4xx >= 0),
        errors_5xx integer NOT NULL CHECK (errors_5xx >= 0),
        latency_buckets integer[] NOT NULL CHECK (cardinality(latency_buckets) = 9),
        PRIMARY KEY (minute, instance_id, route_group)
    )""")
    op.execute("CREATE INDEX ix_platform_api_minute_metrics_minute ON platform_api_minute_metrics (minute)")
    op.execute("ALTER TABLE platform_api_minute_metrics ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE platform_api_minute_metrics FORCE ROW LEVEL SECURITY")
    op.execute("REVOKE ALL ON platform_api_minute_metrics FROM PUBLIC")
    op.execute("REVOKE ALL ON platform_api_minute_metrics FROM sanket_app")
    op.execute("GRANT INSERT ON platform_api_minute_metrics TO sanket_app")
    op.execute("CREATE POLICY api_metrics_app_insert ON platform_api_minute_metrics FOR INSERT TO sanket_app WITH CHECK (true)")
    op.execute("GRANT SELECT, DELETE ON platform_api_minute_metrics TO sanket_platform_writer")
    op.execute("""CREATE POLICY api_metrics_writer ON platform_api_minute_metrics
        FOR ALL TO sanket_platform_writer USING (true) WITH CHECK (true)""")
    op.execute("""CREATE FUNCTION public.sanket_platform_prune_api_metrics(p_days integer) RETURNS integer
        LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public SET row_security = on AS $$
        DECLARE v_deleted integer;
        BEGIN
            IF p_days IS NULL OR p_days < 1 OR p_days > 90 THEN
                RAISE EXCEPTION 'retention must be 1 to 90 days' USING ERRCODE = '22023';
            END IF;
            DELETE FROM public.platform_api_minute_metrics m WHERE m.minute < now() - make_interval(days => p_days);
            GET DIAGNOSTICS v_deleted = ROW_COUNT;
            RETURN v_deleted;
        END $$""")
    op.execute("GRANT CREATE ON SCHEMA public TO sanket_platform_writer")
    op.execute(f"ALTER FUNCTION public.{_PRUNE} OWNER TO sanket_platform_writer")
    op.execute("REVOKE CREATE ON SCHEMA public FROM sanket_platform_writer")
    op.execute(f"REVOKE ALL ON FUNCTION public.{_PRUNE} FROM PUBLIC")
    op.execute(f"GRANT EXECUTE ON FUNCTION public.{_PRUNE} TO sanket_app")


def downgrade() -> None:
    op.execute(f"DROP FUNCTION public.{_PRUNE}")
    op.execute("DROP TABLE platform_api_minute_metrics")
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_api_minute_metrics_migration.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="backend/alembic/versions/0046_api_minute_metrics.py backend/tests/test_api_minute_metrics_migration.py"
git add -- $P
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): write-only per-minute API metrics table with pruning" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.7: Migration 0047, part 1: reader grants and directory functions

**Files:**
- Create: `backend/alembic/versions/0047_platform_read_functions.py`
- Test: `backend/tests/test_platform_read_functions.py`

**Interfaces:**
- Consumes: the `platform_db` fixture (Task 1.2), and the 0044–0046 objects.
- Produces these functions, executable only by `sanket_platform_read`:
  - `sanket_platform_tenants()`
  - `sanket_platform_tenant_stats()`
  - `sanket_platform_subscriptions()`
  - `sanket_platform_users(text,uuid,text,boolean,integer,integer)`
  - `sanket_platform_integrations()`
  - `sanket_platform_search(text)`
  - `sanket_platform_customer_actions(integer)`
  - `sanket_platform_audit_events(uuid,text,uuid,text,timestamptz,timestamptz,integer,integer)`

  Their columns are exactly as in spec §5.3.

- [ ] **Step 1: Write the failing test**

`backend/tests/test_platform_read_functions.py`:

```python
"""Cross-tenant read functions return only the spec's columns (spec §5.2, §5.3)."""

from __future__ import annotations

import json
import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from tests.platform_fixtures import operator_tenant, platform_db  # noqa: F401

TS = "timestamp with time zone"
EXPECTED_RESULTS = {
    "sanket_platform_tenants()":
        f"TABLE(tenant_id uuid, slug text, display_name text, account_kind text, industry text, status text, tier text, "
        f"created_at {TS}, trial_ends_at {TS}, contract_ends_at {TS}, max_skus integer, max_users integer, "
        f"onboarding_status text, onboarding_completed_at {TS})",
    "sanket_platform_tenant_stats()":
        f"TABLE(tenant_id uuid, users_active integer, users_total integer, last_login_at {TS}, pending_invites integer, "
        f"active_skus integer, products integer, active_locations integer, sales_rows bigint, first_sale_at {TS}, "
        f"last_sale_at {TS}, last_import_at {TS}, integrations_connected integer, integrations_in_error integer)",
    "sanket_platform_subscriptions()":
        f"TABLE(subscription_id uuid, tenant_id uuid, plan_id text, plan_name text, plan_price_cents integer, "
        f"billing_interval text, razorpay_billed boolean, status text, current_period_start {TS}, "
        f"current_period_end {TS}, cancel_at_period_end boolean, cancelled_at {TS}, created_at {TS}, "
        f"contract_reference text, is_current boolean)",
    "sanket_platform_users(text,uuid,text,boolean,integer,integer)":
        f"TABLE(user_id uuid, tenant_id uuid, email text, full_name text, role text, is_active boolean, "
        f"last_login_at {TS}, created_at {TS}, total bigint)",
    "sanket_platform_integrations()":
        f"TABLE(connection_id uuid, tenant_id uuid, provider text, status text, last_sync_at {TS}, "
        f"last_sync_status text, error_code text, status_changed_at {TS}, created_at {TS})",
    "sanket_platform_search(text)":
        "TABLE(kind text, id uuid, tenant_id uuid, label text, secondary text)",
    "sanket_platform_customer_actions(integer)":
        f"TABLE(tenant_id uuid, action text, entity_type text, occurred_at {TS})",
    "sanket_platform_audit_events(uuid,text,uuid,text,timestamptz,timestamptz,integer,integer)":
        f"TABLE(id bigint, occurred_at {TS}, actor_user_id uuid, actor_email text, actor_role text, action text, "
        f"target_type text, target_id text, tenant_id uuid, outcome text, detail jsonb, ip_address inet, "
        f"user_agent text, request_id text, total bigint)",
}
CALLS = {
    "sanket_platform_tenants()": "SELECT * FROM sanket_platform_tenants()",
    "sanket_platform_tenant_stats()": "SELECT * FROM sanket_platform_tenant_stats()",
    "sanket_platform_subscriptions()": "SELECT * FROM sanket_platform_subscriptions()",
    "sanket_platform_users(text,uuid,text,boolean,integer,integer)":
        "SELECT * FROM sanket_platform_users(NULL, NULL, NULL, NULL, 100, 0)",
    "sanket_platform_integrations()": "SELECT * FROM sanket_platform_integrations()",
    "sanket_platform_search(text)": "SELECT * FROM sanket_platform_search('canary')",
    "sanket_platform_customer_actions(integer)": "SELECT * FROM sanket_platform_customer_actions(100)",
    "sanket_platform_audit_events(uuid,text,uuid,text,timestamptz,timestamptz,integer,integer)":
        "SELECT * FROM sanket_platform_audit_events(NULL, NULL, NULL, NULL, NULL, NULL, 100, 0)",
}
CANARIES = ("CANARY-SKU-7731", "Canary product 7731", "canary-settings-secret-7731",
            "canary-integration-error-7731", "canary-audit-value-7731", "777.77")


@pytest.mark.parametrize("signature", sorted(EXPECTED_RESULTS))
async def test_function_returns_exactly_the_spec_columns(db_session, signature):
    result = await db_session.scalar(
        text("SELECT pg_get_function_result(to_regprocedure(:sig))"), {"sig": f"public.{signature}"})
    assert result == EXPECTED_RESULTS[signature]


@pytest.mark.parametrize("signature", sorted(EXPECTED_RESULTS))
async def test_only_the_platform_read_role_may_execute(db_session, signature):
    owners = await db_session.scalar(text(
        "SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid = to_regprocedure(:sig)"), {"sig": f"public.{signature}"})
    assert owners == "sanket_platform_reader"
    for role, allowed in (("sanket_platform_read", True), ("sanket_app", False), ("sanket_scheduler", False)):
        granted = await db_session.scalar(text(
            "SELECT has_function_privilege(:role, to_regprocedure(:sig), 'EXECUTE')"),
            {"role": role, "sig": f"public.{signature}"})
        assert granted is allowed, (role, signature)


async def test_platform_read_role_cannot_select_any_table(platform_db):
    for table in ("tenants", "users", "skus", "historical_sales", "platform_audit_events"):
        with pytest.raises(DBAPIError, match="permission denied"):
            async with platform_db.platform_engine.begin() as conn:
                await conn.execute(text(f"SELECT 1 FROM {table} LIMIT 1"))  # noqa: S608


async def _seed_canary_tenant(db_session) -> uuid.UUID:
    tenant_id = uuid.uuid4()
    await db_session.execute(text(
        "INSERT INTO tenants (id, slug, display_name, tier, status, industry, settings) "
        "VALUES (:id, :slug, 'Canary Retail', 'growth', 'active', 'fashion', CAST(:settings AS jsonb))"),
        {"id": tenant_id, "slug": f"canary-{tenant_id.hex[:8]}",
         "settings": json.dumps({"secret": "canary-settings-secret-7731", "onboarding": {"status": "complete"}})})
    product_id = uuid.uuid4()
    await db_session.execute(text(
        "INSERT INTO products (id, tenant_id, industry, name, category, status) "
        "VALUES (:id, :t, 'fashion', 'Canary product 7731', 'tops', 'active')"), {"id": product_id, "t": tenant_id})
    await db_session.execute(text(
        "INSERT INTO skus (id, tenant_id, product_id, industry, sku_code, unit_price, currency, is_active) "
        "VALUES (:id, :t, :p, 'fashion', 'CANARY-SKU-7731', 777.77, 'INR', TRUE)"),
        {"id": uuid.uuid4(), "t": tenant_id, "p": product_id})
    await db_session.execute(text(
        "INSERT INTO integration_connections (id, tenant_id, provider, status, target_industry, error_message, "
        "error_code, state, last_sync_stats) VALUES (:id, :t, 'shopify', 'error', 'fashion', "
        "'canary-integration-error-7731', 'auth_failed', '{}'::jsonb, '{}'::jsonb)"),
        {"id": uuid.uuid4(), "t": tenant_id})
    await db_session.execute(text(
        "INSERT INTO audit_log (tenant_id, action, entity_type, new_value) "
        "VALUES (:t, 'import.confirmed', 'import', CAST(:v AS jsonb))"),
        {"t": tenant_id, "v": json.dumps({"note": "canary-audit-value-7731"})})
    await db_session.commit()
    return tenant_id


async def test_directory_functions_never_return_row_contents(db_session, platform_db, operator_tenant):
    tenant_id = await _seed_canary_tenant(db_session)
    seen_tenant = False
    async with platform_db.platform_engine.begin() as conn:
        for signature, sql in CALLS.items():
            rows = [dict(r) for r in (await conn.execute(text(sql))).mappings()]
            blob = json.dumps(rows, default=str)
            for canary in CANARIES:
                assert canary not in blob, (signature, canary)
            assert str(operator_tenant) not in blob or signature.startswith("sanket_platform_audit_events"), signature
            seen_tenant = seen_tenant or str(tenant_id) in blob
    assert seen_tenant


async def test_tenant_stats_counts_the_seeded_rows(db_session, platform_db):
    tenant_id = await _seed_canary_tenant(db_session)
    async with platform_db.platform_engine.begin() as conn:
        row = (await conn.execute(text("SELECT * FROM sanket_platform_tenant_stats() WHERE tenant_id = :t"), {"t": tenant_id})).mappings().one()
    assert row["active_skus"] == 1
    assert row["products"] == 1
    assert row["integrations_in_error"] == 1
    assert row["last_import_at"] is not None
    assert row["sales_rows"] == 0


async def test_search_needs_two_characters(platform_db):
    async with platform_db.platform_engine.begin() as conn:
        assert (await conn.execute(text("SELECT * FROM sanket_platform_search('c')"))).all() == []
```

The INSERT columns for `products`, `skus`, `integration_connections` and
`audit_log` match the current models (`app/models/product.py`,
`integration.py`, `audit.py`). If a NOT NULL column without a server default
makes an INSERT fail, add that column with a neutral value. Never drop a canary
column.

Also add this property to `app/core/database.py` now. The test above needs it,
and Task 1.9 builds on it:

```python
    @property
    def platform_engine(self) -> AsyncEngine | None:
        """Only app.services.admin.platform_read may use this (spec §5.4)."""
        return self._platform_engine
```

Create `self._platform_engine` in `Database.__init__`, below the scheduler
engine:

```python
        self._platform_engine = (
            create_async_engine(
                settings.platform_database_url,
                pool_pre_ping=True,
                pool_size=2,
                max_overflow=0,
                connect_args=connect_args,
            )
            if settings.platform_database_url else None
        )
```

Dispose it in `close()` beside the scheduler engine:

```python
        platform = getattr(self, "_platform_engine", None)
        if platform is not None:
            await platform.dispose()
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_read_functions.py -q`
Expected: FAIL. `pg_get_function_result` returns `None`, because the functions
do not exist yet.

- [ ] **Step 3: Implement**

`backend/alembic/versions/0047_platform_read_functions.py`:

```python
"""Cross-tenant platform read functions (spec §5.2, §5.3).

sanket_platform_reader (NOLOGIN) owns every function and holds only the column
grants they need. sanket_platform_read (LOGIN, PLATFORM_DATABASE_URL) may only
EXECUTE them. They return directory columns and aggregates. None returns row
contents, free-text errors, settings blobs, tokens or secrets.
"""

# ruff: noqa: S608 -- SQL contains only fixed migration identifiers.
from alembic import op

revision = "0047"
down_revision = "0046"
branch_labels = None
depends_on = None

_DEFINER = "STABLE SECURITY DEFINER SET search_path = pg_catalog, public SET row_security = on"
_NOT_OPERATOR = "t.account_kind <> 'operator'"
_IMPORT_ACTIONS = "('integration.upload', 'import.confirmed', 'import.plan_confirmed')"

READER_COLUMNS = {
    "tenants": "id, slug, display_name, account_kind, industry, status, tier, created_at, trial_ends_at, "
               "contract_ends_at, max_skus, max_users, settings",
    "users": "id, tenant_id, email, full_name, role, is_active, last_login_at, created_at",
    "invites": "tenant_id, status, expires_at, created_at",
    "skus": "tenant_id, is_active",
    "products": "tenant_id",
    "locations": "tenant_id, is_active",
    "historical_sales": "tenant_id, sale_time",
    "subscriptions": "id, tenant_id, plan_id, status, current_period_start, current_period_end, "
                     "cancel_at_period_end, cancelled_at, created_at, metadata",
    "plans": "id, display_name, base_price_cents, billing_interval, razorpay_plan_id",
    "integration_connections": "id, tenant_id, provider, status, last_sync_at, last_sync_status, error_code, "
                               "status_changed_at, created_at",
    "forecast_runs": "id, tenant_id, status, created_at, started_at, completed_at, horizon_weeks, error_code, metrics",
    "hybrid_forecast_runs": "id, tenant_id, status, created_at, completed_at, horizon_weeks, error_code, trigger_source",
    "model_release_state": "tenant_id, industry, active_version, previous_version, updated_at",
    "model_release_jobs": "id, tenant_id, industry, kind, status, created_at, updated_at, attempt, horizon_weeks, "
                          "error_code, lease_expires_at, artifact_version, report",
    "usage_events": "tenant_id, meter, quantity, occurred_at, metadata",
    "audit_log": "tenant_id, action, entity_type, occurred_at",
    "external_signals": "tenant_id, created_at",
    "platform_audit_events": "id, occurred_at, actor_user_id, actor_email, actor_role, action, target_type, "
                             "target_id, tenant_id, outcome, detail, ip_address, user_agent, request_id",
    "platform_api_minute_metrics": "minute, instance_id, route_group, requests, errors_4xx, errors_5xx, latency_buckets",
}

HELPERS = {
    "sanket_platform_jnum(jsonb)": """CREATE FUNCTION public.sanket_platform_jnum(p jsonb) RETURNS numeric
        LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN jsonb_typeof(p) = 'number' THEN (p #>> '{}')::numeric END $$""",
    "sanket_platform_jbool(jsonb)": """CREATE FUNCTION public.sanket_platform_jbool(p jsonb) RETURNS boolean
        LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN jsonb_typeof(p) = 'boolean' THEN (p #>> '{}')::boolean END $$""",
    "sanket_platform_jtime(text)": """CREATE FUNCTION public.sanket_platform_jtime(p text) RETURNS timestamptz
        LANGUAGE plpgsql STABLE AS $$ BEGIN RETURN p::timestamptz; EXCEPTION WHEN others THEN RETURN NULL; END $$""",
}

DIRECTORY_FUNCTIONS = {
    "sanket_platform_tenants()": f"""CREATE FUNCTION public.sanket_platform_tenants()
        RETURNS TABLE(tenant_id uuid, slug text, display_name text, account_kind text, industry text, status text,
                      tier text, created_at timestamptz, trial_ends_at timestamptz, contract_ends_at timestamptz,
                      max_skus integer, max_users integer, onboarding_status text, onboarding_completed_at timestamptz)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT t.id, t.slug::text, t.display_name, t.account_kind::text, t.industry::text, t.status::text,
               t.tier::text, t.created_at, t.trial_ends_at, t.contract_ends_at, t.max_skus, t.max_users::integer,
               t.settings->'onboarding'->>'status',
               public.sanket_platform_jtime(t.settings->'onboarding'->>'completed_at')
        FROM public.tenants t WHERE {_NOT_OPERATOR} $$""",
    "sanket_platform_tenant_stats()": f"""CREATE FUNCTION public.sanket_platform_tenant_stats()
        RETURNS TABLE(tenant_id uuid, users_active integer, users_total integer, last_login_at timestamptz,
                      pending_invites integer, active_skus integer, products integer, active_locations integer,
                      sales_rows bigint, first_sale_at timestamptz, last_sale_at timestamptz,
                      last_import_at timestamptz, integrations_connected integer, integrations_in_error integer)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT t.id,
            (SELECT count(*) FILTER (WHERE u.is_active)::integer FROM public.users u WHERE u.tenant_id = t.id),
            (SELECT count(*)::integer FROM public.users u WHERE u.tenant_id = t.id),
            (SELECT max(u.last_login_at) FROM public.users u WHERE u.tenant_id = t.id AND u.is_active),
            (SELECT count(*)::integer FROM public.invites i
              WHERE i.tenant_id = t.id AND i.status::text = 'pending' AND i.expires_at > now()),
            (SELECT count(*)::integer FROM public.skus s WHERE s.tenant_id = t.id AND s.is_active),
            (SELECT count(*)::integer FROM public.products p WHERE p.tenant_id = t.id),
            (SELECT count(*)::integer FROM public.locations l WHERE l.tenant_id = t.id AND l.is_active),
            hs.sales_rows, hs.first_sale_at, hs.last_sale_at,
            (SELECT max(a.occurred_at) FROM public.audit_log a
              WHERE a.tenant_id = t.id AND a.action IN {_IMPORT_ACTIONS}),
            (SELECT count(*) FILTER (WHERE c.status IN ('connected', 'syncing'))::integer
               FROM public.integration_connections c WHERE c.tenant_id = t.id),
            (SELECT count(*) FILTER (WHERE c.status = 'error')::integer
               FROM public.integration_connections c WHERE c.tenant_id = t.id)
        FROM public.tenants t
        LEFT JOIN LATERAL (SELECT count(*) AS sales_rows, min(h.sale_time) AS first_sale_at,
                                  max(h.sale_time) AS last_sale_at
                           FROM public.historical_sales h WHERE h.tenant_id = t.id) hs ON true
        WHERE {_NOT_OPERATOR} $$""",
    "sanket_platform_subscriptions()": f"""CREATE FUNCTION public.sanket_platform_subscriptions()
        RETURNS TABLE(subscription_id uuid, tenant_id uuid, plan_id text, plan_name text, plan_price_cents integer,
                      billing_interval text, razorpay_billed boolean, status text,
                      current_period_start timestamptz, current_period_end timestamptz,
                      cancel_at_period_end boolean, cancelled_at timestamptz, created_at timestamptz,
                      contract_reference text, is_current boolean)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT s.id, s.tenant_id, s.plan_id, p.display_name, p.base_price_cents, p.billing_interval,
               p.razorpay_plan_id IS NOT NULL, s.status::text, s.current_period_start, s.current_period_end,
               s.cancel_at_period_end, s.cancelled_at, s.created_at, s.metadata->'contract'->>'reference',
               s.id = (SELECT s2.id FROM public.subscriptions s2 WHERE s2.tenant_id = s.tenant_id
                       ORDER BY s2.created_at DESC, s2.id DESC LIMIT 1)
        FROM public.subscriptions s
        JOIN public.plans p ON p.id = s.plan_id
        JOIN public.tenants t ON t.id = s.tenant_id
        WHERE {_NOT_OPERATOR} $$""",
    "sanket_platform_users(text,uuid,text,boolean,integer,integer)": f"""CREATE FUNCTION public.sanket_platform_users(
            p_query text, p_tenant uuid, p_role text, p_active boolean, p_limit integer, p_offset integer)
        RETURNS TABLE(user_id uuid, tenant_id uuid, email text, full_name text, role text, is_active boolean,
                      last_login_at timestamptz, created_at timestamptz, total bigint)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT u.id, u.tenant_id, u.email::text, u.full_name, u.role::text, u.is_active, u.last_login_at,
               u.created_at, count(*) OVER ()
        FROM public.users u JOIN public.tenants t ON t.id = u.tenant_id
        WHERE {_NOT_OPERATOR}
          AND (p_query IS NULL OR strpos(lower(u.email::text), lower(p_query)) > 0
               OR strpos(lower(u.full_name), lower(p_query)) > 0)
          AND (p_tenant IS NULL OR u.tenant_id = p_tenant)
          AND (p_role IS NULL OR u.role::text = p_role)
          AND (p_active IS NULL OR u.is_active = p_active)
        ORDER BY u.created_at DESC, u.id
        LIMIT least(greatest(p_limit, 1), 100) OFFSET greatest(p_offset, 0) $$""",
    "sanket_platform_integrations()": f"""CREATE FUNCTION public.sanket_platform_integrations()
        RETURNS TABLE(connection_id uuid, tenant_id uuid, provider text, status text, last_sync_at timestamptz,
                      last_sync_status text, error_code text, status_changed_at timestamptz, created_at timestamptz)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT c.id, c.tenant_id, c.provider, c.status, c.last_sync_at, c.last_sync_status, c.error_code,
               c.status_changed_at, c.created_at
        FROM public.integration_connections c JOIN public.tenants t ON t.id = c.tenant_id
        WHERE {_NOT_OPERATOR} $$""",
    "sanket_platform_search(text)": f"""CREATE FUNCTION public.sanket_platform_search(p_query text)
        RETURNS TABLE(kind text, id uuid, tenant_id uuid, label text, secondary text)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT r.kind, r.id, r.tenant_id, r.label, r.secondary FROM (
            SELECT 'tenant'::text AS kind, t.id AS id, t.id AS tenant_id, t.display_name AS label,
                   t.slug::text AS secondary
            FROM public.tenants t
            WHERE {_NOT_OPERATOR}
              AND (strpos(lower(t.display_name), lower(p_query)) > 0
                   OR strpos(lower(t.slug::text), lower(p_query)) > 0 OR t.id::text = p_query)
            UNION ALL
            SELECT 'user', u.id, u.tenant_id, u.email::text, u.full_name
            FROM public.users u JOIN public.tenants t ON t.id = u.tenant_id
            WHERE {_NOT_OPERATOR}
              AND (strpos(lower(u.email::text), lower(p_query)) > 0
                   OR strpos(lower(u.full_name), lower(p_query)) > 0)
        ) r
        WHERE char_length(coalesce(p_query, '')) >= 2
        ORDER BY r.kind, r.label
        LIMIT 20 $$""",
    "sanket_platform_customer_actions(integer)": f"""CREATE FUNCTION public.sanket_platform_customer_actions(p_limit integer)
        RETURNS TABLE(tenant_id uuid, action text, entity_type text, occurred_at timestamptz)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT a.tenant_id, a.action, a.entity_type, a.occurred_at
        FROM public.audit_log a JOIN public.tenants t ON t.id = a.tenant_id
        WHERE t.account_kind = 'customer'
        ORDER BY a.occurred_at DESC
        LIMIT least(greatest(p_limit, 1), 100) $$""",
    "sanket_platform_audit_events(uuid,text,uuid,text,timestamptz,timestamptz,integer,integer)": f"""CREATE FUNCTION
        public.sanket_platform_audit_events(p_actor uuid, p_action text, p_tenant uuid, p_outcome text,
                                            p_from timestamptz, p_to timestamptz, p_limit integer, p_offset integer)
        RETURNS TABLE(id bigint, occurred_at timestamptz, actor_user_id uuid, actor_email text, actor_role text,
                      action text, target_type text, target_id text, tenant_id uuid, outcome text, detail jsonb,
                      ip_address inet, user_agent text, request_id text, total bigint)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT e.id, e.occurred_at, e.actor_user_id, e.actor_email::text, e.actor_role, e.action, e.target_type,
               e.target_id, e.tenant_id, e.outcome, e.detail, e.ip_address, e.user_agent, e.request_id,
               count(*) OVER ()
        FROM public.platform_audit_events e
        WHERE (p_actor IS NULL OR e.actor_user_id = p_actor)
          AND (p_action IS NULL OR e.action = p_action OR starts_with(e.action, p_action || '.'))
          AND (p_tenant IS NULL OR e.tenant_id = p_tenant)
          AND (p_outcome IS NULL OR e.outcome = p_outcome)
          AND (p_from IS NULL OR e.occurred_at >= p_from)
          AND (p_to IS NULL OR e.occurred_at < p_to)
        ORDER BY e.occurred_at DESC, e.id DESC
        LIMIT least(greatest(p_limit, 1), 100) OFFSET greatest(p_offset, 0) $$""",
}


def _grants_up() -> None:
    for table, columns in READER_COLUMNS.items():
        op.execute(f"GRANT SELECT ({columns}) ON public.{table} TO sanket_platform_reader")
        op.execute(f"CREATE POLICY platform_reader_read ON public.{table} FOR SELECT TO sanket_platform_reader USING (true)")


def _grants_down() -> None:
    for table, columns in READER_COLUMNS.items():
        op.execute(f"DROP POLICY platform_reader_read ON public.{table}")
        op.execute(f"REVOKE SELECT ({columns}) ON public.{table} FROM sanket_platform_reader")


def _create(functions: dict[str, str], *, executable: bool) -> None:
    op.execute("GRANT CREATE ON SCHEMA public TO sanket_platform_reader")
    for signature, sql in functions.items():
        op.execute(sql)
        op.execute(f"ALTER FUNCTION public.{signature} OWNER TO sanket_platform_reader")
        op.execute(f"REVOKE ALL ON FUNCTION public.{signature} FROM PUBLIC")
        if executable:
            op.execute(f"GRANT EXECUTE ON FUNCTION public.{signature} TO sanket_platform_read")
    op.execute("REVOKE CREATE ON SCHEMA public FROM sanket_platform_reader")


def _drop(functions: dict[str, str]) -> None:
    for signature in reversed(list(functions)):
        op.execute(f"DROP FUNCTION public.{signature}")


def upgrade() -> None:
    _grants_up()
    _create(HELPERS, executable=False)
    _create(DIRECTORY_FUNCTIONS, executable=True)


def downgrade() -> None:
    _drop(DIRECTORY_FUNCTIONS)
    _drop(HELPERS)
    _grants_down()
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_read_functions.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="backend/alembic/versions/0047_platform_read_functions.py backend/tests/test_platform_read_functions.py backend/app/core/database.py"
git add -- backend/alembic/versions/0047_platform_read_functions.py backend/tests/test_platform_read_functions.py
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): column-pinned cross-tenant directory functions" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.8: Migration 0047, part 2: activity functions

**Files:**
- Modify: `backend/alembic/versions/0047_platform_read_functions.py`
- Test: `backend/tests/test_platform_read_functions.py` (append)

**Interfaces:**
- Produces:
  - `sanket_platform_jobs(timestamptz,integer)`
  - `sanket_platform_models()`
  - `sanket_platform_usage()`
  - `sanket_platform_module_usage(integer)`
  - `sanket_platform_api_metrics(timestamptz,timestamptz)`

  Their columns are exactly as in spec §5.3.

- [ ] **Step 1: Write the failing tests (append)**

```python
EXPECTED_RESULTS.update({
    "sanket_platform_jobs(timestamptz,integer)":
        f"TABLE(job_id uuid, tenant_id uuid, kind text, status text, created_at {TS}, started_at {TS}, "
        f"updated_at {TS}, completed_at {TS}, attempt integer, horizon_weeks integer, error_code text, "
        f"trigger_source text, stale boolean)",
    "sanket_platform_models()":
        f"TABLE(tenant_id uuid, industry text, active_version text, previous_version text, release_updated_at {TS}, "
        f"last_evaluated_at {TS}, evaluated_kind text, cohort_size integer, nominal_coverage numeric, "
        f"coverage numeric, pinball numeric, promotable boolean, failed_requirements text[], "
        f"last_forecast_at {TS}, forecast_source text, checkpoint_revision text, served_artifact_version text)",
    "sanket_platform_usage()":
        f"TABLE(tenant_id uuid, period_start {TS}, api_requests numeric, api_first_recorded_at {TS}, "
        f"forecast_runs_30d integer, hybrid_runs_30d integer, imports_30d integer, signal_rows_30d integer)",
    "sanket_platform_module_usage(integer)":
        f"TABLE(tenant_id uuid, module text, requests numeric, last_seen_at {TS})",
    "sanket_platform_api_metrics(timestamptz,timestamptz)":
        f"TABLE(minute {TS}, route_group text, instances integer, requests bigint, errors_4xx bigint, "
        f"errors_5xx bigint, latency_buckets bigint[])",
})
CALLS.update({
    "sanket_platform_jobs(timestamptz,integer)": "SELECT * FROM sanket_platform_jobs(now() - interval '30 days', 500)",
    "sanket_platform_models()": "SELECT * FROM sanket_platform_models()",
    "sanket_platform_usage()": "SELECT * FROM sanket_platform_usage()",
    "sanket_platform_module_usage(integer)": "SELECT * FROM sanket_platform_module_usage(30)",
    "sanket_platform_api_metrics(timestamptz,timestamptz)":
        "SELECT * FROM sanket_platform_api_metrics(now() - interval '1 day', now())",
})


async def test_models_reads_evidence_numbers_and_failed_gates(db_session, platform_db, make_tenant):
    tenant_id = await make_tenant()
    report = {"cohort_size": 312, "nominal_coverage": 0.8, "promotable": False,
              "calibrated": {"coverage": 0.71, "pinball": 3.25, "rows": 312},
              "gate": [{"requirement": "coverage_within_band", "passed": False, "detail": "x"},
                       {"requirement": "beats_baseline", "passed": True, "detail": "y"}]}
    await db_session.execute(text(
        "INSERT INTO model_release_jobs (tenant_id, industry, kind, status, horizon_weeks, report) "
        "VALUES (:t, 'fashion', 'evaluate', 'succeeded', 12, CAST(:r AS jsonb))"),
        {"t": tenant_id, "r": json.dumps(report)})
    await db_session.commit()
    async with platform_db.platform_engine.begin() as conn:
        row = (await conn.execute(text("SELECT * FROM sanket_platform_models() WHERE tenant_id = :t"), {"t": tenant_id})).mappings().one()
    assert row["cohort_size"] == 312
    assert float(row["coverage"]) == pytest.approx(0.71)
    assert float(row["nominal_coverage"]) == pytest.approx(0.8)
    assert float(row["pinball"]) == pytest.approx(3.25)
    assert row["promotable"] is False
    assert row["failed_requirements"] == ["coverage_within_band"]
    assert row["active_version"] is None
    assert row["last_forecast_at"] is None


async def test_jobs_flags_a_stale_release_job(db_session, platform_db, make_tenant):
    tenant_id = await make_tenant()
    await db_session.execute(text(
        "INSERT INTO model_release_jobs (tenant_id, industry, kind, status, horizon_weeks, lease_expires_at, created_at) "
        "VALUES (:t, 'fashion', 'train', 'running', 12, now() - interval '1 minute', now() - interval '2 hours')"),
        {"t": tenant_id})
    await db_session.commit()
    async with platform_db.platform_engine.begin() as conn:
        rows = (await conn.execute(text(
            "SELECT kind, stale FROM sanket_platform_jobs(now() - interval '1 day', 500) WHERE tenant_id = :t"),
            {"t": tenant_id})).all()
    assert [tuple(r) for r in rows] == [("model_train", True)]


async def test_usage_reports_no_api_history_as_null_first_record(platform_db, make_tenant):
    tenant_id = await make_tenant()
    async with platform_db.platform_engine.begin() as conn:
        row = (await conn.execute(text("SELECT * FROM sanket_platform_usage() WHERE tenant_id = :t"), {"t": tenant_id})).mappings().one()
    assert row["api_first_recorded_at"] is None
    assert row["period_start"] is not None


async def test_module_usage_ignores_events_without_a_module(db_session, platform_db, make_tenant):
    tenant_id = await make_tenant()
    await db_session.execute(text(
        "INSERT INTO usage_events (tenant_id, meter, quantity, metadata) VALUES "
        "(:t, 'api_request', 3, '{\"module\": \"forecasts\"}'::jsonb), (:t, 'api_request', 9, '{}'::jsonb)"),
        {"t": tenant_id})
    await db_session.commit()
    async with platform_db.platform_engine.begin() as conn:
        rows = (await conn.execute(text(
            "SELECT module, requests FROM sanket_platform_module_usage(30) WHERE tenant_id = :t"), {"t": tenant_id})).all()
    assert [(r[0], int(r[1])) for r in rows] == [("forecasts", 3)]
```

Because `EXPECTED_RESULTS` and `CALLS` gain entries, the parametrized column and
grant tests, and the canary test, now cover these five functions too.
`pytest.mark.parametrize(sorted(EXPECTED_RESULTS))` is evaluated at collection
time, so put the `update(...)` calls directly after the two dict literals at the
top of the module, not at the bottom.

- [ ] **Step 2: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_read_functions.py -q`
Expected: the five new signatures FAIL their column test with `None`, and the
functional tests fail with `function ... does not exist`.

- [ ] **Step 3: Implement**

Add to `0047_platform_read_functions.py` below `DIRECTORY_FUNCTIONS`:

```python
ACTIVITY_FUNCTIONS = {
    "sanket_platform_jobs(timestamptz,integer)": f"""CREATE FUNCTION public.sanket_platform_jobs(p_since timestamptz, p_limit integer)
        RETURNS TABLE(job_id uuid, tenant_id uuid, kind text, status text, created_at timestamptz,
                      started_at timestamptz, updated_at timestamptz, completed_at timestamptz, attempt integer,
                      horizon_weeks integer, error_code text, trigger_source text, stale boolean)
        LANGUAGE sql {_DEFINER} AS $$
        WITH jobs AS (
            SELECT f.id AS job_id, f.tenant_id AS tenant_id, 'forecast'::text AS kind, f.status::text AS status,
                   f.created_at AS created_at, f.started_at AS started_at, NULL::timestamptz AS updated_at,
                   f.completed_at AS completed_at, NULL::integer AS attempt, f.horizon_weeks::integer AS horizon_weeks,
                   f.error_code AS error_code, NULL::text AS trigger_source,
                   (f.status::text = 'pending' AND f.created_at < now() - interval '15 minutes')
                   OR (f.status::text = 'running'
                       AND COALESCE(f.started_at, f.created_at) < now() - interval '20 minutes') AS stale
            FROM public.forecast_runs f
            WHERE f.created_at >= p_since OR f.status::text IN ('pending', 'running')
            UNION ALL
            SELECT h.id, h.tenant_id, 'hybrid', h.status, h.created_at, NULL, NULL, h.completed_at, NULL,
                   h.horizon_weeks, h.error_code, h.trigger_source,
                   (h.status = 'pending' AND h.created_at < now() - interval '15 minutes')
                   OR (h.status = 'running' AND h.created_at < now() - interval '20 minutes')
            FROM public.hybrid_forecast_runs h
            WHERE h.created_at >= p_since OR h.status IN ('pending', 'running')
            UNION ALL
            SELECT j.id, j.tenant_id, 'model_' || j.kind, j.status, j.created_at, NULL, j.updated_at,
                   CASE WHEN j.status IN ('succeeded', 'failed') THEN j.updated_at END, j.attempt, j.horizon_weeks,
                   j.error_code, NULL,
                   (j.status = 'running' AND j.lease_expires_at <= now())
                   OR (j.status = 'queued' AND j.created_at < now() - interval '15 minutes')
            FROM public.model_release_jobs j
            WHERE j.created_at >= p_since OR j.status IN ('queued', 'running')
        )
        SELECT jb.job_id, jb.tenant_id, jb.kind, jb.status, jb.created_at, jb.started_at, jb.updated_at,
               jb.completed_at, jb.attempt, jb.horizon_weeks, jb.error_code, jb.trigger_source, jb.stale
        FROM jobs jb JOIN public.tenants t ON t.id = jb.tenant_id
        WHERE {_NOT_OPERATOR}
        ORDER BY jb.created_at DESC, jb.job_id
        LIMIT least(greatest(p_limit, 1), 500) $$""",
    "sanket_platform_models()": f"""CREATE FUNCTION public.sanket_platform_models()
        RETURNS TABLE(tenant_id uuid, industry text, active_version text, previous_version text,
                      release_updated_at timestamptz, last_evaluated_at timestamptz, evaluated_kind text,
                      cohort_size integer, nominal_coverage numeric, coverage numeric, pinball numeric,
                      promotable boolean, failed_requirements text[], last_forecast_at timestamptz,
                      forecast_source text, checkpoint_revision text, served_artifact_version text)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT t.id, t.industry::text, st.active_version, st.previous_version, st.updated_at,
               ev.updated_at, ev.kind,
               public.sanket_platform_jnum(ev.report->'cohort_size')::integer,
               public.sanket_platform_jnum(ev.report->'nominal_coverage'),
               public.sanket_platform_jnum(ev.report->'calibrated'->'coverage'),
               public.sanket_platform_jnum(ev.report->'calibrated'->'pinball'),
               public.sanket_platform_jbool(ev.report->'promotable'),
               ARRAY(SELECT g->>'requirement'
                     FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ev.report->'gate') = 'array'
                                                    THEN ev.report->'gate' ELSE '[]'::jsonb END) g
                     WHERE public.sanket_platform_jbool(g->'passed') IS FALSE),
               fr.completed_at, COALESCE(fr.metrics->>'source', fr.metrics->>'model'),
               fr.metrics->'model_lineage'->>'weights_revision',
               fr.metrics->'model_lineage'->>'artifact_version'
        FROM public.tenants t
        LEFT JOIN public.model_release_state st ON st.tenant_id = t.id AND st.industry = t.industry
        LEFT JOIN LATERAL (
            SELECT j.updated_at, j.kind, j.report FROM public.model_release_jobs j
            WHERE j.tenant_id = t.id AND j.industry = t.industry AND j.status = 'succeeded' AND j.report IS NOT NULL
            ORDER BY j.updated_at DESC, j.id DESC LIMIT 1) ev ON true
        LEFT JOIN LATERAL (
            SELECT f.completed_at, f.metrics FROM public.forecast_runs f
            WHERE f.tenant_id = t.id AND f.status::text = 'completed'
            ORDER BY f.completed_at DESC NULLS LAST, f.id DESC LIMIT 1) fr ON true
        WHERE {_NOT_OPERATOR} $$""",
    "sanket_platform_usage()": f"""CREATE FUNCTION public.sanket_platform_usage()
        RETURNS TABLE(tenant_id uuid, period_start timestamptz, api_requests numeric,
                      api_first_recorded_at timestamptz, forecast_runs_30d integer, hybrid_runs_30d integer,
                      imports_30d integer, signal_rows_30d integer)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT t.id, ps.period_start,
            (SELECT COALESCE(sum(e.quantity), 0) FROM public.usage_events e
              WHERE e.tenant_id = t.id AND e.meter = 'api_request' AND e.occurred_at >= ps.period_start),
            (SELECT min(e.occurred_at) FROM public.usage_events e
              WHERE e.tenant_id = t.id AND e.meter = 'api_request'),
            (SELECT count(*)::integer FROM public.forecast_runs f
              WHERE f.tenant_id = t.id AND f.created_at >= now() - interval '30 days'),
            (SELECT count(*)::integer FROM public.hybrid_forecast_runs h
              WHERE h.tenant_id = t.id AND h.created_at >= now() - interval '30 days'),
            (SELECT count(*)::integer FROM public.audit_log a
              WHERE a.tenant_id = t.id AND a.occurred_at >= now() - interval '30 days'
                AND a.action IN {_IMPORT_ACTIONS}),
            (SELECT count(*)::integer FROM public.external_signals s
              WHERE s.tenant_id = t.id AND s.created_at >= now() - interval '30 days')
        FROM public.tenants t
        CROSS JOIN LATERAL (
            SELECT COALESCE(
                (SELECT s.current_period_start FROM public.subscriptions s WHERE s.tenant_id = t.id
                 ORDER BY s.created_at DESC, s.id DESC LIMIT 1),
                date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS period_start) ps
        WHERE {_NOT_OPERATOR} $$""",
    "sanket_platform_module_usage(integer)": f"""CREATE FUNCTION public.sanket_platform_module_usage(p_days integer)
        RETURNS TABLE(tenant_id uuid, module text, requests numeric, last_seen_at timestamptz)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT e.tenant_id, e.metadata->>'module', sum(e.quantity), max(e.occurred_at)
        FROM public.usage_events e JOIN public.tenants t ON t.id = e.tenant_id
        WHERE {_NOT_OPERATOR} AND e.meter = 'api_request' AND e.metadata ? 'module'
          AND e.occurred_at >= now() - make_interval(days => least(greatest(p_days, 1), 90))
        GROUP BY e.tenant_id, e.metadata->>'module' $$""",
    "sanket_platform_api_metrics(timestamptz,timestamptz)": f"""CREATE FUNCTION
        public.sanket_platform_api_metrics(p_from timestamptz, p_to timestamptz)
        RETURNS TABLE(minute timestamptz, route_group text, instances integer, requests bigint, errors_4xx bigint,
                      errors_5xx bigint, latency_buckets bigint[])
        LANGUAGE sql {_DEFINER} AS $$
        WITH picked AS (
            SELECT m.* FROM public.platform_api_minute_metrics m
            WHERE m.minute >= p_from AND m.minute < p_to AND p_to - p_from <= interval '8 days'),
        buckets AS (
            SELECT p.minute, p.route_group, b.ord, sum(b.value)::bigint AS value
            FROM picked p, unnest(p.latency_buckets) WITH ORDINALITY AS b(value, ord)
            GROUP BY p.minute, p.route_group, b.ord)
        SELECT p.minute, p.route_group, count(DISTINCT p.instance_id)::integer, sum(p.requests)::bigint,
               sum(p.errors_4xx)::bigint, sum(p.errors_5xx)::bigint,
               (SELECT array_agg(bk.value ORDER BY bk.ord) FROM buckets bk
                WHERE bk.minute = p.minute AND bk.route_group = p.route_group)
        FROM picked p
        GROUP BY p.minute, p.route_group
        ORDER BY p.minute, p.route_group $$""",
}
```

Change `upgrade()` and `downgrade()` to:

```python
def upgrade() -> None:
    _grants_up()
    _create(HELPERS, executable=False)
    _create(DIRECTORY_FUNCTIONS, executable=True)
    _create(ACTIVITY_FUNCTIONS, executable=True)


def downgrade() -> None:
    _drop(ACTIVITY_FUNCTIONS)
    _drop(DIRECTORY_FUNCTIONS)
    _drop(HELPERS)
    _grants_down()
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_read_functions.py -q`
Expected: all pass.

- [ ] **Step 5: Add the report-shape contract test**

Append to `backend/tests/test_platform_read_functions.py`. It reads the release
worker's own source, so a renamed report key fails here:

```python
def test_models_reads_keys_the_release_worker_writes():
    from pathlib import Path

    worker = (Path(__file__).resolve().parents[1] / "ml/sanket_ml/training/release_evidence.py").read_text(encoding="utf-8")
    for key in ('"cohort_size"', '"nominal_coverage"', '"calibrated"', '"coverage"', '"pinball"', '"promotable"',
                '"gate"', '"requirement"', '"passed"'):
        assert key in worker, key
```

Run it. If it fails, find the key the worker actually writes with
`grep -n "coverage\|pinball\|cohort" backend/ml/sanket_ml/training/release_evidence.py`.
Fix the function's JSON path in the migration, not the test.

- [ ] **Step 6: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="backend/alembic/versions/0047_platform_read_functions.py backend/tests/test_platform_read_functions.py"
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): cross-tenant jobs, models, usage and API metrics functions" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.9: Platform role probe and isolation-check extension

**Files:**
- Modify: `backend/app/core/database.py`
- Test: `backend/tests/test_platform_role_probe.py`

**Interfaces:**
- Consumes: `Database.platform_engine` (Task 1.7).
- Produces:
  - `PLATFORM_READ_FUNCTIONS: tuple[str, ...]` in `app.core.database`;
  - `Database.platform_role_problems() -> list[str]`, empty when the role is
    safe.
- `assert_tenant_isolation_enforced` now also rejects `sanket_app` membership in
  `sanket_platform_reader`, `sanket_platform_writer` or `sanket_platform_read`.

- [ ] **Step 1: Write the failing test**

```python
"""The platform read connection must be discovery-only, like the scheduler's (spec §5.4)."""

from __future__ import annotations

import pytest
from sqlalchemy import text

from tests.platform_fixtures import platform_db  # noqa: F401


async def test_safe_role_has_no_problems(platform_db):
    assert await platform_db.platform_role_problems() == []


async def test_unset_url_is_reported(app_role_db):
    assert await app_role_db.platform_role_problems() == ["PLATFORM_DATABASE_URL is not configured"]


async def test_direct_table_grant_is_unsafe(platform_db, db_session):
    await db_session.execute(text("GRANT SELECT ON products TO sanket_platform_read"))
    await db_session.commit()
    try:
        problems = await platform_db.platform_role_problems()
    finally:
        await db_session.execute(text("REVOKE SELECT ON products FROM sanket_platform_read"))
        await db_session.commit()
    assert any("direct privileges" in p for p in problems)


async def test_app_role_membership_is_unsafe(platform_db, db_session):
    await db_session.execute(text("GRANT sanket_app TO sanket_platform_read"))
    await db_session.commit()
    try:
        problems = await platform_db.platform_role_problems()
    finally:
        await db_session.execute(text("REVOKE sanket_app FROM sanket_platform_read"))
        await db_session.commit()
    assert any("member of sanket_app" in p for p in problems)


async def test_missing_function_grant_is_reported(platform_db, db_session):
    await db_session.execute(text("REVOKE EXECUTE ON FUNCTION sanket_platform_models() FROM sanket_platform_read"))
    await db_session.commit()
    try:
        problems = await platform_db.platform_role_problems()
    finally:
        await db_session.execute(text("GRANT EXECUTE ON FUNCTION sanket_platform_models() TO sanket_platform_read"))
        await db_session.commit()
    assert any("public.sanket_platform_models()" in p for p in problems)


async def test_superuser_url_is_unsafe(app_role_db):
    import os

    from app.core.database import Database

    settings = app_role_db._settings.model_copy(update={"platform_database_url": os.environ["DATABASE_URL"]})
    db = Database(settings)
    try:
        problems = await db.platform_role_problems()
    finally:
        await db.close()
    assert any("SUPERUSER" in p for p in problems)


@pytest.mark.parametrize("role", ["sanket_platform_reader", "sanket_platform_writer", "sanket_platform_read"])
async def test_app_role_membership_in_platform_roles_aborts_startup(app_role_db, db_session, role):
    await db_session.execute(text(f"GRANT {role} TO sanket_app"))
    await db_session.commit()
    try:
        with pytest.raises(RuntimeError, match="capability"):
            await app_role_db.assert_tenant_isolation_enforced(strict=True)
    finally:
        await db_session.execute(text(f"REVOKE {role} FROM sanket_app"))
        await db_session.commit()
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_role_probe.py -q`
Expected: FAIL. `'Database' object has no attribute 'platform_role_problems'`,
and the membership test does not raise.

- [ ] **Step 3: Implement**

In `app/core/database.py`, add above `class Database`:

```python
# Every function sanket_platform_read must be able to execute (migration 0047).
PLATFORM_READ_FUNCTIONS: tuple[str, ...] = (
    "public.sanket_platform_tenants()",
    "public.sanket_platform_tenant_stats()",
    "public.sanket_platform_subscriptions()",
    "public.sanket_platform_users(text,uuid,text,boolean,integer,integer)",
    "public.sanket_platform_integrations()",
    "public.sanket_platform_search(text)",
    "public.sanket_platform_customer_actions(integer)",
    "public.sanket_platform_audit_events(uuid,text,uuid,text,timestamptz,timestamptz,integer,integer)",
    "public.sanket_platform_jobs(timestamptz,integer)",
    "public.sanket_platform_models()",
    "public.sanket_platform_usage()",
    "public.sanket_platform_module_usage(integer)",
    "public.sanket_platform_api_metrics(timestamptz,timestamptz)",
)

_PLATFORM_ROLE_PROBE = """SELECT r.rolsuper AS superuser, r.rolbypassrls AS bypassrls,
    EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relrowsecurity
          AND (has_table_privilege(current_user, c.oid, 'SELECT,INSERT,UPDATE,DELETE')
               OR has_any_column_privilege(current_user, c.oid, 'SELECT,INSERT,UPDATE'))) AS table_access,
    pg_has_role(current_user, 'sanket_app', 'MEMBER')
        OR pg_has_role(current_user, 'sanket_identity_lookup', 'MEMBER')
        OR pg_has_role(current_user, 'sanket_scheduler', 'MEMBER')
        OR pg_has_role(current_user, 'sanket_platform_reader', 'MEMBER')
        OR pg_has_role(current_user, 'sanket_platform_writer', 'MEMBER') AS capability_member,
    (SELECT array_agg(f ORDER BY f) FROM unnest(CAST(:functions AS text[])) f
      WHERE to_regprocedure(f) IS NULL
         OR NOT has_function_privilege(current_user, to_regprocedure(f), 'EXECUTE')) AS missing_functions
    FROM pg_roles r WHERE r.rolname = current_user"""
```

Add to `class Database`:

```python
    async def platform_role_problems(self) -> list[str]:
        """Why the platform read connection is unusable or unsafe; empty when it is safe.

        Mirrors the scheduler probe in worker_tenant_ids: the role must be able
        to run the reviewed functions and nothing else.
        """
        engine = self._platform_engine
        if engine is None:
            return ["PLATFORM_DATABASE_URL is not configured"]
        try:
            async with engine.connect() as conn:
                row = (await conn.execute(
                    text(_PLATFORM_ROLE_PROBE), {"functions": list(PLATFORM_READ_FUNCTIONS)}
                )).mappings().first()
        except Exception as exc:
            return [f"the platform read role could not be inspected ({type(exc).__name__})"]
        if row is None:
            return ["the platform read role could not be inspected"]
        problems: list[str] = []
        if row["superuser"] is not False:
            problems.append("the role is a SUPERUSER")
        if row["bypassrls"] is not False:
            problems.append("the role has BYPASSRLS")
        if row["table_access"] is not False:
            problems.append("the role has direct privileges on a row-level-secured table")
        if row["capability_member"] is not False:
            problems.append("the role is a member of sanket_app or a capability role")
        if row["missing_functions"]:
            problems.append("the role cannot execute: " + ", ".join(row["missing_functions"]))
        return problems
```

In `assert_tenant_isolation_enforced`, extend the `capability_access` query. It
stays one scalar, so the existing mocked tests in `test_rls_startup_guard.py`
keep their `side_effect` counts:

```python
                capability_access = await conn.scalar(text("""
                    SELECT pg_has_role(current_user,'sanket_identity_lookup','MEMBER')
                        OR pg_has_role(current_user,'sanket_scheduler','MEMBER')
                        OR pg_has_role(current_user,'sanket_platform_reader','MEMBER')
                        OR pg_has_role(current_user,'sanket_platform_writer','MEMBER')
                        OR pg_has_role(current_user,'sanket_platform_read','MEMBER')
                        OR EXISTS (SELECT 1 FROM pg_class c
                            WHERE c.relrowsecurity AND c.relowner=(
                                SELECT oid FROM pg_roles WHERE rolname=current_user))
                """))
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_role_probe.py tests/test_rls_startup_guard.py tests/test_rls_capabilities.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="backend/app/core/database.py backend/tests/test_platform_role_probe.py"
git add -- backend/tests/test_platform_role_probe.py
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): probe the platform read role and refuse app-role membership" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.10: Startup refuses an unsafe platform role in production

**Files:**
- Modify: `backend/app/main.py` (add `_check_platform_read`; call it in
  `lifespan` right after the production isolation check)
- Test: `backend/tests/test_platform_startup.py`

**Interfaces:**
- Consumes: `Database.platform_role_problems()`.
- Produces:
  - `app.main._check_platform_read(db, settings) -> list[str]`;
  - `app.state.platform_read_problems: list[str]`, set during lifespan.

- [ ] **Step 1: Write the failing test**

```python
"""Production never serves without a safe platform read role (spec §5.4)."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.main import _check_platform_read


def _db(problems):
    return SimpleNamespace(platform_role_problems=AsyncMock(return_value=problems))


async def test_production_aborts_on_any_problem():
    with pytest.raises(RuntimeError, match="PLATFORM_DATABASE_URL"):
        await _check_platform_read(_db(["the role is a SUPERUSER"]), SimpleNamespace(is_production=True))


async def test_production_starts_with_a_safe_role():
    assert await _check_platform_read(_db([]), SimpleNamespace(is_production=True)) == []


async def test_development_keeps_running_and_reports_the_problem():
    problems = await _check_platform_read(_db(["PLATFORM_DATABASE_URL is not configured"]),
                                          SimpleNamespace(is_production=False))
    assert problems == ["PLATFORM_DATABASE_URL is not configured"]


async def test_lifespan_records_the_problems_on_app_state(setup_schema):
    from app.config import get_settings
    from app.main import create_app

    get_settings.cache_clear()
    app = create_app()
    async with app.router.lifespan_context(app):
        assert app.state.platform_read_problems == ["PLATFORM_DATABASE_URL is not configured"]
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_startup.py -q`
Expected: FAIL with `ImportError: cannot import name '_check_platform_read'`.

- [ ] **Step 3: Implement**

In `app/main.py`, above `lifespan`:

```python
async def _check_platform_read(db, settings) -> list[str]:
    """Refuse to serve in production unless the platform read role is safe."""
    problems = await db.platform_role_problems()
    if problems and settings.is_production:
        raise RuntimeError(
            "Refusing to start: the platform admin console needs PLATFORM_DATABASE_URL "
            "with a safe read-only role — " + "; ".join(problems)
        )
    if problems:
        log.warning("startup.platform_read.unavailable", problems=problems)
    return problems
```

In `lifespan`, directly after the `if settings.is_production:` isolation block:

```python
    try:
        fastapi_app.state.platform_read_problems = await _check_platform_read(db, settings)
    except Exception:
        await db.close()
        raise
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_startup.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="backend/app/main.py backend/tests/test_platform_startup.py"
git add -- backend/tests/test_platform_startup.py
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): production startup refuses an unsafe platform read role" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.11: Carry Firebase's second factor onto the request

**Files:**
- Modify: `backend/app/core/firebase_auth.py` (`_normalize`)
- Modify: `backend/app/middleware/tenant_context.py` (`dispatch`)
- Test: `backend/tests/test_second_factor_claim.py`

**Interfaces:**
- Produces:
  - `NormalizedIdentity["second_factor"]: str | None`;
  - `request.state.auth_second_factor: str | None`, which is always set and is
    `None` for dev tokens.

- [ ] **Step 1: Write the failing test**

```python
"""A verified Firebase token's second factor reaches request.state (spec §4.4)."""

import uuid

from fastapi import FastAPI, Request
from httpx import ASGITransport, AsyncClient

from app.core.firebase_auth import FirebaseVerifier, NormalizedIdentity

CLAIMS = {"uid": "u1", "puid": str(uuid.uuid4()), "tid": str(uuid.uuid4()), "role": "owner", "ind": "fashion"}


def test_normalize_surfaces_the_second_factor():
    identity = FirebaseVerifier._normalize({**CLAIMS, "firebase": {"sign_in_second_factor": "totp"}}, source="firebase")
    assert identity["second_factor"] == "totp"


def test_normalize_leaves_single_factor_tokens_without_one():
    assert FirebaseVerifier._normalize(dict(CLAIMS), source="dev")["second_factor"] is None
    assert FirebaseVerifier._normalize({**CLAIMS, "firebase": "not-a-dict"}, source="firebase")["second_factor"] is None


async def test_middleware_copies_the_second_factor(monkeypatch):
    from app.middleware import tenant_context
    from app.middleware.tenant_context import TenantContextMiddleware

    class StubVerifier:
        def verify(self, token):
            return NormalizedIdentity(**CLAIMS, email=None, source="firebase", second_factor="totp")

    monkeypatch.setattr(tenant_context, "get_verifier", lambda: StubVerifier())
    app = FastAPI()
    app.add_middleware(TenantContextMiddleware)

    @app.get("/api/v1/probe")
    async def probe(request: Request):
        return {"second_factor": request.state.auth_second_factor}

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.get("/api/v1/probe", headers={"Authorization": "Bearer stub"})
    assert response.json() == {"second_factor": "totp"}
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_second_factor_claim.py -q`
Expected: FAIL with `KeyError: 'second_factor'`.

- [ ] **Step 3: Implement**

In `FirebaseVerifier._normalize`, add before `identity = NormalizedIdentity(`:

```python
        firebase_claims = decoded.get("firebase")
        second_factor = (
            firebase_claims.get("sign_in_second_factor") if isinstance(firebase_claims, dict) else None
        )
```

Add `second_factor=str(second_factor) if second_factor else None,` to the
`NormalizedIdentity(...)` call.

In `TenantContextMiddleware.dispatch`, beside the other initial values, add
`request.state.auth_second_factor = None`. Beside
`request.state.firebase_uid = identity.get("uid")`, add
`request.state.auth_second_factor = identity.get("second_factor")`.

- [ ] **Step 4: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_second_factor_claim.py tests/test_auth.py -q`
Expected: all pass. If `tests/test_auth.py` does not exist, run the suites that
`grep -l "_normalize\|TenantContextMiddleware" tests/*.py` lists.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="backend/app/core/firebase_auth.py backend/app/middleware/tenant_context.py backend/tests/test_second_factor_claim.py"
git add -- backend/tests/test_second_factor_claim.py
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(auth): carry Firebase's second-factor claim onto the request" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.12: Fail-closed platform audit writer

**Files:**
- Create: `backend/app/services/admin/__init__.py`
- Create: `backend/app/services/admin/audit.py`
- Test: `backend/tests/test_platform_audit_writer.py`

**Interfaces:**
- Produces, in `app.services.admin.audit`:
  - `PlatformActor(user_id: uuid.UUID, email: str, role: str)`, a frozen
    dataclass;
  - `async record_platform_event(session, *, actor_user_id, action, target_type, target_id=None, tenant_id=None, outcome="success", detail=None, request=None) -> int`;
  - `async record_tenant_mutation(session, *, actor: PlatformActor, tenant_id, industry, action, entity_type, entity_id, reason, details, old_value=None, request=None) -> None`;
  - `async record_best_effort(db, *, actor_user_id, action, target_type, outcome, target_id=None, tenant_id=None, detail=None, request=None) -> None`.

- [ ] **Step 1: Write the failing test**

```python
"""Platform audit fails closed and mirrors into the customer's own audit log (spec §7.1)."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from structlog.testing import capture_logs

from app.models.enums import IndustryCode
from app.services.admin.audit import PlatformActor, record_best_effort, record_tenant_mutation
from tests.platform_fixtures import make_operator, operator_tenant  # noqa: F401


async def test_mutation_writes_both_logs(app_role_db, db_session, make_operator, make_tenant):
    user_id, email = await make_operator("admin")
    tenant_id = await make_tenant()
    async with app_role_db.session(str(tenant_id)) as session:
        await record_tenant_mutation(
            session, actor=PlatformActor(user_id, email, "admin"), tenant_id=tenant_id,
            industry=IndustryCode.fashion, action="platform.tenant.update", entity_type="tenant",
            entity_id=str(tenant_id), reason="Correcting the display name", details={"field": "display_name"})
    platform = await db_session.scalar(text(
        "SELECT count(*) FROM platform_audit_events WHERE tenant_id = :t AND action = 'platform.tenant.update'"), {"t": tenant_id})
    tenant_row = (await db_session.execute(text(
        "SELECT user_id, new_value FROM audit_log WHERE tenant_id = :t AND action = 'platform.tenant.update'"), {"t": tenant_id})).one()
    assert platform == 1
    assert tenant_row.user_id == user_id
    assert tenant_row.new_value["actor_email"] == email
    assert tenant_row.new_value["reason"] == "Correcting the display name"


async def test_failed_audit_rolls_the_action_back(app_role_db, db_session, make_tenant):
    tenant_id = await make_tenant()
    impostor = PlatformActor(uuid.uuid4(), "nobody@example.com", "super_admin")
    with pytest.raises(DBAPIError, match="not an active platform admin"):
        async with app_role_db.session(str(tenant_id)) as session:
            await session.execute(text("UPDATE tenants SET display_name = 'Renamed by test' WHERE id = :t"), {"t": tenant_id})
            await record_tenant_mutation(
                session, actor=impostor, tenant_id=tenant_id, industry=IndustryCode.fashion,
                action="platform.tenant.update", entity_type="tenant", entity_id=str(tenant_id),
                reason="This must not stick", details={})
    name = await db_session.scalar(text("SELECT display_name FROM tenants WHERE id = :t"), {"t": tenant_id})
    mirrored = await db_session.scalar(text(
        "SELECT count(*) FROM audit_log WHERE tenant_id = :t AND action = 'platform.tenant.update'"), {"t": tenant_id})
    assert name != "Renamed by test"
    assert mirrored == 0


async def test_best_effort_records_a_denied_attempt(app_role_db, db_session):
    actor = uuid.uuid4()
    await record_best_effort(app_role_db, actor_user_id=actor, action="platform.access.denied",
                             target_type="console", outcome="denied", target_id="/api/v1/admin/me")
    outcome = await db_session.scalar(text(
        "SELECT outcome FROM platform_audit_events WHERE actor_user_id = :a"), {"a": actor})
    assert outcome == "denied"


async def test_best_effort_never_raises(app_role_db):
    with capture_logs() as logs:
        await record_best_effort(app_role_db, actor_user_id=uuid.uuid4(), action="not a platform action",
                                 target_type="console", outcome="denied")
    assert any(entry["event"] == "platform.audit.best_effort_failed" for entry in logs)
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_audit_writer.py -q`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.services.admin'`.

- [ ] **Step 3: Implement**

`backend/app/services/admin/__init__.py`:

```python
"""Services behind /api/v1/admin (spec §13)."""
```

`backend/app/services/admin/audit.py`:

```python
"""Fail-closed platform audit, mirrored into the customer's own audit log (spec §7.1)."""

from __future__ import annotations

import ipaddress
import json
import uuid
from dataclasses import dataclass
from typing import Any

import structlog
from fastapi import Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import IndustryCode
from app.services import audit as tenant_audit

log = structlog.get_logger(__name__)

_RECORD = text(
    "SELECT public.sanket_platform_record_event(:actor, :action, :target_type, :target_id, :tenant, "
    ":outcome, CAST(:detail AS jsonb), CAST(:ip AS inet), :user_agent, :request_id)"
)


@dataclass(frozen=True)
class PlatformActor:
    """Who acted. Grants nothing: the database re-checks the role on every write."""

    user_id: uuid.UUID
    email: str
    role: str


def _client_ip(request: Request | None) -> str | None:
    host = request.client.host if request is not None and request.client else None
    try:
        return str(ipaddress.ip_address(host)) if host else None
    except ValueError:
        return None


async def record_platform_event(
    session: AsyncSession, *, actor_user_id: uuid.UUID | None, action: str, target_type: str,
    target_id: str | None = None, tenant_id: uuid.UUID | None = None, outcome: str = "success",
    detail: dict[str, Any] | None = None, request: Request | None = None,
) -> int:
    """Insert in the caller's transaction. Errors propagate so the action fails with it."""
    event_id = await session.scalar(_RECORD, {
        "actor": actor_user_id, "action": action, "target_type": target_type, "target_id": target_id,
        "tenant": tenant_id, "outcome": outcome, "detail": json.dumps(detail or {}, default=str),
        "ip": _client_ip(request),
        "user_agent": request.headers.get("User-Agent") if request is not None else None,
        "request_id": getattr(request.state, "request_id", None) if request is not None else None,
    })
    if event_id is None:
        raise RuntimeError("platform audit event was not recorded")
    return int(event_id)


async def record_tenant_mutation(
    session: AsyncSession, *, actor: PlatformActor, tenant_id: uuid.UUID, industry: IndustryCode,
    action: str, entity_type: str, entity_id: str | None, reason: str, details: dict[str, Any],
    old_value: dict[str, Any] | None = None, request: Request | None = None,
) -> None:
    """Both logs, same transaction, both strict: the customer sees what staff changed."""
    await record_platform_event(
        session, actor_user_id=actor.user_id, action=action, target_type=entity_type, target_id=entity_id,
        tenant_id=tenant_id, detail={"reason": reason, **details}, request=request,
    )
    await tenant_audit.record(
        session, tenant_id=tenant_id, industry=industry, user_id=actor.user_id, action=action,
        entity_type=entity_type, entity_id=entity_id, old_value=old_value,
        new_value={"actor_email": actor.email, "actor_role": actor.role, "reason": reason, **details},
        ip_address=_client_ip(request),
        user_agent=request.headers.get("User-Agent") if request is not None else None,
        request_id=getattr(request.state, "request_id", None) if request is not None else None,
        strict=True,
    )


async def record_best_effort(
    db, *, actor_user_id: uuid.UUID | None, action: str, target_type: str, outcome: str,
    target_id: str | None = None, tenant_id: uuid.UUID | None = None,
    detail: dict[str, Any] | None = None, request: Request | None = None,
) -> None:
    """Denied and failed attempts: their own transaction, and they never fail the response."""
    try:
        async with db.session() as session:
            await record_platform_event(
                session, actor_user_id=actor_user_id, action=action, target_type=target_type,
                target_id=target_id, tenant_id=tenant_id, outcome=outcome, detail=detail, request=request,
            )
    except Exception as exc:
        log.warning("platform.audit.best_effort_failed", action=action, error_type=type(exc).__name__)
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_audit_writer.py -q`
Expected: all pass. If the mirror insert fails because `audit_log.user_id` must
belong to the same tenant, stop. Report it to the user as a design conflict
with spec §7.1, and do not work around it.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="backend/app/services/admin/__init__.py backend/app/services/admin/audit.py backend/tests/test_platform_audit_writer.py"
git add -- $P
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): fail-closed platform audit mirrored to the tenant log" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.13: Platform authorization

**Files:**
- Create: `backend/app/core/platform_authz.py`
- Test: `backend/tests/test_platform_authz.py`

**Interfaces:**
- Consumes:
  - `sanket_platform_principal` (Task 1.4);
  - `record_best_effort` and `PlatformActor` (Task 1.12);
  - `request.state.auth_second_factor` (Task 1.11);
  - `Settings.platform_mfa_required` (Task 1.1).
- Produces, in `app.core.platform_authz`:
  - `PERMISSIONS: dict[str, frozenset[str]]`;
  - `PlatformAccessError(detail: str, code: str)`, an `HTTPException` with
    status 403;
  - `PlatformPrincipal`, a frozen dataclass with `user_id`, `tenant_id`,
    `email`, `full_name`, `role`, `mfa_required`, `mfa_satisfied`,
    `.permissions -> list[str]`, `.can(p) -> bool` and
    `.actor -> PlatformActor`;
  - `async require_platform_admin(request) -> PlatformPrincipal`;
  - `CurrentPrincipal = Annotated[PlatformPrincipal, Depends(require_platform_admin)]`;
  - `require_permission(permission) -> dependency returning PlatformPrincipal`.

- [ ] **Step 1: Write the failing test**

```python
"""Every admin request resolves a platform principal in the database (spec §4.5, §4.6)."""

from __future__ import annotations

import uuid
from typing import Annotated

import pytest
import pytest_asyncio
from fastapi import APIRouter, Depends
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from app.core.platform_authz import (
    PERMISSIONS,
    PlatformPrincipal,
    require_permission,
    require_platform_admin,
)
from tests.platform_fixtures import customer_headers, make_operator, operator_headers, operator_tenant  # noqa: F401

PROBE = "/api/v1/admin/_probe"


@pytest_asyncio.fixture
async def probe_client(setup_schema, monkeypatch):
    """The real app plus probe routes that need specific permissions."""
    from app.config import get_settings
    from app.main import create_app

    monkeypatch.setenv("PUBLIC_SIGNUP_ENABLED", "true")
    get_settings.cache_clear()
    app = create_app()
    router = APIRouter(prefix="/api/v1/admin/_probe", dependencies=[Depends(require_platform_admin)])

    @router.get("/read")
    async def read(p: Annotated[PlatformPrincipal, Depends(require_permission("platform:read"))]):
        return {"role": p.role}

    @router.post("/write")
    async def write(p: Annotated[PlatformPrincipal, Depends(require_permission("tenants:write"))]):
        return {"role": p.role}

    @router.post("/archive")
    async def archive(p: Annotated[PlatformPrincipal, Depends(require_permission("tenants:archive"))]):
        return {"role": p.role}

    app.include_router(router)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        async with app.router.lifespan_context(app):
            yield ac
    get_settings.cache_clear()


def test_permission_matrix_matches_the_spec():
    assert PERMISSIONS == {
        "platform:read": frozenset({"support", "admin", "super_admin"}),
        "support:open": frozenset({"support", "admin", "super_admin"}),
        "tenants:write": frozenset({"admin", "super_admin"}),
        "users:write": frozenset({"admin", "super_admin"}),
        "billing:write": frozenset({"admin", "super_admin"}),
        "data:write": frozenset({"admin", "super_admin"}),
        "jobs:write": frozenset({"admin", "super_admin"}),
        "tenants:archive": frozenset({"super_admin"}),
        "billing:contract": frozenset({"super_admin"}),
    }


def test_principals_cannot_be_constructed_outside_the_dependency():
    with pytest.raises(TypeError):
        PlatformPrincipal(user_id=uuid.uuid4(), tenant_id=uuid.uuid4(), email="x", full_name="x",
                          role="super_admin", mfa_required=False, mfa_satisfied=True)


def test_unknown_permissions_are_a_programming_error():
    with pytest.raises(ValueError):
        require_permission("tenants:delete")


@pytest.mark.parametrize(("role", "write", "archive"), [
    ("support", 403, 403), ("admin", 200, 403), ("super_admin", 200, 200)])
async def test_roles_follow_the_matrix(probe_client, operator_headers, role, write, archive):
    _, headers = await operator_headers(role)
    assert (await probe_client.get(f"{PROBE}/read", headers=headers)).status_code == 200
    denied = await probe_client.post(f"{PROBE}/write", headers=headers)
    assert denied.status_code == write
    if write == 403:
        assert denied.json() == {"detail": "Your platform role does not allow this", "code": "permission_denied"}
    assert (await probe_client.post(f"{PROBE}/archive", headers=headers)).status_code == archive


@pytest.mark.parametrize("variant", ["no_role", "inactive_role"])
async def test_operator_without_an_active_role_gets_not_found(probe_client, operator_headers, variant):
    _, headers = await operator_headers(None if variant == "no_role" else "admin", active=variant != "inactive_role")
    response = await probe_client.get(f"{PROBE}/read", headers=headers)
    assert response.status_code == 404
    assert response.json() == {"detail": "Not Found"}


async def test_customer_owner_gets_not_found_and_leaves_a_denied_event(probe_client, customer_headers, db_session):
    _, user_id, headers = await customer_headers("owner")
    response = await probe_client.get(f"{PROBE}/read", headers=headers)
    assert response.status_code == 404
    assert response.json() == {"detail": "Not Found"}
    denied = await db_session.scalar(text(
        "SELECT count(*) FROM platform_audit_events WHERE actor_user_id = :u AND outcome = 'denied'"), {"u": user_id})
    assert denied == 1


async def test_mfa_blocks_everything_but_me_until_a_second_factor(probe_client, operator_headers, monkeypatch):
    from app.config import get_settings
    from app.core.firebase_auth import get_verifier
    from app.middleware import tenant_context

    _, headers = await operator_headers("admin")
    monkeypatch.setenv("PLATFORM_ADMIN_REQUIRE_MFA", "true")
    get_settings.cache_clear()
    blocked = await probe_client.get(f"{PROBE}/read", headers=headers)
    assert blocked.status_code == 403
    assert blocked.json() == {"detail": "Multi-factor authentication is required", "code": "mfa_required"}

    real = get_verifier()

    class WithSecondFactor:
        def verify(self, token):
            identity = real.verify(token)
            identity["second_factor"] = "totp"
            return identity

    monkeypatch.setattr(tenant_context, "get_verifier", lambda: WithSecondFactor())
    assert (await probe_client.get(f"{PROBE}/read", headers=headers)).status_code == 200
    monkeypatch.delenv("PLATFORM_ADMIN_REQUIRE_MFA")
    get_settings.cache_clear()
```

This module also needs the `PlatformAccessError` handler, which Task 1.15
registers in `create_app`. Until then, add it to the test app only: put
`app.add_exception_handler(PlatformAccessError, ...)` in `probe_client`, with
the same body Task 1.15 gives. Task 1.15 removes that line again.

- [ ] **Step 2: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_authz.py -q`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.core.platform_authz'`.

- [ ] **Step 3: Implement**

`backend/app/core/platform_authz.py`:

```python
"""Platform operator authorization for every /api/v1/admin route (spec §4.5, §4.6).

One router-level dependency resolves the caller in the database on every
request. Customers of any role, and operators without an active role, get the
same 404 as an unknown route, so the console is never advertised.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from typing import Annotated, Final

from fastapi import Depends, HTTPException, Request
from sqlalchemy import text

from app.config import get_settings
from app.services.admin import audit as platform_audit
from app.services.admin.audit import PlatformActor

PERMISSIONS: Final[dict[str, frozenset[str]]] = {
    "platform:read": frozenset({"support", "admin", "super_admin"}),
    "support:open": frozenset({"support", "admin", "super_admin"}),
    "tenants:write": frozenset({"admin", "super_admin"}),
    "users:write": frozenset({"admin", "super_admin"}),
    "billing:write": frozenset({"admin", "super_admin"}),
    "data:write": frozenset({"admin", "super_admin"}),
    "jobs:write": frozenset({"admin", "super_admin"}),
    "tenants:archive": frozenset({"super_admin"}),
    "billing:contract": frozenset({"super_admin"}),
}
_ISSUED: Final = object()
_PRINCIPAL = text("SELECT * FROM public.sanket_platform_principal(:user_id, :tenant_id)")


class PlatformAccessError(HTTPException):
    """A 403 with a machine-readable code, rendered as {"detail", "code"}."""

    def __init__(self, detail: str, code: str) -> None:
        super().__init__(status_code=403, detail=detail)
        self.code = code


@dataclass(frozen=True)
class PlatformPrincipal:
    user_id: uuid.UUID
    tenant_id: uuid.UUID
    email: str
    full_name: str
    role: str
    mfa_required: bool
    mfa_satisfied: bool
    issued_by: object = field(default=None, repr=False, compare=False)

    def __post_init__(self) -> None:
        if self.issued_by is not _ISSUED:
            raise TypeError("PlatformPrincipal is issued only by require_platform_admin")

    @property
    def permissions(self) -> list[str]:
        return sorted(name for name, roles in PERMISSIONS.items() if self.role in roles)

    def can(self, permission: str) -> bool:
        return self.role in PERMISSIONS[permission]

    @property
    def actor(self) -> PlatformActor:
        return PlatformActor(self.user_id, self.email, self.role)


async def require_platform_admin(request: Request) -> PlatformPrincipal:
    cached = getattr(request.state, "platform_principal", None)
    if isinstance(cached, PlatformPrincipal):
        return cached
    user_id = getattr(request.state, "user_id", None)
    tenant_id = getattr(request.state, "tenant_id", None)
    if user_id is None or tenant_id is None:
        raise HTTPException(status_code=401, detail="Authentication required")
    db = request.app.state.db
    async with db.session() as session:
        row = (await session.execute(_PRINCIPAL, {"user_id": user_id, "tenant_id": tenant_id})).mappings().first()
    if row is None:
        await platform_audit.record_best_effort(
            db, actor_user_id=user_id, action="platform.access.denied", target_type="console",
            target_id=request.url.path, outcome="denied",
            detail={"reason": "not_platform_admin", "method": request.method}, request=request,
        )
        raise HTTPException(status_code=404, detail="Not Found")
    mfa_required = get_settings().platform_mfa_required
    principal = PlatformPrincipal(
        user_id=row["user_id"], tenant_id=row["tenant_id"], email=row["email"], full_name=row["full_name"],
        role=row["platform_role"], mfa_required=mfa_required,
        mfa_satisfied=(not mfa_required) or bool(getattr(request.state, "auth_second_factor", None)),
        issued_by=_ISSUED,
    )
    request.state.platform_principal = principal
    if principal.mfa_required and not principal.mfa_satisfied and not request.url.path.endswith("/admin/me"):
        raise PlatformAccessError("Multi-factor authentication is required", "mfa_required")
    return principal


CurrentPrincipal = Annotated[PlatformPrincipal, Depends(require_platform_admin)]


def require_permission(permission: str):
    if permission not in PERMISSIONS:
        raise ValueError(f"Unknown platform permission: {permission}")

    async def _check(request: Request, principal: CurrentPrincipal) -> PlatformPrincipal:
        if not principal.can(permission):
            await platform_audit.record_best_effort(
                request.app.state.db, actor_user_id=principal.user_id, action="platform.access.denied",
                target_type="permission", target_id=permission, outcome="denied",
                detail={"path": request.url.path, "method": request.method}, request=request,
            )
            raise PlatformAccessError("Your platform role does not allow this", "permission_denied")
        return principal

    return _check
```

In the test's `probe_client`, add after `app = create_app()`:

```python
    from fastapi.responses import JSONResponse
    from app.core.platform_authz import PlatformAccessError

    async def _access_error(request, exc):
        return JSONResponse(status_code=403, content={"detail": exc.detail, "code": exc.code})

    app.add_exception_handler(PlatformAccessError, _access_error)
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_authz.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="backend/app/core/platform_authz.py backend/tests/test_platform_authz.py"
git add -- $P
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): database-checked platform principal with MFA and permissions" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.14: The cross-tenant read wrapper

**Files:**
- Create: `backend/app/services/admin/platform_read.py`
- Test: `backend/tests/test_platform_read_wrapper.py`

**Interfaces:**
- Consumes:
  - `Database.platform_engine` (Task 1.7);
  - `app.state.platform_read_problems` (Task 1.10);
  - `PlatformPrincipal` (Task 1.13).
- Produces, in `app.services.admin.platform_read`:
  - `FUNCTIONS: dict[str, ReadFunction]`, keyed by `tenants`, `tenant_stats`,
    `subscriptions`, `users`, `integrations`, `search`, `customer_actions`,
    `audit_events`, `jobs`, `models`, `usage`, `module_usage` and
    `api_metrics`;
  - `PlatformResult(rows: list[dict], observed_at: datetime)`;
  - `PlatformReadUnavailable(reason)`, an `HTTPException` with status 503;
  - `async call(request, principal, name, **params) -> PlatformResult`;
  - `async execute_read_only(engine, sql, params) -> list[dict]`;
  - `clear_cache()`.

- [ ] **Step 1: Write the failing test**

```python
"""Only platform_read touches the platform engine, read-only, with a verified principal (spec §5.4)."""

from __future__ import annotations

import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import text

from app.core import platform_authz
from app.services.admin import platform_read
from tests.platform_fixtures import operator_tenant, platform_db  # noqa: F401


def _principal() -> platform_authz.PlatformPrincipal:
    return platform_authz.PlatformPrincipal(
        user_id=uuid.uuid4(), tenant_id=uuid.uuid4(), email="ops@sanket.test", full_name="Ops",
        role="support", mfa_required=False, mfa_satisfied=True, issued_by=platform_authz._ISSUED)


def _request(db, problems):
    return SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db=db, platform_read_problems=problems)))


async def test_a_principal_is_required(platform_db):
    with pytest.raises(TypeError):
        await platform_read.call(_request(platform_db, []), object(), "tenants")


async def test_parameters_must_match_the_function(platform_db):
    with pytest.raises(TypeError):
        await platform_read.call(_request(platform_db, []), _principal(), "search")


async def test_unavailable_when_startup_found_problems(platform_db):
    with pytest.raises(platform_read.PlatformReadUnavailable) as raised:
        await platform_read.call(_request(platform_db, ["PLATFORM_DATABASE_URL is not configured"]), _principal(), "tenants")
    assert raised.value.status_code == 503
    assert raised.value.reason == "PLATFORM_DATABASE_URL is not configured"


async def test_reads_run_in_a_read_only_transaction(platform_db):
    rows = await platform_read.execute_read_only(
        platform_db.platform_engine, "SELECT current_setting('transaction_read_only') AS ro", {})
    assert rows == [{"ro": "on"}]


async def test_call_returns_rows_and_observation_time(platform_db, make_tenant):
    platform_read.clear_cache()
    tenant_id = await make_tenant()
    result = await platform_read.call(_request(platform_db, []), _principal(), "tenants")
    assert any(row["tenant_id"] == tenant_id for row in result.rows)
    assert result.observed_at.tzinfo is not None


def test_no_other_module_touches_the_platform_engine_or_issues_principals():
    app_dir = Path(__file__).resolve().parents[1] / "app"
    engine_users, issuers = set(), set()
    for path in app_dir.rglob("*.py"):
        source = path.read_text(encoding="utf-8")
        relative = path.relative_to(app_dir).as_posix()
        if "platform_engine" in source:
            engine_users.add(relative)
        if "_ISSUED" in source:
            issuers.add(relative)
    assert engine_users == {"core/database.py", "services/admin/platform_read.py"}
    assert issuers == {"core/platform_authz.py"}
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_read_wrapper.py -q`
Expected: FAIL with `ImportError: cannot import name 'platform_read'`.

- [ ] **Step 3: Implement**

`backend/app/services/admin/platform_read.py`:

```python
"""The only gateway to the cross-tenant platform read role (spec §5.4).

Every call needs a PlatformPrincipal, runs one reviewed sanket_platform_*
function in a READ ONLY transaction, and returns when it was observed.
Results are cached per process for 60 seconds.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Final

from fastapi import HTTPException
from sqlalchemy import text

from app.core.platform_authz import PlatformPrincipal

CACHE_TTL_S: Final = 60.0
_CACHE_MAX: Final = 256


@dataclass(frozen=True)
class ReadFunction:
    sql: str
    params: tuple[str, ...]


FUNCTIONS: Final[dict[str, ReadFunction]] = {
    "tenants": ReadFunction("SELECT * FROM public.sanket_platform_tenants()", ()),
    "tenant_stats": ReadFunction("SELECT * FROM public.sanket_platform_tenant_stats()", ()),
    "subscriptions": ReadFunction("SELECT * FROM public.sanket_platform_subscriptions()", ()),
    "users": ReadFunction(
        "SELECT * FROM public.sanket_platform_users(:query, :tenant, :role, :active, :limit, :offset)",
        ("query", "tenant", "role", "active", "limit", "offset")),
    "integrations": ReadFunction("SELECT * FROM public.sanket_platform_integrations()", ()),
    "search": ReadFunction("SELECT * FROM public.sanket_platform_search(:query)", ("query",)),
    "customer_actions": ReadFunction("SELECT * FROM public.sanket_platform_customer_actions(:limit)", ("limit",)),
    "audit_events": ReadFunction(
        "SELECT * FROM public.sanket_platform_audit_events(:actor, :action, :tenant, :outcome, "
        ":from_at, :to_at, :limit, :offset)",
        ("actor", "action", "tenant", "outcome", "from_at", "to_at", "limit", "offset")),
    "jobs": ReadFunction("SELECT * FROM public.sanket_platform_jobs(:since, :limit)", ("since", "limit")),
    "models": ReadFunction("SELECT * FROM public.sanket_platform_models()", ()),
    "usage": ReadFunction("SELECT * FROM public.sanket_platform_usage()", ()),
    "module_usage": ReadFunction("SELECT * FROM public.sanket_platform_module_usage(:days)", ("days",)),
    "api_metrics": ReadFunction(
        "SELECT * FROM public.sanket_platform_api_metrics(:from_at, :to_at)", ("from_at", "to_at")),
}


class PlatformReadUnavailable(HTTPException):
    """503: cross-customer views are off until a safe read role is configured."""

    def __init__(self, reason: str) -> None:
        super().__init__(
            status_code=503,
            detail="Cross-customer views need PLATFORM_DATABASE_URL with a safe read-only role",
        )
        self.reason = reason


@dataclass(frozen=True)
class PlatformResult:
    rows: list[dict[str, Any]]
    observed_at: datetime


_cache: dict[tuple[str, tuple[tuple[str, str], ...]], tuple[float, PlatformResult]] = {}


def clear_cache() -> None:
    _cache.clear()


async def execute_read_only(engine, sql: str, params: dict[str, Any]) -> list[dict[str, Any]]:
    async with engine.begin() as conn:
        await conn.execute(text("SET TRANSACTION READ ONLY"))
        return [dict(row) for row in (await conn.execute(text(sql), params)).mappings()]


async def call(request, principal: PlatformPrincipal, name: str, **params: Any) -> PlatformResult:
    if not isinstance(principal, PlatformPrincipal):
        raise TypeError("platform_read requires a verified PlatformPrincipal")
    function = FUNCTIONS[name]
    if set(params) != set(function.params):
        raise TypeError(f"{name} takes exactly {function.params}")
    problems = getattr(request.app.state, "platform_read_problems", None)
    if problems is None:
        problems = ["the platform read role was not checked at startup"]
    engine = request.app.state.db.platform_engine
    if problems or engine is None:
        raise PlatformReadUnavailable("; ".join(problems) or "PLATFORM_DATABASE_URL is not configured")
    key = (name, tuple(sorted((k, repr(v)) for k, v in params.items())))
    now = time.monotonic()
    hit = _cache.get(key)
    if hit is not None and now - hit[0] < CACHE_TTL_S:
        return hit[1]
    result = PlatformResult(rows=await execute_read_only(engine, function.sql, params),
                            observed_at=datetime.now(UTC))
    if len(_cache) >= _CACHE_MAX:
        _cache.clear()
    _cache[key] = (now, result)
    return result
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_read_wrapper.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="backend/app/services/admin/platform_read.py backend/tests/test_platform_read_wrapper.py"
git add -- $P
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): read-only, principal-gated cross-tenant read wrapper" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.15: Admin router with `/me` and `/session`, mounted and guarded

**Files:**
- Create: `backend/app/schemas/admin.py`
- Create: `backend/app/routers/admin/__init__.py`
- Create: `backend/app/routers/admin/session.py`
- Modify: `backend/app/main.py` (include the router; two exception handlers)
- Modify: `backend/app/middleware/rate_limit.py` (`_is_heavy(path, method)`)
- Modify: `backend/tests/test_platform_authz.py` (drop the local exception
  handler)
- Test: `backend/tests/test_admin_route_guard.py`
- Test: `backend/tests/test_admin_session.py`

**Interfaces:**
- Consumes: `require_platform_admin`, `require_permission`, `CurrentPrincipal`,
  `PlatformAccessError`, `PlatformReadUnavailable` and `record_platform_event`.
- Produces:
  - `GET /api/v1/admin/me`, returning `AdminMe`;
  - `POST /api/v1/admin/session`, returning `AdminSignInRecorded`;
  - `app.routers.admin.build_admin_router() -> APIRouter`.

- [ ] **Step 1: Write the failing tests**

`backend/tests/test_admin_route_guard.py`:

```python
"""Every /api/v1/admin route is invisible to anyone who is not a platform operator (spec §14)."""

from __future__ import annotations

import re
import uuid

import pytest
from fastapi.routing import APIRoute

from tests.platform_fixtures import customer_headers, make_operator, operator_headers, operator_tenant  # noqa: F401

ADMIN = "/api/v1/admin"
CUSTOMER_ROLES = ("owner", "admin", "analyst", "viewer", "api_service")


def admin_routes() -> list[tuple[str, str]]:
    from app.main import create_app

    routes = sorted({
        (method, route.path)
        for route in create_app().routes
        if isinstance(route, APIRoute) and route.path.startswith(ADMIN)
        for method in route.methods - {"HEAD", "OPTIONS"}
    })
    assert routes, "no /api/v1/admin routes are mounted"
    return routes


def concrete(path: str) -> str:
    return re.sub(r"\{[^}]+\}", str(uuid.uuid4()), path)


async def test_admin_routes_require_a_token(client):
    for method, path in admin_routes():
        response = await client.request(method, concrete(path), json={})
        assert response.status_code == 401, (method, path, response.status_code)


@pytest.mark.parametrize("role", CUSTOMER_ROLES)
async def test_admin_routes_are_not_found_for_every_customer_role(client, customer_headers, role):
    _, _, headers = await customer_headers(role)
    for method, path in admin_routes():
        response = await client.request(method, concrete(path), headers=headers, json={})
        if role == "viewer" and method != "GET":
            # The tenant middleware refuses viewer writes before any router runs.
            assert response.status_code == 403, (method, path, response.status_code)
            assert "platform" not in response.text.lower()
        else:
            assert response.status_code == 404, (method, path, response.status_code, response.text)
            assert response.json() == {"detail": "Not Found"}
```

`backend/tests/test_admin_session.py`:

```python
"""GET /admin/me and POST /admin/session (spec §9)."""

from sqlalchemy import text

from tests.platform_fixtures import make_operator, operator_headers, operator_tenant  # noqa: F401


async def test_me_describes_the_operator(client, operator_headers):
    user_id, headers = await operator_headers("support")
    response = await client.get("/api/v1/admin/me", headers=headers)
    assert response.status_code == 200
    body = response.json()
    assert body["user_id"] == str(user_id)
    assert body["role"] == "support"
    assert body["permissions"] == ["platform:read", "support:open"]
    assert body["mfa_required"] is False
    assert body["mfa_satisfied"] is True
    assert body["environment"] == "development"
    assert set(body) == {"user_id", "email", "full_name", "role", "permissions", "mfa_required",
                         "mfa_satisfied", "environment", "git_sha"}


async def test_session_records_a_console_sign_in(client, operator_headers, db_session):
    user_id, headers = await operator_headers("admin")
    response = await client.post("/api/v1/admin/session", headers=headers)
    assert response.status_code == 200
    count = await db_session.scalar(text(
        "SELECT count(*) FROM platform_audit_events WHERE actor_user_id = :u "
        "AND action = 'platform.console.sign_in' AND outcome = 'success'"), {"u": user_id})
    assert count == 1


def test_admin_writes_use_the_heavy_rate_limit_bucket():
    from app.middleware.rate_limit import RateLimitMiddleware

    limiter = object.__new__(RateLimitMiddleware)
    assert limiter._is_heavy("/api/v1/admin/tenants", "POST") is True
    assert limiter._is_heavy("/api/v1/admin/tenants", "GET") is False
```

If the rate-limit class has a different name, use the one
`grep -n "^class " backend/app/middleware/rate_limit.py` prints.

- [ ] **Step 2: Run them and watch them fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_admin_route_guard.py tests/test_admin_session.py -q`
Expected: FAIL. `no /api/v1/admin routes are mounted`, a 404 on `/admin/me` for
the operator, and `_is_heavy() takes 2 positional arguments`.

- [ ] **Step 3: Implement**

`backend/app/schemas/admin.py`:

```python
"""Request and response models for /api/v1/admin (spec §9)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

PlatformRoleName = Literal["support", "admin", "super_admin"]


class AdminMe(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_id: uuid.UUID
    email: str
    full_name: str
    role: PlatformRoleName
    permissions: list[str]
    mfa_required: bool
    mfa_satisfied: bool
    environment: str
    git_sha: str | None


class AdminSignInRecorded(BaseModel):
    model_config = ConfigDict(extra="forbid")

    recorded_at: datetime
```

`backend/app/routers/admin/session.py`:

```python
"""Who is signed in to the console, and the audited console sign-in."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from sqlalchemy import text

from app.config import get_settings
from app.core.platform_authz import CurrentPrincipal, PlatformPrincipal, require_permission
from app.schemas.admin import AdminMe, AdminSignInRecorded
from app.services.admin import audit as platform_audit

router = APIRouter(tags=["platform-admin"])


@router.get("/me", response_model=AdminMe)
async def me(principal: CurrentPrincipal) -> AdminMe:
    settings = get_settings()
    return AdminMe(
        user_id=principal.user_id, email=principal.email, full_name=principal.full_name,
        role=principal.role, permissions=principal.permissions, mfa_required=principal.mfa_required,
        mfa_satisfied=principal.mfa_satisfied, environment=settings.app_env,
        git_sha=None if settings.git_sha in ("", "unknown") else settings.git_sha,
    )


@router.post("/session", response_model=AdminSignInRecorded)
async def record_sign_in(
    request: Request,
    principal: Annotated[PlatformPrincipal, Depends(require_permission("platform:read"))],
) -> AdminSignInRecorded:
    async with request.app.state.db.session() as session:
        await platform_audit.record_platform_event(
            session, actor_user_id=principal.user_id, action="platform.console.sign_in",
            target_type="console", request=request,
        )
        recorded_at = await session.scalar(text("SELECT now()"))
    return AdminSignInRecorded(recorded_at=recorded_at)
```

`backend/app/routers/admin/__init__.py`:

```python
"""The /api/v1/admin router. Every route inherits require_platform_admin by construction."""

from fastapi import APIRouter, Depends

from app.core.platform_authz import require_platform_admin
from app.routers.admin import session as session_routes


def build_admin_router() -> APIRouter:
    router = APIRouter(prefix="/admin", dependencies=[Depends(require_platform_admin)])
    router.include_router(session_routes.router)
    return router
```

In `app/main.py` `create_app`, after
`app.include_router(release_admin_router, ...)`:

```python
    # Platform console. Deliberately NOT gated by the paywall: operators have no
    # subscription. require_platform_admin, attached inside, is the gate.
    from app.routers.admin import build_admin_router

    app.include_router(build_admin_router(), prefix=api_prefix)
```

Register the two handlers in `create_app` next to the existing exception
handlers. `from fastapi.responses import JSONResponse` is already imported in
`main.py`; add it if it is not.

```python
    from app.core.platform_authz import PlatformAccessError
    from app.services.admin.platform_read import PlatformReadUnavailable

    async def _platform_access_error(request, exc: PlatformAccessError):
        return JSONResponse(status_code=403, content={"detail": exc.detail, "code": exc.code})

    async def _platform_read_unavailable(request, exc: PlatformReadUnavailable):
        return JSONResponse(status_code=503, content={"detail": exc.detail, "reason": exc.reason})

    app.add_exception_handler(PlatformAccessError, _platform_access_error)
    app.add_exception_handler(PlatformReadUnavailable, _platform_read_unavailable)
```

Delete the local `add_exception_handler` lines from `probe_client` in
`tests/test_platform_authz.py`.

In `app/middleware/rate_limit.py`:

```python
    def _is_heavy(self, path: str, method: str = "GET") -> bool:
        if path.startswith("/api/v1/admin/") and method in ("POST", "PUT", "PATCH", "DELETE"):
            return True
        return any(path.startswith(prefix) for prefix in _HEAVY_PREFIXES)
```

Change the caller from `self._is_heavy(path)` to
`self._is_heavy(path, request.method)`.

- [ ] **Step 4: Run them and watch them pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_admin_route_guard.py tests/test_admin_session.py tests/test_platform_authz.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
NEW="backend/app/schemas/admin.py backend/app/routers/admin/__init__.py backend/app/routers/admin/session.py backend/tests/test_admin_route_guard.py backend/tests/test_admin_session.py"
git add -- $NEW
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): mount /api/v1/admin with /me and audited sign-in" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $NEW backend/app/main.py backend/app/middleware/rate_limit.py backend/tests/test_platform_authz.py
```

### Task 1.16: Platform admin CLI

**Files:**
- Create: `backend/app/scripts/platform_admin.py`
- Test: `backend/tests/test_platform_admin_cli.py`

**Interfaces:**
- Produces, in `app.scripts.platform_admin`:
  - `async create_operator_workspace(conn, *, slug) -> uuid.UUID`;
  - `async grant(conn, *, slug, email, role, full_name, password_hash=None) -> uuid.UUID`;
  - `async deactivate(conn, *, slug, email) -> uuid.UUID`;
  - `async set_kind(conn, *, slug, kind) -> uuid.UUID`;
  - `async list_admins(conn) -> list[dict]`;
  - `CliError`;
  - `main(argv) -> int`.

- [ ] **Step 1: Write the failing test**

```python
"""The CLI is the only way to grant platform roles; every change is audited (spec §4.3)."""

from __future__ import annotations

import os
import uuid

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.scripts import platform_admin as cli
from tests.platform_fixtures import operator_tenant  # noqa: F401

SLUG = "sanket-platform"


@pytest_asyncio.fixture
async def conn(setup_schema, operator_tenant):
    engine = create_async_engine(os.environ["DATABASE_URL"])
    async with engine.connect() as connection:
        transaction = await connection.begin()
        yield connection
        await transaction.rollback()
    await engine.dispose()


async def test_create_operator_workspace_is_idempotent(conn, operator_tenant):
    assert await cli.create_operator_workspace(conn, slug=SLUG) == operator_tenant
    assert await cli.create_operator_workspace(conn, slug=SLUG) == operator_tenant


async def test_a_second_operator_slug_is_refused(conn):
    with pytest.raises(cli.CliError, match="already exists"):
        await cli.create_operator_workspace(conn, slug="another-operator")


async def test_grant_creates_the_operator_and_audits(conn):
    email = f"ops-{uuid.uuid4().hex[:8]}@sanket.test"
    user_id = await cli.grant(conn, slug=SLUG, email=email, role="support", full_name="Ops Person")
    role = await conn.scalar(text("SELECT role::text FROM platform_admins WHERE user_id = :u"), {"u": user_id})
    events = (await conn.execute(text(
        "SELECT action, detail->>'cli_actor' FROM platform_audit_events WHERE target_id = :u"), {"u": str(user_id)})).all()
    assert role == "support"
    assert events[0][0] == "platform.admin.grant"
    assert events[0][1].startswith("cli:")
    await cli.grant(conn, slug=SLUG, email=email, role="admin", full_name="Ops Person")
    assert await conn.scalar(text("SELECT role::text FROM platform_admins WHERE user_id = :u"), {"u": user_id}) == "admin"


async def test_grant_refuses_an_email_used_by_a_customer(conn, make_tenant):
    tenant_id = await make_tenant()
    email = f"shared-{uuid.uuid4().hex[:8]}@example.com"
    await conn.execute(text(
        "INSERT INTO users (id, tenant_id, email, full_name, role, active_industry, is_active) "
        "VALUES (:id, :t, :e, 'Customer', 'owner', 'fashion', TRUE)"), {"id": uuid.uuid4(), "t": tenant_id, "e": email})
    with pytest.raises(cli.CliError, match="customer workspace"):
        await cli.grant(conn, slug=SLUG, email=email, role="admin", full_name="Ops")


async def test_grant_refuses_an_unknown_role(conn):
    with pytest.raises(cli.CliError, match="role"):
        await cli.grant(conn, slug=SLUG, email="x@sanket.test", role="owner", full_name="X")


async def test_deactivate(conn):
    email = f"ops-{uuid.uuid4().hex[:8]}@sanket.test"
    user_id = await cli.grant(conn, slug=SLUG, email=email, role="admin", full_name="Ops")
    assert await cli.deactivate(conn, slug=SLUG, email=email) == user_id
    assert await conn.scalar(text("SELECT is_active FROM platform_admins WHERE user_id = :u"), {"u": user_id}) is False


async def test_set_kind_marks_internal_and_refuses_sandbox_and_operator(conn, make_tenant):
    tenant_id = await make_tenant()
    slug = await conn.scalar(text("SELECT slug FROM tenants WHERE id = :t"), {"t": tenant_id})
    assert await cli.set_kind(conn, slug=slug, kind="internal") == tenant_id
    assert await conn.scalar(text("SELECT account_kind::text FROM tenants WHERE id = :t"), {"t": tenant_id}) == "internal"
    for protected in ("sandbox", SLUG):
        with pytest.raises(cli.CliError):
            await cli.set_kind(conn, slug=protected, kind="customer")


def test_main_requires_the_migration_credential(monkeypatch, capsys):
    monkeypatch.delenv("MIGRATION_DATABASE_URL", raising=False)
    assert cli.main(["list"]) == 2
    assert "MIGRATION_DATABASE_URL" in capsys.readouterr().err
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_admin_cli.py -q`
Expected: FAIL with `ImportError: cannot import name 'platform_admin'`.

- [ ] **Step 3: Implement**

`backend/app/scripts/platform_admin.py`:

```python
"""Manage SANKET platform operators and workspace kinds (spec §4.3).

The only way to grant or remove a platform role. It connects with
MIGRATION_DATABASE_URL, the operator-held credential that already runs
migrations; no runtime role can write platform_admins.

Usage:
    python -m app.scripts.platform_admin create-operator-workspace
    python -m app.scripts.platform_admin grant --email ops@sanket.app --role admin --name "Ops Person" [--dev-password]
    python -m app.scripts.platform_admin deactivate --email ops@sanket.app
    python -m app.scripts.platform_admin mark-internal --slug swecha-demo
    python -m app.scripts.platform_admin mark-customer --slug swecha-demo
    python -m app.scripts.platform_admin list

Operator emails must not be used by any customer workspace: one Firebase
identity maps to one SANKET user.
"""

from __future__ import annotations

import argparse
import asyncio
import getpass
import json
import os
import socket
import sys
import uuid

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine

from app.config import get_settings
from app.core.security import hash_password

ROLES = ("support", "admin", "super_admin")


class CliError(RuntimeError):
    """A refusal the operator can act on."""


def _cli_actor() -> str:
    return f"cli:{getpass.getuser()}@{socket.gethostname()}"


async def _audit(conn: AsyncConnection, action: str, target_type: str, target_id: str,
                 tenant_id: uuid.UUID | None, detail: dict) -> None:
    await conn.execute(text(
        "INSERT INTO platform_audit_events (actor_role, action, target_type, target_id, tenant_id, outcome, detail) "
        "VALUES ('cli', :action, :target_type, :target_id, :tenant, 'success', CAST(:detail AS jsonb))"),
        {"action": action, "target_type": target_type, "target_id": target_id, "tenant": tenant_id,
         "detail": json.dumps({"cli_actor": _cli_actor(), **detail})})


async def _operator(conn: AsyncConnection, slug: str) -> uuid.UUID:
    tenant_id = await conn.scalar(text(
        "SELECT id FROM tenants WHERE account_kind = 'operator' AND slug = :slug"), {"slug": slug})
    if tenant_id is None:
        raise CliError("No operator workspace with that slug. Run create-operator-workspace first.")
    return tenant_id


async def create_operator_workspace(conn: AsyncConnection, *, slug: str) -> uuid.UUID:
    existing = (await conn.execute(text(
        "SELECT id, slug FROM tenants WHERE account_kind = 'operator'"))).first()
    if existing is not None:
        if existing.slug != slug:
            raise CliError(f"An operator workspace already exists with slug {existing.slug!r}")
        return existing.id
    if await conn.scalar(text("SELECT 1 FROM tenants WHERE slug = :slug"), {"slug": slug}):
        raise CliError(f"Slug {slug!r} belongs to a customer workspace")
    tenant_id = uuid.uuid4()
    await conn.execute(text(
        "INSERT INTO tenants (id, slug, display_name, tier, status, industry, account_kind, settings) "
        "VALUES (:id, :slug, 'SANKET Platform', 'enterprise', 'active', 'fashion', 'operator', '{}'::jsonb)"),
        {"id": tenant_id, "slug": slug})
    await _audit(conn, "platform.tenant.create", "tenant", str(tenant_id), tenant_id, {"kind": "operator", "slug": slug})
    return tenant_id


async def grant(conn: AsyncConnection, *, slug: str, email: str, role: str, full_name: str,
                password_hash: str | None = None) -> uuid.UUID:
    if role not in ROLES:
        raise CliError(f"Unknown platform role {role!r}; choose one of {', '.join(ROLES)}")
    tenant_id = await _operator(conn, slug)
    if await conn.scalar(text("SELECT 1 FROM users WHERE email = :e AND tenant_id <> :t"),
                         {"e": email, "t": tenant_id}):
        raise CliError("That email already belongs to a customer workspace. Use a separate staff email.")
    user_id = await conn.scalar(text("SELECT id FROM users WHERE tenant_id = :t AND email = :e"),
                                {"t": tenant_id, "e": email})
    if user_id is None:
        user_id = uuid.uuid4()
        await conn.execute(text(
            "INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, active_industry, is_active) "
            "VALUES (:id, :t, :e, :h, :n, 'owner', 'fashion', TRUE)"),
            {"id": user_id, "t": tenant_id, "e": email, "h": password_hash, "n": full_name})
    elif password_hash is not None:
        await conn.execute(text("UPDATE users SET password_hash = :h, is_active = TRUE WHERE id = :id"),
                           {"h": password_hash, "id": user_id})
    await conn.execute(text(
        "INSERT INTO platform_admins (user_id, role, is_active) VALUES (:u, CAST(:r AS platform_role), TRUE) "
        "ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role, is_active = TRUE"),
        {"u": user_id, "r": role})
    await _audit(conn, "platform.admin.grant", "user", str(user_id), tenant_id, {"email": email, "role": role})
    return user_id


async def deactivate(conn: AsyncConnection, *, slug: str, email: str) -> uuid.UUID:
    tenant_id = await _operator(conn, slug)
    user_id = await conn.scalar(text(
        "UPDATE platform_admins SET is_active = FALSE WHERE user_id = "
        "(SELECT id FROM users WHERE tenant_id = :t AND email = :e) RETURNING user_id"),
        {"t": tenant_id, "e": email})
    if user_id is None:
        raise CliError("No platform admin with that email")
    await _audit(conn, "platform.admin.deactivate", "user", str(user_id), tenant_id, {"email": email})
    return user_id


async def set_kind(conn: AsyncConnection, *, slug: str, kind: str) -> uuid.UUID:
    if kind not in ("customer", "internal"):
        raise CliError("Only customer and internal can be set")
    tenant_id = await conn.scalar(text(
        "UPDATE tenants SET account_kind = CAST(:kind AS tenant_account_kind) "
        "WHERE slug = :slug AND account_kind IN ('customer', 'internal') RETURNING id"),
        {"kind": kind, "slug": slug})
    if tenant_id is None:
        raise CliError("No customer or internal workspace with that slug (the operator and sandbox cannot change)")
    await _audit(conn, "platform.tenant.kind_change", "tenant", str(tenant_id), tenant_id, {"kind": kind})
    return tenant_id


async def list_admins(conn: AsyncConnection) -> list[dict]:
    rows = await conn.execute(text(
        "SELECT u.email::text AS email, pa.role::text AS role, pa.is_active, pa.created_at "
        "FROM platform_admins pa JOIN users u ON u.id = pa.user_id ORDER BY u.email"))
    return [dict(row) for row in rows.mappings()]


def _link_firebase(user_id: uuid.UUID, tenant_id: uuid.UUID, email: str, full_name: str) -> str | None:
    settings = get_settings()
    if not settings.firebase_enabled:
        return None
    from app.core.firebase_auth import get_verifier

    verifier = get_verifier()
    uid = verifier.create_or_get_user(email=email, password=None, display_name=full_name)
    verifier.set_user_claims(uid, puid=str(user_id), tid=str(tenant_id), role="owner", ind="fashion")
    return uid


async def _run(args: argparse.Namespace, url: str) -> None:
    slug = get_settings().platform_operator_tenant_slug
    engine = create_async_engine(url)
    try:
        async with engine.begin() as conn:
            if args.command == "create-operator-workspace":
                print(await create_operator_workspace(conn, slug=slug))
            elif args.command == "grant":
                password_hash = None
                if args.dev_password:
                    password_hash = hash_password(getpass.getpass("Dev-login password: "), get_settings())
                user_id = await grant(conn, slug=slug, email=args.email, role=args.role,
                                      full_name=args.name, password_hash=password_hash)
                uid = _link_firebase(user_id, await _operator(conn, slug), args.email, args.name)
                if uid:
                    await conn.execute(text("UPDATE users SET firebase_uid = :uid WHERE id = :id"),
                                       {"uid": uid, "id": user_id})
                print(user_id)
            elif args.command == "deactivate":
                print(await deactivate(conn, slug=slug, email=args.email))
            elif args.command in ("mark-internal", "mark-customer"):
                kind = "internal" if args.command == "mark-internal" else "customer"
                print(await set_kind(conn, slug=args.slug, kind=kind))
            else:
                for row in await list_admins(conn):
                    print(f"{row['email']}\t{row['role']}\t{'active' if row['is_active'] else 'inactive'}")
    finally:
        await engine.dispose()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.scripts.platform_admin")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("create-operator-workspace")
    g = sub.add_parser("grant")
    g.add_argument("--email", required=True)
    g.add_argument("--role", required=True, choices=ROLES)
    g.add_argument("--name", required=True)
    g.add_argument("--dev-password", action="store_true", help="prompt for a dev-login password (development only)")
    d = sub.add_parser("deactivate")
    d.add_argument("--email", required=True)
    for name in ("mark-internal", "mark-customer"):
        sub.add_parser(name).add_argument("--slug", required=True)
    sub.add_parser("list")
    args = parser.parse_args(argv)
    url = os.environ.get("MIGRATION_DATABASE_URL")
    if not url:
        print("MIGRATION_DATABASE_URL is required (the postgres superuser that runs migrations).", file=sys.stderr)
        return 2
    try:
        asyncio.run(_run(args, url))
    except CliError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_platform_admin_cli.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="backend/app/scripts/platform_admin.py backend/tests/test_platform_admin_cli.py"
git add -- $P
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): audited CLI for platform roles and workspace kinds" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.17: Signup can never claim the operator slug

**Files:**
- Modify: `backend/app/services/workspace.py` (add `is_reserved_slug`)
- Modify: `backend/app/routers/auth.py` (both signup slug checks: near the
  `ConflictError(f"Workspace '{body.tenant_slug}' is not available")` and
  `body.workspace_slug` lines)
- Test: `backend/tests/test_reserved_operator_slug.py`

**Interfaces:**
- Produces: `app.services.workspace.is_reserved_slug(slug: str) -> bool`.

- [ ] **Step 1: Write the failing test**

```python
"""The operator workspace's slug is reserved for the CLI (spec §4.1)."""

from app.services.workspace import is_reserved_slug


def test_operator_slug_is_reserved_case_insensitively():
    assert is_reserved_slug("sanket-platform")
    assert is_reserved_slug(" Sanket-Platform ")
    assert not is_reserved_slug("sanket-platformx")


async def test_signup_refuses_the_operator_slug_like_a_taken_one(client):
    response = await client.post("/api/v1/auth/signup", json={
        "email": "someone@example.com", "password": "StrongPass123!", "name": "Someone",
        "tenant_slug": "sanket-platform", "industry": "fashion"})
    assert response.status_code == 409
    assert response.json()["detail"] == "Workspace 'sanket-platform' is not available"
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_reserved_operator_slug.py -q`
Expected: FAIL with `ImportError: cannot import name 'is_reserved_slug'`.

- [ ] **Step 3: Implement**

In `app/services/workspace.py` (add `from app.config import get_settings` if it
is not already imported):

```python
def is_reserved_slug(slug: str) -> bool:
    """Slugs signup may never claim: the operator workspace's (spec §4.1)."""
    return slug.strip().lower() == get_settings().platform_operator_tenant_slug.strip().lower()
```

In `app/routers/auth.py`, in both signup handlers, add the check immediately
before the `lookup_tenant("slug", …)` duplicate check. Use the same message, so
a reserved slug looks exactly like a taken one:

```python
        if is_reserved_slug(body.tenant_slug):
            raise ConflictError(f"Workspace '{body.tenant_slug}' is not available")
```

In the Google signup handler, use `body.workspace_slug` in both places. Import
`is_reserved_slug` from `app.services.workspace`.

- [ ] **Step 4: Run it and watch it pass**

Run: `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest tests/test_reserved_operator_slug.py tests/test_provisioning.py -q`
Expected: all pass. If `tests/test_provisioning.py` does not exist, run
`grep -l "auth/signup" tests/*.py` and include those files.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="backend/app/services/workspace.py backend/app/routers/auth.py backend/tests/test_reserved_operator_slug.py"
git add -- backend/tests/test_reserved_operator_slug.py
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin): reserve the operator workspace slug from signup" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.18: Frontend admin API client and principal context

**Files:**
- Create: `frontend/src/api/admin.ts`
- Create: `frontend/src/components/admin/principal.ts`
- Create: `frontend/src/components/admin/labels.ts`
- Test: `frontend/src/api/admin.test.ts`

**Interfaces:**
- Produces:
  - `AdminMe` and `PlatformRole` types;
  - `adminApi.me(signal?)` and `adminApi.recordSignIn()`;
  - `adminKeys.me`;
  - `AdminPrincipalContext` and `useAdminPrincipal()`;
  - `ROLE_LABEL`, `ENVIRONMENT_LABEL` and `PERMISSION_TEXT`.

- [ ] **Step 1: Write the failing test**

```ts
import { beforeEach, expect, it, vi } from "vitest";

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("./client", () => ({ apiClient: { get, post } }));

import { adminApi, adminKeys } from "./admin";
import { PERMISSION_TEXT, ROLE_LABEL } from "@/components/admin/labels";

beforeEach(() => {
  get.mockReset();
  post.mockReset();
});

it("reads the signed-in operator", async () => {
  get.mockResolvedValue({ data: { role: "support" } });
  await expect(adminApi.me()).resolves.toEqual({ role: "support" });
  expect(get).toHaveBeenCalledWith("/admin/me", { signal: undefined });
  expect(adminKeys.me).toEqual(["admin", "me"]);
});

it("records a console sign-in", async () => {
  post.mockResolvedValue({ data: { recorded_at: "2026-11-28T10:00:00Z" } });
  await expect(adminApi.recordSignIn()).resolves.toEqual({ recorded_at: "2026-11-28T10:00:00Z" });
  expect(post).toHaveBeenCalledWith("/admin/session");
});

it("describes every platform role and permission in plain words", () => {
  expect(ROLE_LABEL).toEqual({ support: "Support", admin: "Admin", super_admin: "Super admin" });
  expect(Object.keys(PERMISSION_TEXT).sort()).toEqual([
    "billing:contract", "billing:write", "data:write", "jobs:write", "platform:read",
    "support:open", "tenants:archive", "tenants:write", "users:write",
  ]);
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd frontend && npx vitest run src/api/admin.test.ts --reporter=dot`
Expected: FAIL with `Failed to resolve import "./admin"`.

- [ ] **Step 3: Implement**

`frontend/src/api/admin.ts`:

```ts
import { apiClient } from "./client";

export type PlatformRole = "support" | "admin" | "super_admin";

export interface AdminMe {
  user_id: string;
  email: string;
  full_name: string;
  role: PlatformRole;
  permissions: string[];
  mfa_required: boolean;
  mfa_satisfied: boolean;
  environment: string;
  git_sha: string | null;
}

export const adminKeys = {
  me: ["admin", "me"] as const,
};

export const adminApi = {
  me: (signal?: AbortSignal) => apiClient.get<AdminMe>("/admin/me", { signal }).then((r) => r.data),
  recordSignIn: () => apiClient.post<{ recorded_at: string }>("/admin/session").then((r) => r.data),
};
```

`frontend/src/components/admin/principal.ts`:

```ts
import { createContext, useContext } from "react";
import type { AdminMe } from "@/api/admin";

export const AdminPrincipalContext = createContext<AdminMe | null>(null);

/** The operator AdminRoute verified with GET /admin/me. */
export function useAdminPrincipal(): AdminMe {
  const principal = useContext(AdminPrincipalContext);
  if (!principal) throw new Error("useAdminPrincipal must be used inside AdminRoute");
  return principal;
}
```

`frontend/src/components/admin/labels.ts`:

```ts
import type { PlatformRole } from "@/api/admin";

export const ROLE_LABEL: Record<PlatformRole, string> = {
  support: "Support",
  admin: "Admin",
  super_admin: "Super admin",
};

export const ENVIRONMENT_LABEL: Record<string, string> = {
  development: "Development",
  staging: "Staging",
  production: "Production",
};

export const PERMISSION_TEXT: Record<string, string> = {
  "platform:read": "See every customer's directory, counts and health",
  "support:open": "Open a short support session to look at one customer's data",
  "tenants:write": "Create, edit, suspend and reactivate customer workspaces",
  "users:write": "Invite people and change customer roles",
  "billing:write": "Assign or cancel a customer's plan",
  "data:write": "Import history on a customer's behalf",
  "jobs:write": "Run forecasts and retry failed jobs",
  "tenants:archive": "Archive and unarchive workspaces",
  "billing:contract": "Activate enterprise contracts",
};
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd frontend && npx vitest run src/api/admin.test.ts --reporter=dot`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="frontend/src/api/admin.ts frontend/src/api/admin.test.ts frontend/src/components/admin/principal.ts frontend/src/components/admin/labels.ts"
git add -- $P
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin-ui): admin API client, principal context and plain-word labels" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.19: Shared AstryxScope (lifted out of Release Admin)

**Files:**
- Create: `frontend/src/components/astryx/tokens.ts`
- Create: `frontend/src/components/astryx/AstryxScope.tsx`
- Modify: `frontend/src/pages/ReleaseAdmin.tsx` (drop `workspaceTokens`, the
  `Theme` wrapper and the Astryx CSS imports; wrap with `AstryxScope`)
- Test: `frontend/src/components/astryx/AstryxScope.test.tsx`

**Interfaces:**
- Produces: `sanketAstryxTokens: CSSProperties` and
  `AstryxScope({ children })`.

- [ ] **Step 1: Write the failing test**

```tsx
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { AstryxScope } from "./AstryxScope";

it("maps SANKET tokens onto Astryx variables around its children", () => {
  render(<AstryxScope><p>inside</p></AstryxScope>);
  const scope = screen.getByText("inside").parentElement as HTMLElement;
  expect(scope.style.getPropertyValue("--color-accent")).toBe("var(--accent)");
  expect(scope.style.getPropertyValue("--font-family-body")).toContain("DM Sans");
});

it("is the only place the mapping lives", () => {
  expect(readFileSync("src/pages/ReleaseAdmin.tsx", "utf8")).not.toContain("--color-accent");
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd frontend && npx vitest run src/components/astryx/AstryxScope.test.tsx --reporter=dot`
Expected: FAIL with `Failed to resolve import "./AstryxScope"`.

- [ ] **Step 3: Implement**

`frontend/src/components/astryx/tokens.ts`: move the `workspaceTokens` object
verbatim out of `ReleaseAdmin.tsx`, renamed:

```ts
import type { CSSProperties } from "react";

/** SANKET tokens (frontend/DESIGN.md) mapped onto Astryx's variables. */
export const sanketAstryxTokens = {
  "--color-background-body": "var(--canvas)",
  "--color-background-card": "var(--surface)",
  "--color-background-surface": "var(--surface)",
  "--color-background-muted": "var(--surface-2)",
  "--color-text-primary": "var(--text)",
  "--color-text-secondary": "var(--text-muted)",
  "--color-accent": "var(--accent)",
  "--color-on-accent": "var(--accent-fg)",
  "--color-border": "var(--border)",
  "--color-border-emphasized": "var(--border-strong)",
  "--font-family-body": '"DM Sans", sans-serif',
  "--font-family-heading": '"DM Sans", sans-serif',
  "--font-family-code": '"DM Mono", monospace',
  "--radius-container": "var(--radius)",
  "--radius-element": "var(--radius-sm)",
} as CSSProperties;
```

`frontend/src/components/astryx/AstryxScope.tsx`:

```tsx
import type { ReactNode } from "react";
import { VStack } from "@astryxdesign/core/Stack";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "@astryxdesign/theme-neutral/theme.css";
import { useTheme } from "@/stores/theme";
import { sanketAstryxTokens } from "./tokens";

/** Astryx's theme with SANKET's tokens. Loaded only with the chunks that use it. */
export function AstryxScope({ children }: { children: ReactNode }) {
  const dark = useTheme((state) => state.dark);
  return (
    <Theme theme={neutralTheme} mode={dark ? "dark" : "light"}>
      <VStack style={sanketAstryxTokens} className="min-w-0">{children}</VStack>
    </Theme>
  );
}
```

In `ReleaseAdmin.tsx`, remove these:
- the three CSS imports;
- the `Theme` and `neutralTheme` imports;
- the `workspaceTokens` constant;
- `useTheme`, if it is now unused.

Import `AstryxScope` from `@/components/astryx/AstryxScope`. The page becomes:

```tsx
export function ReleaseAdminPage() {
  const tenant = useAuthStore((state) => state.tenantId);
  const role = useAuthStore((state) => state.role);
  const industry = useWorkspaceIndustry();
  return (
    <AstryxScope>
      <Layout height="auto" contentWidth="100%" content={
        <LayoutContent padding={0}>
          <RoleGuard roles={RELEASE_ADMIN_ROLES} fallback={<Denied />}>
            <Console key={`${tenant}:${industry}:${role}`} scope={["release-admin", tenant, industry]} owner={role === "owner"} />
          </RoleGuard>
        </LayoutContent>
      } />
    </AstryxScope>
  );
}
```

- [ ] **Step 4: Run it, typecheck, and the Release Admin E2E**

```bash
cd frontend && npx vitest run src/components/astryx/AstryxScope.test.tsx --reporter=dot && npm run typecheck
npx playwright test release-admin.spec.ts --reporter=list
```

Expected: the unit test passes and typecheck is clean. The Release Admin E2E
gives the same result as in the M0 baseline.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
NEW="frontend/src/components/astryx/tokens.ts frontend/src/components/astryx/AstryxScope.tsx frontend/src/components/astryx/AstryxScope.test.tsx"
git add -- $NEW
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "refactor(ui): share one AstryxScope between Release admin and the console" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $NEW frontend/src/pages/ReleaseAdmin.tsx
```

### Task 1.20: Auth store finishes a second-factor sign-in

**Files:**
- Modify: `frontend/src/stores/auth.ts` (interface and implementation)
- Test: `frontend/src/stores/auth.adopt.test.ts`

**Interfaces:**
- Produces:
  `useAuthStore.getState().adoptFirebaseUser(user: User) => Promise<SessionInfo>`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it, vi } from "vitest";

vi.mock("@/api/auth", () => ({
  authApi: {
    session: vi.fn().mockResolvedValue({
      user_id: "u", tenant_id: "op", role: "owner", active_industry: "fashion",
      email: "ops@sanket.test", full_name: "Ops",
    }),
  },
}));

import { useAuthStore } from "@/stores/auth";

it("adopts a Firebase user who finished a second-factor sign-in", async () => {
  const user = { getIdToken: vi.fn().mockResolvedValue("mfa-token") };
  const session = await useAuthStore.getState().adoptFirebaseUser(user as never);
  expect(user.getIdToken).toHaveBeenCalledWith(true);
  expect(session.email).toBe("ops@sanket.test");
  expect(useAuthStore.getState().isAuthenticated).toBe(true);
  expect(useAuthStore.getState().accessToken).toBe("mfa-token");
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd frontend && npx vitest run src/stores/auth.adopt.test.ts --reporter=dot`
Expected: FAIL with `adoptFirebaseUser is not a function`.

- [ ] **Step 3: Implement**

In `stores/auth.ts`, add `type User` to the `firebase/auth` import. In
`interface AuthState`, after `login`:

```ts
  /** Finish a Firebase sign-in that needed a second factor (platform console). */
  adoptFirebaseUser: (user: User) => Promise<SessionInfo>;
```

In the store, after `login`:

```ts
  adoptFirebaseUser: async (user) => {
    const token = await user.getIdToken(true);
    const s = await verifySessionOnce(token);
    get().setSession(s, token);
    return s;
  },
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd frontend && npx vitest run src/stores/auth.adopt.test.ts src/stores/auth.test.ts --reporter=dot`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
git add -- frontend/src/stores/auth.adopt.test.ts
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(auth): adopt a Firebase user after a second-factor sign-in" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/stores/auth.ts frontend/src/stores/auth.adopt.test.ts
```

### Task 1.21: AdminRoute guard

**Files:**
- Create: `frontend/src/components/admin/AdminRoute.tsx`
- Test: `frontend/src/components/admin/AdminRoute.test.tsx`

**Interfaces:**
- Consumes: `adminApi.me`, `adminKeys.me`, `AdminPrincipalContext`,
  `NotFoundPage` and `useAuthStore`.
- Produces: `AdminRoute({ children })`. It renders the children inside
  `AdminPrincipalContext.Provider`.

- [ ] **Step 1: Write the failing test**

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AxiosError, AxiosHeaders } from "axios";
import { beforeEach, expect, it, vi } from "vitest";

const { me } = vi.hoisted(() => ({ me: vi.fn() }));
vi.mock("@/api/admin", () => ({ adminApi: { me }, adminKeys: { me: ["admin", "me"] } }));

import { useAuthStore } from "@/stores/auth";
import { AdminRoute } from "./AdminRoute";
import { useAdminPrincipal } from "./principal";

const operator = { user_id: "u", email: "ops@sanket.test", full_name: "Ops Person", role: "admin",
  permissions: ["platform:read"], mfa_required: false, mfa_satisfied: true, environment: "development", git_sha: null };

function Inside() {
  return <p>console for {useAdminPrincipal().full_name}</p>;
}

function renderAt(path = "/admin") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin/login" element={<p>login page</p>} />
          <Route path="/admin/security" element={<AdminRoute><p>security page</p></AdminRoute>} />
          <Route path="/admin" element={<AdminRoute><Inside /></AdminRoute>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function httpError(status: number) {
  return new AxiosError("x", "ERR", undefined, undefined,
    { status, statusText: "", headers: {}, config: { headers: new AxiosHeaders() }, data: {} });
}

beforeEach(() => {
  me.mockReset();
  useAuthStore.setState({ ready: true, isAuthenticated: true });
});

it("sends a signed-out visitor to the console sign-in", () => {
  useAuthStore.setState({ ready: true, isAuthenticated: false });
  renderAt();
  expect(screen.getByText("login page")).toBeInTheDocument();
});

it("shows the standard 404 to anyone the server does not recognise as an operator", async () => {
  me.mockRejectedValue(httpError(404));
  renderAt();
  expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
});

it("renders the console for an operator", async () => {
  me.mockResolvedValue(operator);
  renderAt();
  expect(await screen.findByText("console for Ops Person")).toBeInTheDocument();
});

it("routes an operator without a second factor to security", async () => {
  me.mockResolvedValue({ ...operator, mfa_required: true, mfa_satisfied: false });
  renderAt();
  expect(await screen.findByText("security page")).toBeInTheDocument();
});

it("offers a retry when the access check fails for another reason", async () => {
  me.mockRejectedValueOnce(httpError(500)).mockResolvedValue(operator);
  renderAt();
  await userEvent.click(await screen.findByRole("button", { name: "Retry access check" }));
  expect(await screen.findByText("console for Ops Person")).toBeInTheDocument();
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd frontend && npx vitest run src/components/admin/AdminRoute.test.tsx --reporter=dot`
Expected: FAIL with `Failed to resolve import "./AdminRoute"`.

- [ ] **Step 3: Implement**

`frontend/src/components/admin/AdminRoute.tsx`:

```tsx
import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { adminApi, adminKeys } from "@/api/admin";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { NotFoundPage } from "@/pages/NotFound";
import { useAuthStore } from "@/stores/auth";
import { AdminPrincipalContext } from "./principal";

/**
 * Presentation only: the backend's require_platform_admin is the boundary.
 * A non-operator sees the standard 404, so the console is never advertised.
 */
export function AdminRoute({ children }: { children: ReactNode }) {
  const ready = useAuthStore((state) => state.ready);
  const signedIn = useAuthStore((state) => state.isAuthenticated);
  const location = useLocation();
  const me = useQuery({
    queryKey: adminKeys.me,
    queryFn: ({ signal }) => adminApi.me(signal),
    enabled: ready && signedIn,
    retry: false,
    staleTime: 30_000,
  });

  if (!ready) return <LoadingState label="Checking your session" />;
  if (!signedIn) return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />;
  if (me.isPending) return <LoadingState label="Checking console access" />;
  if (me.isError) {
    if (isAxiosError(me.error) && me.error.response?.status === 404) return <NotFoundPage />;
    return (
      <ErrorState
        title="Couldn't check console access"
        message="The server did not answer. Try again in a moment."
        onRetry={() => void me.refetch()}
        retryLabel="Retry access check"
      />
    );
  }
  if (me.data.mfa_required && !me.data.mfa_satisfied && location.pathname !== "/admin/security") {
    return <Navigate to="/admin/security" replace />;
  }
  return <AdminPrincipalContext.Provider value={me.data}>{children}</AdminPrincipalContext.Provider>;
}
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd frontend && npx vitest run src/components/admin/AdminRoute.test.tsx --reporter=dot`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="frontend/src/components/admin/AdminRoute.tsx frontend/src/components/admin/AdminRoute.test.tsx"
git add -- $P
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin-ui): AdminRoute shows the standard 404 to non-operators" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.22: Console sign-in with the TOTP second step

**Files:**
- Create: `frontend/src/pages/admin/AdminLogin.tsx`
- Test: `frontend/src/pages/admin/AdminLogin.test.tsx`

**Interfaces:**
- Consumes: `useAuthStore().login`, `adoptFirebaseUser`,
  `adminApi.me/recordSignIn` and `firebaseAuth`.
- Produces: `AdminLoginPage`, mounted at `/admin/login`.

- [ ] **Step 1: Write the failing test**

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  login: vi.fn(), adopt: vi.fn(), me: vi.fn(), record: vi.fn(),
  resolveSignIn: vi.fn(), assertionForSignIn: vi.fn().mockReturnValue("assertion"),
  firebase: { enabled: false },
}));

vi.mock("@/lib/firebase", () => ({
  get firebaseEnabled() { return mocks.firebase.enabled; },
  get firebaseAuth() { return mocks.firebase.enabled ? {} : null; },
}));
vi.mock("firebase/auth", () => ({
  getMultiFactorResolver: () => ({ hints: [{ factorId: "totp", uid: "hint-1" }], resolveSignIn: mocks.resolveSignIn }),
  TotpMultiFactorGenerator: { FACTOR_ID: "totp", assertionForSignIn: mocks.assertionForSignIn },
}));
vi.mock("firebase/app", () => ({
  FirebaseError: class FirebaseError extends Error { constructor(public code: string) { super(code); } },
}));
vi.mock("@/api/admin", () => ({ adminApi: { me: mocks.me, recordSignIn: mocks.record } }));
vi.mock("@/stores/auth", () => ({
  useAuthStore: { getState: () => ({ login: mocks.login, adoptFirebaseUser: mocks.adopt }) },
}));

import { FirebaseError } from "firebase/app";
import { AdminLoginPage } from "./AdminLogin";

const operator = { mfa_required: false, mfa_satisfied: true };

function renderLogin() {
  render(
    <MemoryRouter initialEntries={["/admin/login"]}>
      <Routes>
        <Route path="/admin/login" element={<AdminLoginPage />} />
        <Route path="/admin" element={<p>console home</p>} />
        <Route path="/admin/security" element={<p>security page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

async function submitPassword() {
  await userEvent.type(screen.getByLabelText("Email"), "ops@sanket.test");
  await userEvent.type(screen.getByLabelText("Password"), "OperatorPass123!");
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

beforeEach(() => {
  Object.values(mocks).forEach((m) => typeof m === "function" && "mockReset" in m && m.mockReset());
  mocks.assertionForSignIn.mockReturnValue("assertion");
  mocks.firebase.enabled = false;
});

it("marks itself as the internal console", () => {
  renderLogin();
  expect(screen.getByText("INTERNAL · PLATFORM CONSOLE")).toBeInTheDocument();
});

it("signs in with dev-login to the operator workspace and records the sign-in", async () => {
  mocks.login.mockResolvedValue({});
  mocks.me.mockResolvedValue(operator);
  mocks.record.mockResolvedValue({});
  renderLogin();
  await submitPassword();
  expect(await screen.findByText("console home")).toBeInTheDocument();
  expect(mocks.login).toHaveBeenCalledWith({ email: "ops@sanket.test", password: "OperatorPass123!", tenant_slug: "sanket-platform" });
  expect(mocks.record).toHaveBeenCalled();
});

it("asks for the authenticator code when Firebase needs a second factor", async () => {
  mocks.firebase.enabled = true;
  mocks.login.mockRejectedValue(new FirebaseError("auth/multi-factor-auth-required"));
  mocks.resolveSignIn.mockResolvedValue({ user: { uid: "fb" } });
  mocks.adopt.mockResolvedValue({});
  mocks.me.mockResolvedValue(operator);
  mocks.record.mockResolvedValue({});
  renderLogin();
  await submitPassword();
  await userEvent.type(await screen.findByLabelText("6-digit code from your authenticator app"), "123456");
  await userEvent.click(screen.getByRole("button", { name: "Verify code" }));
  expect(await screen.findByText("console home")).toBeInTheDocument();
  expect(mocks.assertionForSignIn).toHaveBeenCalledWith("hint-1", "123456");
  expect(mocks.adopt).toHaveBeenCalledWith({ uid: "fb" });
});

it("explains a wrong password without revealing whether the account exists", async () => {
  mocks.login.mockRejectedValue(new Error("401"));
  renderLogin();
  await submitPassword();
  expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is incorrect.");
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd frontend && npx vitest run src/pages/admin/AdminLogin.test.tsx --reporter=dot`
Expected: FAIL with `Failed to resolve import "./AdminLogin"`.

- [ ] **Step 3: Implement**

`frontend/src/pages/admin/AdminLogin.tsx`:

```tsx
import { useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { FirebaseError } from "firebase/app";
import { getMultiFactorResolver, TotpMultiFactorGenerator, type MultiFactorError, type MultiFactorResolver } from "firebase/auth";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { adminApi } from "@/api/admin";
import { firebaseAuth } from "@/lib/firebase";
import { useAuthStore } from "@/stores/auth";

const OPERATOR_SLUG = (import.meta.env.VITE_PLATFORM_TENANT_SLUG as string | undefined) || "sanket-platform";

type Step = { kind: "password" } | { kind: "code"; resolver: MultiFactorResolver; hintUid: string };

function needsSecondFactor(error: unknown): error is MultiFactorError {
  return error instanceof FirebaseError && error.code === "auth/multi-factor-auth-required";
}

export function AdminLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/admin";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<Step>({ kind: "password" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function enterConsole() {
    const me = await adminApi.me().catch(() => null);
    const needsMfa = me !== null && me.mfa_required && !me.mfa_satisfied;
    if (me && !needsMfa) await adminApi.recordSignIn().catch(() => undefined);
    navigate(needsMfa ? "/admin/security" : from, { replace: true });
  }

  async function submitPassword(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await useAuthStore.getState().login({ email, password, tenant_slug: OPERATOR_SLUG });
      await enterConsole();
    } catch (err) {
      if (firebaseAuth && needsSecondFactor(err)) {
        const resolver = getMultiFactorResolver(firebaseAuth, err);
        const hint = resolver.hints.find((h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID);
        if (hint) setStep({ kind: "code", resolver, hintUid: hint.uid });
        else setError("This account's second step is not an authenticator app. Ask a super admin to reset it.");
      } else {
        setError("Email or password is incorrect.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(event: FormEvent) {
    event.preventDefault();
    if (step.kind !== "code") return;
    setBusy(true);
    setError(null);
    try {
      const assertion = TotpMultiFactorGenerator.assertionForSignIn(step.hintUid, code.trim());
      const credential = await step.resolver.resolveSignIn(assertion);
      await useAuthStore.getState().adoptFirebaseUser(credential.user);
      await enterConsole();
    } catch {
      setError("That code did not work. Check your device's clock and use the newest code.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4 py-12">
      <Card width="100%" maxWidth={420}>
        <VStack gap={4}>
          <Text type="label" weight="semibold">INTERNAL · PLATFORM CONSOLE</Text>
          <Heading level={1} className="t-page">Sign in to the platform console</Heading>
          <Text as="p" color="secondary">For SANKET staff only. Every sign-in is recorded.</Text>
          {step.kind === "password" ? (
            <form onSubmit={submitPassword}>
              <VStack gap={3}>
                <TextInput label="Email" type="email" value={email} onChange={setEmail} isRequired />
                <TextInput label="Password" type="password" value={password} onChange={setPassword} isRequired />
                <Button label="Sign in" type="submit" variant="primary" isLoading={busy} />
              </VStack>
            </form>
          ) : (
            <form onSubmit={submitCode}>
              <VStack gap={3}>
                <TextInput label="6-digit code from your authenticator app" value={code} onChange={setCode} isRequired />
                <Button label="Verify code" type="submit" variant="primary" isLoading={busy} />
              </VStack>
            </form>
          )}
          {error && <p role="alert" className="t-body text-danger">{error}</p>}
        </VStack>
      </Card>
    </main>
  );
}
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd frontend && npx vitest run src/pages/admin/AdminLogin.test.tsx --reporter=dot`
Expected: all pass. If `text-danger` is not a Tailwind colour in
`tailwind.config.ts`, use the danger text class it defines (search for
`danger`).

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="frontend/src/pages/admin/AdminLogin.tsx frontend/src/pages/admin/AdminLogin.test.tsx"
git add -- $P
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin-ui): console sign-in with the authenticator-code step" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.23: Security page: authenticator enrolment

**Files:**
- Create: `frontend/src/pages/admin/AdminSecurity.tsx`
- Test: `frontend/src/pages/admin/AdminSecurity.test.tsx`

**Interfaces:**
- Consumes: `useAdminPrincipal`, `firebaseAuth`, `firebaseEnabled` and
  `useAuthStore().logout`.
- Produces: `AdminSecurityPage`, mounted at `/admin/security`.

- [ ] **Step 1: Write the failing test**

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  firebase: { enabled: true },
  enrolled: [] as { factorId: string }[],
  enroll: vi.fn(),
  generateSecret: vi.fn(),
  assertionForEnrollment: vi.fn().mockReturnValue("enrol-assertion"),
}));

vi.mock("@/lib/firebase", () => ({
  get firebaseEnabled() { return mocks.firebase.enabled; },
  get firebaseAuth() { return mocks.firebase.enabled ? { currentUser: { email: "ops@sanket.test" } } : null; },
}));
vi.mock("firebase/auth", () => ({
  multiFactor: () => ({ enrolledFactors: mocks.enrolled, getSession: vi.fn().mockResolvedValue("mfa-session"), enroll: mocks.enroll }),
  TotpMultiFactorGenerator: { FACTOR_ID: "totp", generateSecret: mocks.generateSecret, assertionForEnrollment: mocks.assertionForEnrollment },
}));
vi.mock("@/stores/auth", () => ({ useAuthStore: (select: (s: object) => unknown) => select({ logout: vi.fn() }) }));

import { AdminPrincipalContext } from "@/components/admin/principal";
import { AdminSecurityPage } from "./AdminSecurity";

const operator = { user_id: "u", email: "ops@sanket.test", full_name: "Ops", role: "admin" as const, permissions: [],
  mfa_required: true, mfa_satisfied: false, environment: "production", git_sha: null };

function renderPage(principal = operator) {
  render(
    <MemoryRouter>
      <AdminPrincipalContext.Provider value={principal}><AdminSecurityPage /></AdminPrincipalContext.Provider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mocks.firebase.enabled = true;
  mocks.enrolled = [];
  mocks.enroll.mockReset().mockResolvedValue(undefined);
  mocks.generateSecret.mockReset().mockResolvedValue({
    secretKey: "JBSWY3DPEHPK3PXP",
    generateQrCodeUrl: () => "otpauth://totp/SANKET%20Platform:ops@sanket.test?secret=JBSWY3DPEHPK3PXP",
  });
});

it("says MFA is unavailable on a dev-login stack", () => {
  mocks.firebase.enabled = false;
  renderPage({ ...operator, mfa_required: false, mfa_satisfied: true, environment: "development" });
  expect(screen.getByText("Two-step sign-in is not available on this stack")).toBeInTheDocument();
});

it("enrols an authenticator app with a typed secret, no QR library", async () => {
  renderPage();
  await userEvent.click(screen.getByRole("button", { name: "Set up an authenticator app" }));
  expect(await screen.findByText("JBSWY3DPEHPK3PXP")).toBeInTheDocument();
  expect(screen.getByText(/otpauth:\/\/totp\//)).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("6-digit code from your authenticator app"), "654321");
  await userEvent.click(screen.getByRole("button", { name: "Turn on two-step sign-in" }));
  expect(mocks.assertionForEnrollment).toHaveBeenCalledWith(expect.objectContaining({ secretKey: "JBSWY3DPEHPK3PXP" }), "654321");
  expect(mocks.enroll).toHaveBeenCalledWith("enrol-assertion", "Authenticator app");
  expect(await screen.findByRole("status")).toHaveTextContent("Sign out and sign in again");
});

it("tells an enrolled operator to sign in again with their code", () => {
  mocks.enrolled = [{ factorId: "totp" }];
  renderPage();
  expect(screen.getByText("Two-step sign-in is on")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign out and sign in with your code" })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd frontend && npx vitest run src/pages/admin/AdminSecurity.test.tsx --reporter=dot`
Expected: FAIL with `Failed to resolve import "./AdminSecurity"`.

- [ ] **Step 3: Implement**

`frontend/src/pages/admin/AdminSecurity.tsx`:

```tsx
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { FirebaseError } from "firebase/app";
import { multiFactor, TotpMultiFactorGenerator, type TotpSecret } from "firebase/auth";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useAdminPrincipal } from "@/components/admin/principal";
import { UnavailableState } from "@/components/ui/StateViews";
import { firebaseAuth, firebaseEnabled } from "@/lib/firebase";
import { useAuthStore } from "@/stores/auth";

export function AdminSecurityPage() {
  const principal = useAdminPrincipal();
  const logout = useAuthStore((state) => state.logout);
  const navigate = useNavigate();
  const [secret, setSecret] = useState<TotpSecret | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function signOutAndBack() {
    await logout();
    navigate("/admin/login", { replace: true });
  }

  if (!firebaseEnabled || !firebaseAuth?.currentUser) {
    return (
      <UnavailableState
        title="Two-step sign-in is not available on this stack"
        reason="This stack signs in with dev-login, which cannot carry a second step. Production requires an authenticator app through Firebase."
      />
    );
  }
  const user = firebaseAuth.currentUser;
  const enrolled = multiFactor(user).enrolledFactors.some((f) => f.factorId === TotpMultiFactorGenerator.FACTOR_ID);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      setSecret(await TotpMultiFactorGenerator.generateSecret(await multiFactor(user).getSession()));
    } catch (err) {
      setError(err instanceof FirebaseError && err.code === "auth/requires-recent-login"
        ? "For safety, sign out, sign in again, then set this up within five minutes."
        : "Could not start set-up. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (!secret) return;
    setBusy(true);
    setError(null);
    try {
      await multiFactor(user).enroll(TotpMultiFactorGenerator.assertionForEnrollment(secret, code.trim()), "Authenticator app");
      setSecret(null);
      setMessage("Two-step sign-in is on. Sign out and sign in again with your code to open the console.");
    } catch {
      setError("That code did not work. Check your device's clock and use the newest code.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <VStack gap={5}>
      <Heading level={1} className="t-page">Security</Heading>
      <Card>
        <VStack gap={3}>
          {enrolled ? (
            <>
              <Heading level={2}>Two-step sign-in is on</Heading>
              <Text as="p">
                {principal.mfa_satisfied
                  ? "You signed in with your authenticator code."
                  : "This session was not signed in with your code. Sign out and sign in again to use the console."}
              </Text>
              {!principal.mfa_satisfied && (
                <Button label="Sign out and sign in with your code" variant="primary" onClick={() => void signOutAndBack()} />
              )}
            </>
          ) : secret ? (
            <form onSubmit={confirm}>
              <VStack gap={3}>
                <Heading level={2}>Add SANKET to your authenticator app</Heading>
                <Text as="p">Type this key into your app, or paste the link into an app that accepts one.</Text>
                <Text type="code">{secret.secretKey}</Text>
                <Text type="code" wordBreak="break-all">{secret.generateQrCodeUrl(user.email ?? principal.email, "SANKET Platform")}</Text>
                <TextInput label="6-digit code from your authenticator app" value={code} onChange={setCode} isRequired />
                <Button label="Turn on two-step sign-in" type="submit" variant="primary" isLoading={busy} />
              </VStack>
            </form>
          ) : (
            <>
              <Heading level={2}>Turn on two-step sign-in</Heading>
              <Text as="p">
                {principal.mfa_required
                  ? "The console needs a code from an authenticator app every time you sign in."
                  : "Optional here. Production requires it."}
              </Text>
              <Button label="Set up an authenticator app" variant="primary" isLoading={busy} onClick={() => void start()} />
            </>
          )}
          {message && <p role="status" className="t-body">{message}</p>}
          {error && <p role="alert" className="t-body text-danger">{error}</p>}
        </VStack>
      </Card>
    </VStack>
  );
}
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd frontend && npx vitest run src/pages/admin/AdminSecurity.test.tsx --reporter=dot`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="frontend/src/pages/admin/AdminSecurity.tsx frontend/src/pages/admin/AdminSecurity.test.tsx"
git add -- $P
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin-ui): authenticator-app enrolment for operators" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.24: Console shell, home page and route table

**Files:**
- Create: `frontend/src/components/admin/AdminShell.tsx`
- Create: `frontend/src/pages/admin/AdminHome.tsx`
- Create: `frontend/src/pages/admin/AdminApp.tsx`
- Test: `frontend/src/components/admin/AdminShell.test.tsx`

**Interfaces:**
- Consumes: `AdminRoute`, `AdminLoginPage`, `AdminSecurityPage`,
  `AstryxScope`, `useAdminPrincipal` and the labels.
- Produces:
  - `ADMIN_CONSOLE_MARKER = "sanket-platform-admin-console"`, used by the
    bundle check;
  - `AdminShell`;
  - `AdminHomePage`;
  - the default export `AdminApp`.

- [ ] **Step 1: Write the failing test**

```tsx
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";

vi.mock("@/stores/auth", () => ({ useAuthStore: (select: (s: object) => unknown) => select({ logout: vi.fn() }) }));

import { AdminPrincipalContext } from "./principal";
import { ADMIN_CONSOLE_MARKER, AdminShell } from "./AdminShell";
import { AdminHomePage } from "@/pages/admin/AdminHome";

const operator = { user_id: "u", email: "ops@sanket.test", full_name: "Ops Person", role: "support" as const,
  permissions: ["platform:read", "support:open"], mfa_required: false, mfa_satisfied: true,
  environment: "staging", git_sha: null };

function renderShell() {
  return render(
    <MemoryRouter initialEntries={["/admin"]}>
      <AdminPrincipalContext.Provider value={operator}>
        <Routes>
          <Route path="/admin" element={<AdminShell />}><Route index element={<AdminHomePage />} /></Route>
        </Routes>
      </AdminPrincipalContext.Provider>
    </MemoryRouter>,
  );
}

it("always shows the internal marker, the environment and who is signed in", () => {
  const { container } = renderShell();
  expect(screen.getByText("INTERNAL · PLATFORM CONSOLE")).toBeInTheDocument();
  expect(screen.getByText("Staging")).toBeInTheDocument();
  expect(screen.getByText("Ops Person")).toBeInTheDocument();
  expect(screen.getAllByText("Support").length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  expect(container.querySelector(`[data-console="${ADMIN_CONSOLE_MARKER}"]`)).not.toBeNull();
});

it("marks the current page in the navigation", () => {
  renderShell();
  expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "Security" })).not.toHaveAttribute("aria-current");
});

it("explains in plain words what the operator's role can do", () => {
  renderShell();
  expect(screen.getByText("See every customer's directory, counts and health")).toBeInTheDocument();
  expect(screen.queryByText("Archive and unarchive workspaces")).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd frontend && npx vitest run src/components/admin/AdminShell.test.tsx --reporter=dot`
Expected: FAIL with `Failed to resolve import "./AdminShell"`.

- [ ] **Step 3: Implement**

`frontend/src/components/admin/AdminShell.tsx`:

```tsx
import { forwardRef, type AnchorHTMLAttributes } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { AppShell } from "@astryxdesign/core/AppShell";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import type { IconType } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from "@astryxdesign/core/SideNav";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { LayoutDashboard, ShieldCheck, type AppIcon } from "@/components/ui/icons";
import { useAuthStore } from "@/stores/auth";
import { ENVIRONMENT_LABEL, ROLE_LABEL } from "./labels";
import { useAdminPrincipal } from "./principal";

/** Checked by scripts/check-admin-chunk.mjs: must never appear in the customer entry bundle. */
export const ADMIN_CONSOLE_MARKER = "sanket-platform-admin-console";

const asNavIcon = (icon: AppIcon) => icon as unknown as IconType;

const RouterLink = forwardRef<HTMLAnchorElement, AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }>(
  function RouterLink({ href, ...rest }, ref) {
    return <Link ref={ref} to={href} {...rest} />;
  },
);

const NAV = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/security", label: "Security", icon: ShieldCheck, exact: false },
] as const;

export function AdminShell() {
  const principal = useAdminPrincipal();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const logout = useAuthStore((state) => state.logout);

  async function signOut() {
    await logout();
    navigate("/admin/login", { replace: true });
  }

  return (
    <div data-console={ADMIN_CONSOLE_MARKER} className="flex min-h-dvh min-w-0 flex-col">
      <header className="sticky top-0 z-20 border-b border-line bg-surface px-4 py-2">
        <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text type="label" weight="semibold">INTERNAL · PLATFORM CONSOLE</Text>
            <Badge label={ENVIRONMENT_LABEL[principal.environment] ?? principal.environment}
                   variant={principal.environment === "production" ? "error" : "neutral"} />
          </HStack>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text weight="medium">{principal.full_name}</Text>
            <Text color="secondary">{ROLE_LABEL[principal.role]}</Text>
            <Button label="Sign out" size="sm" onClick={() => void signOut()} />
          </HStack>
        </HStack>
      </header>
      <AppShell
        contentPadding={0}
        sideNav={
          <SideNav collapsible header={<SideNavHeading heading="SANKET platform" />}>
            <SideNavSection title="Console" isHeaderHidden>
              {NAV.map((item) => (
                <SideNavItem
                  key={item.href}
                  as={RouterLink}
                  href={item.href}
                  label={item.label}
                  icon={asNavIcon(item.icon)}
                  isSelected={item.exact ? pathname === item.href : pathname.startsWith(item.href)}
                />
              ))}
            </SideNavSection>
          </SideNav>
        }
      >
        <Layout height="auto" contentWidth="100%" content={<LayoutContent padding={6}><Outlet /></LayoutContent>} />
      </AppShell>
    </div>
  );
}
```

`frontend/src/pages/admin/AdminHome.tsx`:

```tsx
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { PERMISSION_TEXT, ROLE_LABEL } from "@/components/admin/labels";
import { useAdminPrincipal } from "@/components/admin/principal";

export function AdminHomePage() {
  const me = useAdminPrincipal();
  return (
    <VStack gap={5}>
      <Heading level={1} className="t-page">Platform console</Heading>
      <Text as="p">
        You are signed in as {me.full_name} ({me.email}). Your platform role is {ROLE_LABEL[me.role]}.
      </Text>
      <Card>
        <VStack gap={2}>
          <Heading level={2}>What your role can do</Heading>
          <ul className="list-disc pl-5 t-body">
            {me.permissions.map((permission) => (
              <li key={permission}>{PERMISSION_TEXT[permission] ?? permission}</li>
            ))}
          </ul>
        </VStack>
      </Card>
      <Text as="p" color="secondary">
        Customer, usage, model and health views arrive in milestone 2 of the console build.
      </Text>
    </VStack>
  );
}
```

`frontend/src/pages/admin/AdminApp.tsx`:

```tsx
import { Route, Routes } from "react-router-dom";
import { AdminRoute } from "@/components/admin/AdminRoute";
import { AdminShell } from "@/components/admin/AdminShell";
import { AstryxScope } from "@/components/astryx/AstryxScope";
import { NotFoundPage } from "@/pages/NotFound";
import { AdminHomePage } from "./AdminHome";
import { AdminLoginPage } from "./AdminLogin";
import { AdminSecurityPage } from "./AdminSecurity";

/** Mounted at /admin/* as one lazy chunk; never linked from the customer app. */
export default function AdminApp() {
  return (
    <AstryxScope>
      <Routes>
        <Route path="login" element={<AdminLoginPage />} />
        <Route element={<AdminRoute><AdminShell /></AdminRoute>}>
          <Route index element={<AdminHomePage />} />
          <Route path="security" element={<AdminSecurityPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </AstryxScope>
  );
}
```

- [ ] **Step 4: Run it and watch it pass**

Run: `cd frontend && npx vitest run src/components/admin/AdminShell.test.tsx --reporter=dot && npm run typecheck`
Expected: all pass, typecheck clean.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="frontend/src/components/admin/AdminShell.tsx frontend/src/components/admin/AdminShell.test.tsx frontend/src/pages/admin/AdminHome.tsx frontend/src/pages/admin/AdminApp.tsx"
git add -- $P
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin-ui): console shell with permanent internal marker and environment badge" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.25: Mount `/admin/*` lazily and keep it out of the customer bundle

**Files:**
- Modify: `frontend/src/App.tsx` (lazy import; a route above the `path="*"`
  catch-all)
- Create: `frontend/scripts/check-admin-chunk.mjs`
- Modify: `frontend/package.json` (script `check:admin-chunk`)
- Test: `frontend/src/App.admin-route.test.ts`

**Interfaces:**
- Consumes: the `AdminApp` default export and `ADMIN_CONSOLE_MARKER`.
- Produces: the route `/admin/*`, and `npm run check:admin-chunk`.

- [ ] **Step 1: Write the failing test**

```ts
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const app = readFileSync("src/App.tsx", "utf8");

it("loads the console as its own lazy chunk at /admin/*", () => {
  expect(app).toMatch(/const AdminApp = lazy\(\(\) => import\("@\/pages\/admin\/AdminApp"\)\)/);
  expect(app).toContain('path="/admin/*"');
});

it("never imports admin modules eagerly into the customer app", () => {
  expect(app).not.toMatch(/^import .*(pages|components)\/admin/m);
});

it("adds no console link to the customer navigation", () => {
  expect(readFileSync("src/config/navigation.ts", "utf8")).not.toMatch(/["']\/admin/);
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd frontend && npx vitest run src/App.admin-route.test.ts --reporter=dot`
Expected: FAIL on the first test.

- [ ] **Step 3: Implement**

In `App.tsx`, after the `ReleaseAdminPage` lazy import:

```tsx
const AdminApp = lazy(() => import("@/pages/admin/AdminApp"));
```

In `<Routes>`, immediately above the `path="*"` route:

```tsx
          <Route
            path="/admin/*"
            element={<ErrorBoundary><Suspense fallback={<PageFallback />}><AdminApp /></Suspense></ErrorBoundary>}
          />
```

`frontend/scripts/check-admin-chunk.mjs`:

```js
// Fails the build check if the platform console leaks into the customer's eager bundle.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const MARKER = "sanket-platform-admin-console";
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const html = readFileSync(join(dist, "index.html"), "utf8");
const eager = new Set([
  ...[...html.matchAll(/<script[^>]+src="\/?(assets\/[^"]+\.js)"/g)].map((m) => m[1]),
  ...[...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/?(assets\/[^"]+\.js)"/g)].map((m) => m[1]),
]);
const leaked = [...eager].filter((file) => readFileSync(join(dist, file), "utf8").includes(MARKER));
const adminChunks = readdirSync(join(dist, "assets"))
  .filter((file) => file.endsWith(".js") && readFileSync(join(dist, "assets", file), "utf8").includes(MARKER));

if (leaked.length) {
  console.error(`Admin console code is in the customer entry bundle: ${leaked.join(", ")}`);
  process.exit(1);
}
if (!adminChunks.length) {
  console.error("No admin console chunk found. Did the build include src/pages/admin?");
  process.exit(1);
}
for (const file of adminChunks) {
  const kb = statSync(join(dist, "assets", file)).size / 1024;
  console.log(`admin chunk ${file}: ${kb.toFixed(1)} kB (not loaded by the customer app)`);
}
console.log(`eager customer files checked: ${eager.size}`);
```

In `package.json` `scripts`, add
`"check:admin-chunk": "node scripts/check-admin-chunk.mjs"`.

- [ ] **Step 4: Run the test, then the build and the bundle check**

```bash
cd frontend && npx vitest run src/App.admin-route.test.ts --reporter=dot
npm run build && npm run check:admin-chunk
```

Expected: the test passes. The check prints one or more `admin chunk …`
lines and exits 0. Record the sizes for the M1 report.

- [ ] **Step 5: Commit**

```bash
cd /c/Users/admin/Desktop/Prisma
P="frontend/src/App.tsx frontend/scripts/check-admin-chunk.mjs frontend/package.json frontend/src/App.admin-route.test.ts"
git add -- frontend/scripts/check-admin-chunk.mjs frontend/src/App.admin-route.test.ts
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "feat(admin-ui): mount /admin lazily and check it stays out of the customer bundle" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- $P
```

### Task 1.26: M1 verification, migration round trip, review and push

**Files:**
- Create: `docs/audit/2026-11-27-platform-admin-console/m1.md`

- [ ] **Step 1: Run the backend checks**

```bash
cd /c/Users/admin/Desktop/Prisma/backend
uv run --locked --no-sync ruff check app && uv run --locked --no-sync ruff format --check app && uv run --locked --no-sync mypy app
env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest -q --tb=line -p no:cacheprovider > "$SCRATCH/m1-backend.txt" 2>&1; tail -5 "$SCRATCH/m1-backend.txt"
```

Expected: ruff, format and mypy are clean. pytest has no failures beyond the M0
baseline's test IDs, compared by name.

- [ ] **Step 2: Round-trip the migrations on a scratch database**

```bash
docker run --rm -d --name sanket-m1-roundtrip -e POSTGRES_PASSWORD=roundtrip -p 55432:5432 pgvector/pgvector:pg16
docker exec sanket-m1-roundtrip sh -c 'until pg_isready -U postgres -q; do sleep 1; done'
cd /c/Users/admin/Desktop/Prisma/backend
export URL=postgresql+asyncpg://postgres:roundtrip@127.0.0.1:55432/postgres
MIGRATION_DATABASE_URL=$URL DATABASE_URL=$URL uv run --locked --no-sync alembic upgrade head
MIGRATION_DATABASE_URL=$URL DATABASE_URL=$URL uv run --locked --no-sync alembic downgrade 0043
MIGRATION_DATABASE_URL=$URL DATABASE_URL=$URL uv run --locked --no-sync alembic upgrade head
uv run --locked --no-sync alembic heads
docker stop sanket-m1-roundtrip
```

Expected: all three succeed, and `alembic heads` prints `0047 (head)`.

- [ ] **Step 3: Run the frontend checks**

```bash
cd /c/Users/admin/Desktop/Prisma/frontend
npm run typecheck && npm run lint && npx vitest run --reporter=dot && npm run build && npm run check:admin-chunk
```

Expected: everything passes. Lint warnings do not exceed the M0 count.

- [ ] **Step 4: See it working in the real app**

Start the stack with the asserting launcher (memory:
`preview-launcher-env-isolation`). Check port owners first. Then bootstrap an
operator with the CLI:

Export `MIGRATION_DATABASE_URL` first. It is the local postgres superuser URL
for the app database `sanket_recovered_20261026`, kept where the
`local-stack-secrets` memory note says. Never print or commit it.

```bash
cd /c/Users/admin/Desktop/Prisma/backend
uv run --locked --no-sync python -m app.scripts.platform_admin create-operator-workspace
uv run --locked --no-sync python -m app.scripts.platform_admin grant --email ops@sanket.test --role super_admin --name "Local operator" --dev-password
```

In the in-app Browser pane, check each of these:
- `/admin` while signed out goes to `/admin/login`;
- dev-login opens the shell, with the marker, the environment badge and the
  role text;
- a customer account on `/admin` sees the 404 page;
- `/admin/security` says MFA is unavailable on dev-login;
- the shell fits at 390, 768, 1280 and 1536 px.

Take a screenshot of each. Check the console for errors.

- [ ] **Step 5: Code review**

Invoke `superpowers:requesting-code-review` over
`git diff upgrade/2026-11-18-models...HEAD`. Fix real findings test-first and
commit each fix.

- [ ] **Step 6: Write `m1.md`, commit, check the identities, push**

`m1.md` records:
- every command and its real summary;
- the migration round-trip output;
- the admin chunk size;
- the screenshots;
- what was mocked: Firebase TOTP;
- the known limits: dev tokens cannot carry a second factor;
  `PLATFORM_DATABASE_URL` unset locally means cross-customer views are
  unavailable until it is set;
- the production gate: after M1, production startup aborts without a safe
  `PLATFORM_DATABASE_URL`. Before any deploy of this branch, the Kubernetes
  secret `sanket-platform-db-url` and its wiring (M7) and the role password
  must exist;
- the review findings and their fixes.

```bash
cd /c/Users/admin/Desktop/Prisma
git add -- docs/audit/2026-11-27-platform-admin-console/m1.md
git -c user.name="Baltej Goud" -c user.email="242931585+baltejgoud@users.noreply.github.com" \
  commit -m "docs(audit): platform console M1 verification" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- docs/audit/2026-11-27-platform-admin-console/m1.md
git log --format='%h %an <%ae> | %cn <%ce> | %s' upgrade/2026-11-18-models..HEAD
git push -u origin feat/platform-admin-console-v2
```

Expected: every listed commit shows `Baltej Goud
<242931585+baltejgoud@users.noreply.github.com>` as both author and committer.
The push creates the remote branch; it is never a force push.
