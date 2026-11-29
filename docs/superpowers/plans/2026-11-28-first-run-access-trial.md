# First-run access and trial (sub-project B) — Implementation Plan

> **For agentic workers:** if you can invoke skills, use `superpowers:executing-plans`
> (inline, task by task). If you cannot, follow AGENTS.md §3 by hand and say so. Steps use
> checkbox (`- [ ]`) syntax. Every task is test-first: write the test, run it, watch it fail
> for the stated reason, then write the code.

**Goal:** A prospect can ask for access, an invitee sees the workspace before setting a
password and lands on a prefilled sign-in, a local user learns how to reset a password, and
an owner starts a no-card trial that later converts to a paid plan without a live-slot clash.

**Architecture:** Backend first (lead table + public lead endpoint, invite preview with a
shared attempt gate, free trial + activation retirement in `SubscriptionManager`, billing
endpoints), then the frontend pages that use them. Billing correctness is proven against real
PostgreSQL (testcontainers) because the one-live-subscription rule is a partial unique index.

**Tech stack:** FastAPI, SQLAlchemy 2 async, Alembic, PostgreSQL 16 RLS, pytest +
testcontainers; React + TypeScript + Vite, TanStack Query, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-28-first-run-access-trial-design.md` (read it first).

## Global Constraints

- Work only in the worktree `C:\Users\admin\Desktop\Prisma\.claude\worktrees\fashion-journey`,
  branch `feat/fashion-client-journey`. Never push.
- Commit by pathspec only: `git add -- <paths>` then `git commit -m "<msg>" -- <paths>`.
  Never `git add -A`, `git commit -a`, `git stash` or `git reset`. Every message ends with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (keep that line exactly; it is the
  repository's attribution rule for this branch).
- No RLS bypass in application code. Migrations run with `MIGRATION_DATABASE_URL`.
- Icons only from `@/components/ui/icons` (never `lucide-react` / `react-iconly`).
- Fail honestly: no hard-coded fallback lists, no invented numbers.
- D1: the free trial needs no card and never calls Razorpay, in every environment.
- D2: subscribing during the trial bills at checkout; the trial ends when the paid plan
  activates.
- D3: paid plans never carry a Razorpay trial (`trial_days=0` always).
- D4: migration revision `"0048"`, `down_revision = "0043"`.
- Backend tests need Docker Desktop running. Run from `backend/`: `uv run pytest <path> -q`.
- Frontend tests run from `frontend/`: `npx vitest run <path>`.
- User-facing copy below is exact. Do not reword it.

## File structure

| File | Responsibility |
|---|---|
| `backend/alembic/versions/0048_demo_requests.py` (new) | Lead table, forced RLS, insert-only grant |
| `backend/app/models/demo_request.py` | Model gains `source`; `tier` nullable |
| `backend/app/schemas/demo_request.py` | Validated lead body; `DemoRequestReceived` |
| `backend/app/services/leads.py` (new) | `insert_demo_request` — INSERT without RETURNING |
| `backend/app/routers/demo_request.py` | Per-network limit, insert, minimal answer, no email in logs |
| `backend/app/middleware/tenant_context.py` | Two new public paths |
| `backend/app/schemas/auth.py` | `InvitePreviewRequest`, `InvitePreview` |
| `backend/app/routers/auth.py` | `_invite_gate`, `POST /auth/invite-preview`, accept counts misses |
| `backend/app/services/billing/subscription_manager.py` | Free trial, `current_subscription`, retirement, D3 |
| `backend/app/services/billing/__init__.py` | Exports |
| `backend/app/routers/billing.py` | `POST /billing/trial`, `_summary`, current subscription in GET subscription/usage |
| `backend/tests/test_demo_requests.py` (new) | Lead table and endpoint |
| `backend/tests/test_accept_invite.py` | Preview and shared gate |
| `backend/tests/test_billing.py` | D3 unit tests |
| `backend/tests/test_free_trial.py` (new) | Trial, conversion, billing endpoints on real Postgres |
| `frontend/src/utils/errors.ts` (+ test) | `httpStatus`, `isPaymentRequired`, `retryAfterMinutes` |
| `frontend/src/utils/trial.ts` (+ test, new) | `FREE_TRIAL_DAYS`, `blocksNewPlan`, `daysLeft` |
| `frontend/src/api/billing.ts` | `SubscriptionSummary` fields, `startTrial` |
| `frontend/src/api/auth.ts` | `InvitePreview`, `invitePreview` |
| `frontend/src/api/leads.ts` (new) | `requestAccess` |
| `frontend/src/pages/Login.tsx` (+ test) | Footer, workspace hint and memory, invite hand-off |
| `frontend/src/pages/RequestAccess.tsx` (+ test, new) and `frontend/src/App.tsx` | Request-access page and route |
| `frontend/src/pages/ForgotPassword.tsx` (+ 2 tests) | Local-mode panel, Firebase error mapping |
| `frontend/src/pages/AcceptInvite.tsx` (+ test) | Preview card and states |
| `frontend/src/pages/onboarding/TrialPanel.tsx` (new), `StepBaseline.tsx` (+ test) | Step 5 trial panel |
| `frontend/src/components/auth/SubscriptionGate.tsx` (+ test, new test) | One-click trial card |
| `frontend/src/pages/Billing.tsx` (+ test) | Free-trial state and plan selectability |
| `docs/audit/2026-11-28-first-run-access/README.md` (new) | Live QA evidence |

---

### Task 1: The lead table (migration 0048)

**Files:**
- Create: `backend/alembic/versions/0048_demo_requests.py`
- Modify: `backend/app/models/demo_request.py`
- Modify: `backend/app/schemas/demo_request.py` (rewritten here because the service needs it)
- Modify: `backend/app/routers/demo_request.py` (only enough to keep it importing; Task 2 rewrites it)
- Create: `backend/app/services/leads.py`
- Test: `backend/tests/test_demo_requests.py` (new)

**Interfaces:**
- Produces: table `demo_requests`; `insert_demo_request(session: AsyncSession, body: DemoRequestCreate) -> uuid.UUID` in `app/services/leads.py`.
- Consumes: `DemoRequestCreate` (rewritten in Step 3 of this task — it is needed by the service).

- [ ] **Step 1: Write the failing tests**

Create `backend/tests/test_demo_requests.py`:

```python
"""Lead capture: the landing page's demo form and sign-in's request-access form.

POST /demo-requests and its model existed, but no migration ever created the
table and the path was not public, so every submission failed: 401 for a
visitor, and a missing table behind it. Leads are PII from people with no
workspace, so the app role may insert them and never read them back.
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

pytestmark = pytest.mark.asyncio

BACKEND = Path(__file__).resolve().parents[1]


async def test_lead_table_is_insert_only_for_the_app_role(db_session) -> None:
    row = (
        await db_session.execute(
            text(
                "SELECT has_table_privilege('sanket_app', 'demo_requests', 'INSERT'),"
                " has_table_privilege('sanket_app', 'demo_requests', 'SELECT'),"
                " has_table_privilege('sanket_app', 'demo_requests', 'UPDATE'),"
                " has_table_privilege('sanket_app', 'demo_requests', 'DELETE'),"
                " (SELECT relforcerowsecurity FROM pg_class WHERE relname = 'demo_requests')"
            )
        )
    ).one()
    assert tuple(row) == (True, False, False, False, True)


async def test_app_role_can_record_a_lead_but_not_read_one(app_role_db) -> None:
    from app.schemas.demo_request import DemoRequestCreate
    from app.services.leads import insert_demo_request

    body = DemoRequestCreate(
        name="Priya Shah",
        email="priya@leads.example.com",
        company="Atelier Kora",
        industry="fashion",
        source="request_access",
    )
    async with app_role_db.session() as session:
        lead_id = await insert_demo_request(session, body)
    assert lead_id is not None

    with pytest.raises(DBAPIError):
        async with app_role_db.session() as session:
            await session.execute(text("SELECT count(*) FROM demo_requests"))


async def test_lead_table_migration_round_trips(db_session) -> None:
    env = dict(os.environ)
    env["MIGRATION_DATABASE_URL"] = env["DATABASE_URL"]
    try:
        down = subprocess.run(
            [sys.executable, "-m", "alembic", "downgrade", "0043"],
            cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60,
        )
        assert down.returncode == 0, down.stderr
        assert await db_session.scalar(text("SELECT to_regclass('public.demo_requests')")) is None
        await db_session.commit()
    finally:
        up = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60,
        )
        assert up.returncode == 0, up.stderr
    back = await db_session.scalar(text("SELECT to_regclass('public.demo_requests')::text"))
    assert back == "demo_requests"
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd backend && uv run pytest tests/test_demo_requests.py -q`
Expected: FAIL — `relation "demo_requests" does not exist` (first test) and
`ModuleNotFoundError: No module named 'app.services.leads'` (second).

- [ ] **Step 3: Write the migration, model, schema and service**

Create `backend/alembic/versions/0048_demo_requests.py`:

```python
"""Lead capture table for the landing demo form and sign-in's request-access form.

The DemoRequest model and POST /demo-requests existed, but no migration ever
created this table, so every submission failed.

Insert-only for the app role: a lead is PII from someone with no workspace, and
no tenant session has any reason to read one back. RLS is forced and the only
policy permits INSERT; there is no SELECT grant, so the handler inserts without
RETURNING (PostgreSQL needs SELECT rights for that).

Branch note (decision D4, 2026-11-29): this revision sits on 0043 on
feat/fashion-client-journey. The admin-console branch owns 0044-0047. Whichever
branch merges second changes its first new revision's down_revision to the
other branch's head.

Revision ID: 0048
Revises: 0043
"""

from alembic import op

revision = "0048"
down_revision = "0043"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """CREATE TABLE demo_requests (
            id uuid PRIMARY KEY,
            name text NOT NULL,
            email text NOT NULL,
            company text NOT NULL,
            industry text NOT NULL,
            tier text,
            message text,
            source text NOT NULL DEFAULT 'landing_demo'
                CHECK (source IN ('landing_demo', 'request_access')),
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now()
        )"""
    )
    op.execute("CREATE INDEX ix_demo_requests_created_at ON demo_requests (created_at DESC)")
    op.execute("ALTER TABLE demo_requests ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE demo_requests FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY demo_requests_insert_only ON demo_requests "
        "FOR INSERT TO sanket_app WITH CHECK (true)"
    )
    op.execute("REVOKE ALL ON demo_requests FROM PUBLIC")
    op.execute("REVOKE ALL ON demo_requests FROM sanket_app")
    op.execute("GRANT INSERT ON demo_requests TO sanket_app")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS demo_requests")
```

Replace `backend/app/models/demo_request.py` with:

```python
from __future__ import annotations

from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDPrimaryKey


class DemoRequest(Base, UUIDPrimaryKey, TimestampMixin):
    """A lead from someone with no workspace (migration 0048). Insert-only for the app."""

    __tablename__ = "demo_requests"

    name: Mapped[str] = mapped_column(String, nullable=False)
    email: Mapped[str] = mapped_column(String, nullable=False)
    company: Mapped[str] = mapped_column(String, nullable=False)
    industry: Mapped[str] = mapped_column(String, nullable=False)
    tier: Mapped[str | None] = mapped_column(String, nullable=True)
    message: Mapped[str | None] = mapped_column(String, nullable=True)
    # 'landing_demo' (the landing page form) or 'request_access' (sign-in).
    source: Mapped[str] = mapped_column(String, nullable=False, default="landing_demo")
```

Replace `backend/app/schemas/demo_request.py` with:

```python
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.models.enums import IndustryCode


class DemoRequestCreate(BaseModel):
    """A lead from someone with no workspace yet.

    `source` defaults to the landing page's form so that page needs no change;
    sign-in's request-access form sends 'request_access'.
    """

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    company: str = Field(min_length=1, max_length=100)
    industry: IndustryCode
    tier: str | None = Field(default=None, max_length=50)
    message: str | None = Field(default=None, max_length=2000)
    source: Literal["landing_demo", "request_access"] = "landing_demo"


class DemoRequestReceived(BaseModel):
    """All an anonymous caller gets back: the lead is never echoed."""

    received: bool = True
```

Create `backend/app/services/leads.py`:

```python
"""Write-only lead storage.

The app role may INSERT into ``demo_requests`` and nothing else (migration
0048), so this never uses RETURNING: PostgreSQL requires SELECT rights for it.
Every value, including the id and both timestamps, is supplied here.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.demo_request import DemoRequest
from app.schemas.demo_request import DemoRequestCreate


async def insert_demo_request(session: AsyncSession, body: DemoRequestCreate) -> uuid.UUID:
    lead_id = uuid.uuid4()
    now = datetime.now(tz=UTC)
    await session.execute(
        insert(DemoRequest.__table__).values(
            id=lead_id,
            name=body.name,
            email=str(body.email),
            company=body.company,
            industry=body.industry.value,
            tier=body.tier or None,
            message=body.message or None,
            source=body.source,
            created_at=now,
            updated_at=now,
        )
    )
    return lead_id
```

The router still imports `DemoRequestOut`. Make it compile now (Task 2 rewrites it): in
`backend/app/routers/demo_request.py` replace the schema import line and the decorator with

```python
from app.schemas.demo_request import DemoRequestCreate, DemoRequestReceived
```

```python
@router.post("", response_model=DemoRequestReceived, status_code=201)
```

and change its final `return new_lead` to `return DemoRequestReceived()`.

- [ ] **Step 4: Run the tests and the migration head check**

Run: `cd backend && uv run pytest tests/test_demo_requests.py -q && uv run alembic heads`
Expected: 3 passed; `alembic heads` prints `0048 (head)` only.

If the second test fails with `permission denied` on the INSERT, SQLAlchemy added
`RETURNING`; check the statement with `echo=True` and keep the Core `insert(...).values(...)`
form with every column supplied.

- [ ] **Step 5: Commit**

```bash
git add -- backend/alembic/versions/0048_demo_requests.py backend/app/services/leads.py backend/tests/test_demo_requests.py
git commit -m "feat(leads): create the demo_requests table, insert-only for the app role

The model and endpoint existed but no migration ever created the table.
Revision 0048 on 0043 (D4).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/alembic/versions/0048_demo_requests.py backend/app/models/demo_request.py backend/app/schemas/demo_request.py backend/app/services/leads.py backend/app/routers/demo_request.py backend/tests/test_demo_requests.py
```

---

### Task 2: A public, limited lead endpoint

**Files:**
- Modify: `backend/app/routers/demo_request.py`
- Modify: `backend/app/middleware/tenant_context.py` (`_PUBLIC_PATHS`)
- Test: `backend/tests/test_demo_requests.py`

**Interfaces:**
- Consumes: `insert_demo_request`, `DemoRequestCreate`, `DemoRequestReceived` (Task 1);
  `is_locked_out`, `record_failure` (`app/core/login_attempt.py`);
  `client_ip_from_request` (`app/middleware/rate_limit.py`).
- Produces: `POST /api/v1/demo-requests` → `201 {"received": true}`; 429 with `Retry-After`.

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/test_demo_requests.py`:

```python
LEAD = {
    "name": "Priya Shah",
    "email": "priya@atelier.example.com",
    "company": "Atelier Kora",
    "industry": "fashion",
    "message": "Weekly buys for 25 styles",
}


def _from(ip: str) -> dict[str, str]:
    # trusted_proxy_count is 1, so a single X-Forwarded-For entry is the client
    # address: each test gets its own counter.
    return {"X-Forwarded-For": ip}


async def test_a_visitor_without_an_account_can_request_access(client, db_session) -> None:
    r = await client.post(
        "/api/v1/demo-requests", json={**LEAD, "source": "request_access"}, headers=_from("203.0.113.10")
    )
    assert r.status_code == 201, r.text
    assert r.json() == {"received": True}
    row = (
        await db_session.execute(
            text(
                "SELECT company, industry, source, tier, message FROM demo_requests "
                "WHERE email = 'priya@atelier.example.com'"
            )
        )
    ).one()
    assert tuple(row) == ("Atelier Kora", "fashion", "request_access", None, "Weekly buys for 25 styles")


async def test_the_landing_page_form_keeps_working_unchanged(client, db_session) -> None:
    landing = {
        "name": "Dev Rao",
        "email": "dev@landing.example.com",
        "company": "Rao Mills",
        "industry": "agrocenter",
        "tier": "growth",
        "message": "",
    }
    r = await client.post("/api/v1/demo-requests", json=landing, headers=_from("203.0.113.11"))
    assert r.status_code == 201, r.text
    row = (
        await db_session.execute(
            text("SELECT source, tier, message FROM demo_requests WHERE email = 'dev@landing.example.com'")
        )
    ).one()
    assert tuple(row) == ("landing_demo", "growth", None)


async def test_an_industry_we_do_not_support_is_refused(client) -> None:
    r = await client.post(
        "/api/v1/demo-requests", json={**LEAD, "industry": "aerospace"}, headers=_from("203.0.113.12")
    )
    assert r.status_code == 422


async def test_one_network_can_send_five_requests_in_fifteen_minutes(client) -> None:
    for n in range(5):
        r = await client.post(
            "/api/v1/demo-requests",
            json={**LEAD, "email": f"burst{n}@leads.example.com"},
            headers=_from("203.0.113.13"),
        )
        assert r.status_code == 201, r.text
    sixth = await client.post(
        "/api/v1/demo-requests",
        json={**LEAD, "email": "burst5@leads.example.com"},
        headers=_from("203.0.113.13"),
    )
    assert sixth.status_code == 429
    assert int(sixth.headers["Retry-After"]) > 0
    assert sixth.json()["detail"] == "Too many requests from this network. Try again in a few minutes."


async def test_the_lead_email_never_reaches_the_log(client, monkeypatch) -> None:
    import app.routers.demo_request as module

    lines: list[tuple[str, dict]] = []

    class Recorder:
        def info(self, event: str, **kw) -> None:
            lines.append((event, kw))

        warning = error = info

    monkeypatch.setattr(module, "log", Recorder())
    r = await client.post(
        "/api/v1/demo-requests",
        json={**LEAD, "email": "quiet@leads.example.com"},
        headers=_from("203.0.113.14"),
    )
    assert r.status_code == 201, r.text
    assert [event for event, _ in lines] == ["demo_request.created"]
    assert "quiet@leads.example.com" not in repr(lines)
    assert lines[0][1]["source"] == "landing_demo"
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd backend && uv run pytest tests/test_demo_requests.py -q`
Expected: the five new tests FAIL with `401` (path not public); the 422 test may also see 401.

- [ ] **Step 3: Make the path public and rewrite the handler**

In `backend/app/middleware/tenant_context.py`, inside `_PUBLIC_PATHS`, after the
`"/api/v1/auth/sandbox-session",` entry add:

```python
        # Lead capture (the landing demo form and sign-in's request-access
        # form): the sender has no account. Limited per network in the handler.
        "/api/v1/demo-requests",
```

Replace `backend/app/routers/demo_request.py` with:

```python
"""Lead capture for people who have no workspace yet.

Two forms post here: the landing page's demo form (``source=landing_demo``, the
default, so that page needs no change) and sign-in's request-access form
(``source=request_access``). Public by design, so it is limited per network,
and it answers with an acknowledgement only.
"""

from __future__ import annotations

import structlog
from fastapi import APIRouter, HTTPException, Request

from app.config import get_settings
from app.core.login_attempt import is_locked_out, record_failure
from app.middleware.rate_limit import client_ip_from_request
from app.schemas.demo_request import DemoRequestCreate, DemoRequestReceived
from app.services.leads import insert_demo_request

log = structlog.get_logger(__name__)
router = APIRouter(prefix="/demo-requests", tags=["demo-requests"])

# Accepted requests per network per login_attempt.WINDOW_SECONDS (15 minutes).
LEADS_PER_WINDOW = 5


@router.post("", response_model=DemoRequestReceived, status_code=201)
async def create_demo_request(body: DemoRequestCreate, request: Request) -> DemoRequestReceived:
    redis_client = getattr(request.app.state, "redis", None)
    ip = client_ip_from_request(request, get_settings().trusted_proxy_count) or "unknown"
    key = f"demo_request:ip:{ip}"
    locked, retry_after = await is_locked_out(key, redis_client, max_attempts=LEADS_PER_WINDOW)
    if locked:
        raise HTTPException(
            status_code=429,
            detail="Too many requests from this network. Try again in a few minutes.",
            headers={"Retry-After": str(retry_after)},
        )

    async with request.app.state.db.session() as session:
        lead_id = await insert_demo_request(session, body)
    # login_attempt's failure counter doubles as a plain per-network tally.
    await record_failure(key, redis_client)

    # The id and the form are enough to find the row; the address stays out of logs.
    log.info("demo_request.created", lead_id=str(lead_id), source=body.source)
    return DemoRequestReceived()
```

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_demo_requests.py -q`
Expected: 8 passed.

- [ ] **Step 5: Commit**

```bash
git commit -m "fix(leads): the demo-request endpoint works for visitors and is limited

Public path, 5 requests per network per 15 minutes, an acknowledgement-only
answer, and no email address in the log.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/routers/demo_request.py backend/app/middleware/tenant_context.py backend/tests/test_demo_requests.py
```

---

### Task 3: Invite preview and one attempt gate for preview and accept

**Files:**
- Modify: `backend/app/schemas/auth.py`
- Modify: `backend/app/routers/auth.py`
- Modify: `backend/app/middleware/tenant_context.py`
- Test: `backend/tests/test_accept_invite.py`

**Interfaces:**
- Produces: `POST /api/v1/auth/invite-preview` body `{"token": str}` → `InvitePreview`
  `{workspace_name, industry, industry_label, role, email, invited_by_name, expires_at}`;
  404 `{"detail": "Invite not found"}`; 429 `{"detail": "Too many attempts. Try again later."}`.
- Consumes: `is_locked_out`, `record_failure`, `IP_MAX_ATTEMPTS` (already imported in
  `auth.py`); `INDUSTRY_REGISTRY` (`app/services/industry_context.py`).

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/test_accept_invite.py`:

```python
def _from(ip: str) -> dict[str, str]:
    """Each test its own network, so the shared invite counter never leaks across tests."""
    return {"X-Forwarded-For": ip}


async def test_preview_shows_the_workspace_before_anyone_sets_a_password(client: AsyncClient) -> None:
    owner = await _owner_token(client, "invite-preview", "fashion")
    raw = await _invite(client, owner, "preview@invite.example.com", "analyst")

    r = await client.post("/api/v1/auth/invite-preview", json={"token": raw}, headers=_from("198.51.100.10"))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["workspace_name"] == "Invite-preview"
    assert body["industry"] == "fashion"
    assert body["industry_label"] == "Apparel & Fashion"
    assert body["role"] == "analyst"
    assert body["email"] == "preview@invite.example.com"
    assert body["invited_by_name"] == "invite-preview Owner"
    assert body["expires_at"]


async def test_preview_does_not_use_up_the_invite(client: AsyncClient) -> None:
    owner = await _owner_token(client, "invite-preview-keep", "fashion")
    raw = await _invite(client, owner, "keep@invite.example.com", "viewer")
    await client.post("/api/v1/auth/invite-preview", json={"token": raw}, headers=_from("198.51.100.11"))
    joined = await client.post(
        "/api/v1/auth/accept-invite",
        json={"token": raw, "name": "Keep", "password": "An0therSecret!"},
        headers=_from("198.51.100.11"),
    )
    assert joined.status_code == 201, joined.text


async def test_every_bad_link_gets_the_same_answer(client: AsyncClient, db_session: AsyncSession) -> None:
    ip = _from("198.51.100.12")
    owner = await _owner_token(client, "invite-same", "fashion")
    auth = {"Authorization": f"Bearer {owner}"}

    used = await _invite(client, owner, "used@invite.example.com", "viewer")
    await client.post(
        "/api/v1/auth/accept-invite",
        json={"token": used, "name": "Used", "password": "An0therSecret!"},
        headers=ip,
    )
    expired = await _invite(client, owner, "late@invite.example.com", "viewer")
    await db_session.execute(
        text("UPDATE invites SET expires_at = now() - interval '1 day' WHERE email = 'late@invite.example.com'")
    )
    created = await client.post(
        "/api/v1/invites", json={"email": "gone@invite.example.com", "role": "viewer"}, headers=auth
    )
    revoked = created.json()["invite_url"].split("token=")[1]
    await client.delete(f"/api/v1/invites/{created.json()['id']}", headers=auth)
    owner2 = await _owner_token(client, "invite-suspended", "fashion")
    suspended = await _invite(client, owner2, "paused@invite.example.com", "viewer")
    await db_session.execute(text("UPDATE tenants SET status = 'suspended' WHERE slug = 'invite-suspended'"))
    await db_session.commit()

    answers = []
    for token in ("never-issued-token-0000000000", used, expired, revoked, suspended):
        r = await client.post("/api/v1/auth/invite-preview", json={"token": token}, headers=ip)
        answers.append((r.status_code, r.json()))
    assert answers == [(404, {"detail": "Invite not found"})] * 5


async def test_bad_links_from_one_network_share_one_limit(client: AsyncClient) -> None:
    ip = _from("198.51.100.13")
    for n in range(13):
        r = await client.post(
            "/api/v1/auth/invite-preview", json={"token": f"guess-preview-{n:020d}"}, headers=ip
        )
        assert r.status_code == 404
    for n in range(12):
        r = await client.post(
            "/api/v1/auth/accept-invite",
            json={"token": f"guess-accept-{n:021d}", "name": "Guess", "password": "An0therSecret!"},
            headers=ip,
        )
        assert r.status_code == 404

    preview = await client.post(
        "/api/v1/auth/invite-preview", json={"token": "guess-preview-final-000000"}, headers=ip
    )
    accept = await client.post(
        "/api/v1/auth/accept-invite",
        json={"token": "guess-accept-final-0000000", "name": "Guess", "password": "An0therSecret!"},
        headers=ip,
    )
    assert (preview.status_code, accept.status_code) == (429, 429)
    assert int(preview.headers["Retry-After"]) > 0
    assert preview.json()["detail"] == "Too many attempts. Try again later."

    other = await client.post(
        "/api/v1/auth/invite-preview", json={"token": "guess-preview-final-000000"}, headers=_from("198.51.100.14")
    )
    assert other.status_code == 404, "another network is not affected"


async def test_a_full_workspace_is_not_counted_as_a_guess(client: AsyncClient, db_session: AsyncSession) -> None:
    ip = _from("198.51.100.15")
    owner = await _owner_token(client, "invite-full", "fashion")
    raw = await _invite(client, owner, "full@invite.example.com", "viewer")
    await db_session.execute(text("UPDATE tenants SET max_users = 1 WHERE slug = 'invite-full'"))
    await db_session.commit()

    for _ in range(26):
        r = await client.post(
            "/api/v1/auth/accept-invite",
            json={"token": raw, "name": "No Seat", "password": "An0therSecret!"},
            headers=ip,
        )
        assert r.status_code == 409, r.text
    still = await client.post("/api/v1/auth/invite-preview", json={"token": raw}, headers=ip)
    assert still.status_code == 200, still.text
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd backend && uv run pytest tests/test_accept_invite.py -q`
Expected: the preview tests FAIL with 401 (not public) and the shared-limit test fails
because accept never answers 429. Existing tests still pass.

- [ ] **Step 3: Add the schemas, the gate, the endpoint and the counting**

In `backend/app/schemas/auth.py` add `from datetime import datetime` to the imports and,
after `AcceptInviteResponse`, add:

```python
class InvitePreviewRequest(BaseModel):
    """Look at an invitation before redeeming it. Same token rules as accepting."""

    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=16, max_length=256)


class InvitePreview(BaseModel):
    """What the invitee is about to join.

    Nothing here goes beyond what redeeming the same link already returns to
    whoever holds it.
    """

    workspace_name: str
    industry: IndustryCode
    industry_label: str
    role: str
    email: str
    invited_by_name: str | None
    expires_at: datetime
```

In `backend/app/routers/auth.py`:

1. Add `InvitePreview` and `InvitePreviewRequest` to the `from app.schemas.auth import (...)`
   list, and add `from app.services.industry_context import INDUSTRY_REGISTRY`.
2. After `_client_ip`, add:

```python
def _redis(request: Request):
    return getattr(request.app.state, "redis", None)


async def _invite_gate(request: Request) -> str:
    """Per-network gate shared by invite preview and redemption.

    Both endpoints give one 404 for every bad link, so a guesser learns nothing
    from either; this caps how many guesses a network gets across both, at the
    sign-in IP threshold. Returns the counter key so the caller can record a miss.
    """
    key = f"invite_attempt:ip:{_client_ip(request) or 'unknown'}"
    locked, retry_after = await is_locked_out(key, _redis(request), max_attempts=IP_MAX_ATTEMPTS)
    if locked:
        raise HTTPException(
            status_code=429,
            detail="Too many attempts. Try again later.",
            headers={"Retry-After": str(retry_after)},
        )
    return key
```

3. Before `@router.post("/accept-invite", ...)`, add:

```python
@router.post("/invite-preview", response_model=InvitePreview)
async def invite_preview(body: InvitePreviewRequest, request: Request) -> InvitePreview:
    """Show who is inviting whom to what, before a password is chosen.

    Resolves exactly as redemption does and fails the same way for unknown,
    used, revoked and expired links and for a suspended workspace. Reads only;
    the invite stays pending.
    """
    attempt_key = await _invite_gate(request)
    token_hash = hashlib.sha256(body.token.encode("utf-8")).hexdigest()

    db = request.app.state.db
    resolved_tenant = await db.lookup_tenant("invite", token_hash)
    async with db.session(str(resolved_tenant) if resolved_tenant else None) as db_session:
        invite = await db_session.scalar(
            select(Invite).where(
                Invite.token_hash == token_hash,
                Invite.status == InviteStatus.pending,
            )
        )
        tenant_row = await db_session.get(Tenant, invite.tenant_id) if invite is not None else None
        if (
            invite is None
            or invite.expires_at <= datetime.now(tz=UTC)
            or tenant_row is None
            or tenant_row.status == TenantStatus.suspended
        ):
            await record_failure(attempt_key, _redis(request))
            raise NotFoundError("Invite")

        inviter = await db_session.get(User, invite.invited_by) if invite.invited_by else None
        context = INDUSTRY_REGISTRY.get(tenant_row.industry.value)
        return InvitePreview(
            workspace_name=tenant_row.display_name,
            industry=tenant_row.industry,
            industry_label=context.display_name if context else tenant_row.industry.value,
            role=invite.role.value,
            email=invite.email,
            invited_by_name=inviter.full_name if inviter else None,
            expires_at=invite.expires_at,
        )
```

4. In `accept_invite`, make the first line of the body
   `attempt_key = await _invite_gate(request)` (before `token_hash = ...`), and add
   `await record_failure(attempt_key, _redis(request))` immediately before each of the two
   `raise NotFoundError("Invite")` lines. Do not count the `ConflictError` branches.

In `backend/app/middleware/tenant_context.py`, after the `"/api/v1/auth/accept-invite",`
entry add:

```python
        # Invite preview: shows the invitee which workspace they are joining
        # before they choose a password. Same token, same single 404, and the
        # same per-network attempt gate as redemption.
        "/api/v1/auth/invite-preview",
```

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_accept_invite.py tests/test_rls_isolation.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(invites): preview an invite before joining; one attempt gate for preview and accept

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/schemas/auth.py backend/app/routers/auth.py backend/app/middleware/tenant_context.py backend/tests/test_accept_invite.py
```

---

### Task 4: Free trial in the subscription manager

**Files:**
- Modify: `backend/app/services/billing/subscription_manager.py`
- Modify: `backend/app/services/billing/__init__.py`
- Test: `backend/tests/test_free_trial.py` (new)

**Interfaces:**
- Produces (module `app.services.billing.subscription_manager`):
  - `FREE_TRIAL_PLAN_ID = "growth_monthly"`
  - `is_free_trial(sub: Subscription | None) -> bool`
  - `async current_subscription(session: AsyncSession, tenant_id: uuid.UUID) -> Subscription | None`
  - `SubscriptionManager.start_trial(session, *, tenant_id) -> Subscription` (raises
    `TrialAlreadyUsedError`, `BillingNotConfiguredError`)

- [ ] **Step 1: Write the failing tests**

Create `backend/tests/test_free_trial.py`:

```python
"""A free trial that needs no card, and turns into a paid plan cleanly.

Decisions D1-D3 in docs/superpowers/specs/2026-11-28-first-run-access-trial-design.md:
the trial never calls Razorpay; paying during it bills at checkout and ends it;
paid plans never carry a Razorpay trial. These run on real PostgreSQL because
the property that matters (never two live subscriptions) is the partial unique
index from migration 0017.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock

import pytest
from sqlalchemy import text

from app.models.billing import Subscription, SubscriptionStatus
from app.services.billing.razorpay_client import (
    RazorpayClient,
    RazorpayPaymentResult,
    RazorpaySubscriptionResult,
)
from app.services.billing.subscription_manager import (
    FREE_TRIAL_PLAN_ID,
    SubscriptionManager,
    TrialAlreadyUsedError,
    current_subscription,
    is_free_trial,
)

pytestmark = pytest.mark.asyncio


def _provider() -> MagicMock:
    """Razorpay stand-in: records calls, never reaches the network."""
    provider = MagicMock(spec=RazorpayClient)

    async def _create(**_: object) -> RazorpaySubscriptionResult:
        return RazorpaySubscriptionResult(
            subscription_id=f"sub_{uuid.uuid4().hex[:14]}",
            status="created",
            current_period_start=None,
            current_period_end=None,
            short_url="https://rzp.io/i/test",
        )

    provider.create_subscription = AsyncMock(side_effect=_create)
    provider.verify_payment_signature = MagicMock(return_value=True)
    provider.fetch_payment = AsyncMock()
    return provider


async def _rows(db_session, tenant_id) -> list[tuple]:
    result = await db_session.execute(
        text(
            "SELECT razorpay_subscription_id, status::text FROM subscriptions "
            "WHERE tenant_id = :t ORDER BY created_at"
        ),
        {"t": str(tenant_id)},
    )
    return [tuple(r) for r in result.all()]


def _pending(tenant_id, plan_id: str = "scale_monthly") -> Subscription:
    now = datetime.now(tz=UTC)
    return Subscription(
        tenant_id=tenant_id,
        plan_id=plan_id,
        status=SubscriptionStatus.incomplete,
        razorpay_subscription_id=f"sub_{uuid.uuid4().hex[:14]}",
        current_period_start=now,
        current_period_end=now + timedelta(days=30),
    )


async def test_the_free_trial_needs_no_card_and_no_payment_provider(db_session, make_tenant) -> None:
    tenant = await make_tenant()
    provider = _provider()
    sub = await SubscriptionManager(provider).start_trial(db_session, tenant_id=tenant)
    await db_session.commit()

    assert sub.plan_id == FREE_TRIAL_PLAN_ID == "growth_monthly"
    assert sub.status is SubscriptionStatus.trialing
    assert sub.razorpay_subscription_id is None
    assert sub.current_period_end - sub.current_period_start == timedelta(days=14)
    assert is_free_trial(sub)
    provider.create_subscription.assert_not_awaited()


async def test_a_workspace_gets_one_free_trial_ever(db_session, make_tenant) -> None:
    tenant = await make_tenant()
    mgr = SubscriptionManager(_provider())
    await mgr.start_trial(db_session, tenant_id=tenant)
    await db_session.commit()
    with pytest.raises(TrialAlreadyUsedError):
        await mgr.start_trial(db_session, tenant_id=tenant)
    await db_session.rollback()


async def test_an_abandoned_checkout_does_not_hide_a_running_trial(db_session, make_tenant) -> None:
    tenant = await make_tenant()
    trial = await SubscriptionManager(_provider()).start_trial(db_session, tenant_id=tenant)
    await db_session.commit()
    db_session.add(_pending(tenant))
    await db_session.commit()

    assert (await current_subscription(db_session, tenant)).id == trial.id


async def test_after_the_trial_ends_the_newest_row_is_current(db_session, make_tenant) -> None:
    tenant = await make_tenant()
    await SubscriptionManager(_provider()).start_trial(db_session, tenant_id=tenant)
    await db_session.execute(
        text("UPDATE subscriptions SET current_period_end = now() - interval '1 day' WHERE tenant_id = :t"),
        {"t": str(tenant)},
    )
    await db_session.commit()
    pending = _pending(tenant)
    db_session.add(pending)
    await db_session.commit()

    assert (await current_subscription(db_session, tenant)).id == pending.id


async def test_a_workspace_without_any_subscription_has_none(db_session, make_tenant) -> None:
    assert await current_subscription(db_session, await make_tenant()) is None
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd backend && uv run pytest tests/test_free_trial.py -q`
Expected: collection error — `ImportError: cannot import name 'FREE_TRIAL_PLAN_ID'`.

- [ ] **Step 3: Implement**

In `backend/app/services/billing/subscription_manager.py`:

1. Change the datetime import to `from datetime import UTC, datetime, timedelta` and add
   `from app.core.entitlement import ENTITLED_STATUSES`.
2. After `LIVE_STATUSES`, add:

```python
# The plan a free trial runs on. Its `trial_days` (14, set by 0017) is the trial length.
FREE_TRIAL_PLAN_ID = "growth_monthly"


def is_free_trial(sub: Subscription | None) -> bool:
    """A trial SANKET granted without a card: trialing with no Razorpay subscription.

    The one definition. Starting a paid plan, activation and the billing API all
    ask this rather than writing their own variant.
    """
    return (
        sub is not None
        and sub.status == SubscriptionStatus.trialing
        and sub.razorpay_subscription_id is None
    )


async def current_subscription(session: AsyncSession, tenant_id: uuid.UUID) -> Subscription | None:
    """The subscription the workspace is on right now.

    The row granting access wins; otherwise the newest. Newest-only let an
    abandoned checkout (an `incomplete` row created after a trial) hide a trial
    that still granted access, and the paywall locked a workspace the server
    still entitled.
    """
    now = datetime.now(tz=UTC)
    granting = await session.scalar(
        select(Subscription)
        .where(
            Subscription.tenant_id == tenant_id,
            Subscription.status.in_(ENTITLED_STATUSES),
            Subscription.current_period_end > now,
        )
        .order_by(Subscription.current_period_end.desc())
        .limit(1)
    )
    if granting is not None:
        return granting
    return await session.scalar(
        select(Subscription)
        .where(Subscription.tenant_id == tenant_id)
        .order_by(Subscription.created_at.desc())
        .limit(1)
    )
```

3. Add this method to `SubscriptionManager`, before `start_subscription`:

```python
    async def start_trial(self, session: AsyncSession, *, tenant_id: uuid.UUID) -> Subscription:
        """Grant the workspace's one free trial. No card, no Razorpay (D1).

        Length comes from the plan, eligibility from history: any earlier
        subscription row, even an abandoned checkout, uses the trial up.
        """
        plan = await session.get(Plan, FREE_TRIAL_PLAN_ID)
        if plan is None or plan.trial_days <= 0:
            raise BillingNotConfiguredError(
                f"Free-trial plan '{FREE_TRIAL_PLAN_ID}' is missing or has no trial days."
            )
        if not await self._trial_available(session, tenant_id):
            raise TrialAlreadyUsedError("This workspace has already used its free trial.")

        now = datetime.now(tz=UTC)
        sub = Subscription(
            tenant_id=tenant_id,
            plan_id=plan.id,
            status=SubscriptionStatus.trialing,
            current_period_start=now,
            current_period_end=now + timedelta(days=plan.trial_days),
            cancel_at_period_end=False,
            subscription_metadata={"kind": "free_trial"},
        )
        session.add(sub)
        await session.flush()
        log.info("billing.trial.started", tenant=str(tenant_id), plan=plan.id, days=plan.trial_days)
        self._queue_notify(tenant_id, sub)
        return sub
```

In `backend/app/services/billing/__init__.py`, import and export
`FREE_TRIAL_PLAN_ID`, `current_subscription` and `is_free_trial` alongside the existing names
(add them to both the import list and `__all__`).

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_free_trial.py tests/test_billing.py tests/test_entitlement.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add -- backend/tests/test_free_trial.py
git commit -m "feat(billing): a free trial without a card, and the subscription that is current

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/billing/subscription_manager.py backend/app/services/billing/__init__.py backend/tests/test_free_trial.py
```

---

### Task 5: Paid plans beside a free trial, and no Razorpay trials (D3)

**Files:**
- Modify: `backend/app/services/billing/subscription_manager.py` (`start_subscription`)
- Test: `backend/tests/test_billing.py`

**Interfaces:**
- Consumes: `is_free_trial` (Task 4).
- Produces: `start_subscription` creates the Razorpay subscription with `trial_days=0` and is
  not blocked by a free trial.

- [ ] **Step 1: Change and add the unit tests**

In `backend/tests/test_billing.py`:

1. Add `from datetime import UTC, datetime, timedelta` is already imported; make sure
   `RazorpaySubscriptionResult` is in the `razorpay_client` import (it is).
2. Replace the whole `test_trial_length_comes_from_plan_not_caller` function with:

```python
@pytest.mark.asyncio
async def test_subscribing_never_grants_a_trial():
    """D3: the free trial (start_trial) is the only trial a workspace gets.

    `trial_days` stays out of the signature: it was once caller-supplied, which
    let a crafted request mint 60-day trials.
    """
    import inspect

    params = inspect.signature(SubscriptionManager.start_subscription).parameters
    assert "trial_days" not in params, "trial_days must not be caller-supplied"

    tenant_id = uuid.uuid4()
    plan = _plan(price=0, rzp_id=None, trial_days=14)
    session = _mock_session(plan=plan, tenant=_tenant(tenant_id), prior_sub_id=None)

    sub = await SubscriptionManager(FakeRazorpayClient()).start_subscription(
        session,
        tenant_id=tenant_id,
        plan_id="growth_monthly",
        billing_email="new@example.com",
    )

    assert sub.status is SubscriptionStatus.incomplete
```

3. Append:

```python
def _created(sub_id: str) -> RazorpaySubscriptionResult:
    return RazorpaySubscriptionResult(
        subscription_id=sub_id,
        status="created",
        current_period_start=None,
        current_period_end=None,
        short_url="https://rzp.io/i/test",
    )


@pytest.mark.asyncio
async def test_a_first_purchase_bills_at_checkout():
    """D3: no Razorpay future start, even for a workspace that never had a trial."""
    tenant_id = uuid.uuid4()
    plan = _plan(price=499500, rzp_id="plan_test_first", trial_days=14)
    session = _mock_session(plan=plan, tenant=_tenant(tenant_id), prior_sub_id=None)
    provider = MagicMock(spec=RazorpayClient)
    provider.create_subscription = AsyncMock(return_value=_created("sub_first_1"))

    await SubscriptionManager(provider).start_subscription(
        session, tenant_id=tenant_id, plan_id="growth_monthly", billing_email="first@example.com"
    )

    provider.create_subscription.assert_awaited_once_with(
        plan_id="plan_test_first", trial_days=0, billing_interval="month"
    )


@pytest.mark.asyncio
async def test_a_free_trial_does_not_block_buying_a_plan():
    tenant_id = uuid.uuid4()
    now = datetime.now(tz=UTC)
    trial = Subscription(
        tenant_id=tenant_id,
        plan_id="growth_monthly",
        status=SubscriptionStatus.trialing,
        razorpay_subscription_id=None,
        current_period_start=now,
        current_period_end=now + timedelta(days=9),
    )
    plan = _plan(price=499500, rzp_id="plan_rzp_growth")
    session = _mock_session(plan=plan, tenant=_tenant(tenant_id), live_sub=trial, prior_sub_id=uuid.uuid4())
    provider = MagicMock(spec=RazorpayClient)
    provider.create_subscription = AsyncMock(return_value=_created("sub_after_trial"))

    sub = await SubscriptionManager(provider).start_subscription(
        session, tenant_id=tenant_id, plan_id="growth_monthly", billing_email="owner@example.com"
    )

    assert sub is not trial
    assert sub.razorpay_subscription_id == "sub_after_trial"
    assert sub.status is SubscriptionStatus.incomplete
    assert trial.status is SubscriptionStatus.trialing, "the trial keeps running until the plan activates"
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd backend && uv run pytest tests/test_billing.py -q`
Expected: `test_subscribing_never_grants_a_trial` FAILS (status is `trialing`),
`test_a_first_purchase_bills_at_checkout` FAILS (`trial_days=14`),
`test_a_free_trial_does_not_block_buying_a_plan` FAILS (`sub is trial`).

- [ ] **Step 3: Implement**

In `start_subscription`:

1. Change `if existing is not None:` to `if existing is not None and not is_free_trial(existing):`
   and add this comment immediately after that block:

```python
        # A free trial is not in the way. The paid subscription is created
        # beside it, as `incomplete`, which 0017's live index ignores, and the
        # trial keeps running until this one activates: _retire_free_trial
        # ends it then. Abandoning checkout costs the workspace nothing.
```

2. Delete the whole "Trial eligibility" block (the comment and the `trial_days = ...` line).
3. In the Razorpay branch pass `trial_days=0` and put this comment above the call:

```python
            # D3: a paid plan bills at checkout. The free trial is the only
            # trial; a Razorpay future start would also need a token
            # authorisation that verify_and_activate rejects as underpayment.
```

4. Replace the whole `else:` branch with:

```python
        else:
            # Reached only by zero-cost, custom-billed plans invoiced out of band.
            # Entitlement is granted by whoever closes the contract, so the row
            # stays `incomplete` (SubscriptionGate only opens for active or
            # trialing) until someone activates it deliberately.
            now = datetime.now(tz=UTC)
            sub = Subscription(
                tenant_id=tenant_id,
                plan_id=plan_id,
                status=SubscriptionStatus.incomplete,
                current_period_start=now,
                current_period_end=now + timedelta(days=365 if plan.billing_interval == "year" else 30),
            )
```

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_billing.py tests/test_free_trial.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(billing): buy a plan during or after the free trial; paid plans carry no trial

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/billing/subscription_manager.py backend/tests/test_billing.py
```

---

### Task 6: Activation ends the free trial in the same transaction

**Files:**
- Modify: `backend/app/services/billing/subscription_manager.py`
  (`_retire_free_trial`, `verify_and_activate`, `handle_razorpay_event`)
- Test: `backend/tests/test_free_trial.py`

**Interfaces:**
- Produces: `SubscriptionManager._retire_free_trial(session, *, tenant_id, replaced_by) -> None`.

- [ ] **Step 1: Write the failing tests**

Add `import pytest_asyncio` to the import block at the top of `backend/tests/test_free_trial.py`,
then append:

```python
@pytest_asyncio.fixture
async def growth_on_razorpay(db_session):
    """Growth sold through Razorpay for the test; the seeded row has no plan id."""
    await db_session.execute(
        text("UPDATE plans SET razorpay_plan_id = 'plan_test_growth' WHERE id = 'growth_monthly'")
    )
    await db_session.commit()
    yield
    await db_session.rollback()
    await db_session.execute(text("UPDATE plans SET razorpay_plan_id = NULL WHERE id = 'growth_monthly'"))
    await db_session.commit()


async def _trial_then_checkout(db_session, tenant, provider):
    mgr = SubscriptionManager(provider)
    trial = await mgr.start_trial(db_session, tenant_id=tenant)
    await db_session.commit()
    paid = await mgr.start_subscription(
        db_session, tenant_id=tenant, plan_id="growth_monthly", billing_email="owner@example.com"
    )
    await db_session.commit()
    return mgr, trial, paid


def _captured(payment_id: str, sub_id: str) -> RazorpayPaymentResult:
    return RazorpayPaymentResult(
        payment_id=payment_id, status="captured", amount=499500, currency="INR", subscription_id=sub_id
    )


async def test_paying_during_the_trial_ends_it_in_the_same_transaction(
    db_session, make_tenant, growth_on_razorpay
) -> None:
    tenant = await make_tenant()
    provider = _provider()
    mgr, trial, paid = await _trial_then_checkout(db_session, tenant, provider)
    assert await _rows(db_session, tenant) == [
        (None, "trialing"),
        (paid.razorpay_subscription_id, "incomplete"),
    ]

    provider.fetch_payment.return_value = _captured("pay_trial_1", paid.razorpay_subscription_id)
    await mgr.verify_and_activate(
        db_session,
        tenant_id=tenant,
        subscription_id=paid.razorpay_subscription_id,
        payment_id="pay_trial_1",
        signature="signed",
    )
    await db_session.commit()  # two live rows would violate 0017's index here

    assert await _rows(db_session, tenant) == [
        (None, "cancelled"),
        (paid.razorpay_subscription_id, "active"),
    ]
    await db_session.refresh(trial)
    assert trial.subscription_metadata["replaced_by"] == str(paid.id)
    assert trial.cancelled_at is not None


async def test_the_razorpay_webhook_also_ends_the_trial(db_session, make_tenant, growth_on_razorpay) -> None:
    tenant = await make_tenant()
    mgr, _trial, paid = await _trial_then_checkout(db_session, tenant, _provider())
    authenticated = {
        "event": "subscription.authenticated",
        "created_at": 1_800_000_000,
        "payload": {"subscription": {"entity": {"id": paid.razorpay_subscription_id, "status": "authenticated"}}},
    }
    await mgr.handle_razorpay_event(db_session, authenticated)
    await db_session.commit()
    assert await _rows(db_session, tenant) == [
        (None, "cancelled"),
        (paid.razorpay_subscription_id, "trialing"),
    ]

    activated = {
        "event": "subscription.activated",
        "created_at": 1_800_000_100,
        "payload": {"subscription": {"entity": {"id": paid.razorpay_subscription_id, "status": "active"}}},
    }
    await mgr.handle_razorpay_event(db_session, activated)
    await db_session.commit()
    assert await _rows(db_session, tenant) == [
        (None, "cancelled"),
        (paid.razorpay_subscription_id, "active"),
    ]


async def test_an_expired_trial_can_still_become_a_paid_plan(db_session, make_tenant, growth_on_razorpay) -> None:
    tenant = await make_tenant()
    provider = _provider()
    mgr = SubscriptionManager(provider)
    await mgr.start_trial(db_session, tenant_id=tenant)
    await db_session.execute(
        text("UPDATE subscriptions SET current_period_end = now() - interval '1 day' WHERE tenant_id = :t"),
        {"t": str(tenant)},
    )
    await db_session.commit()

    paid = await mgr.start_subscription(
        db_session, tenant_id=tenant, plan_id="growth_monthly", billing_email="owner@example.com"
    )
    await db_session.commit()
    provider.fetch_payment.return_value = _captured("pay_late_1", paid.razorpay_subscription_id)
    await mgr.verify_and_activate(
        db_session,
        tenant_id=tenant,
        subscription_id=paid.razorpay_subscription_id,
        payment_id="pay_late_1",
        signature="signed",
    )
    await db_session.commit()

    assert await _rows(db_session, tenant) == [
        (None, "cancelled"),
        (paid.razorpay_subscription_id, "active"),
    ]
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd backend && uv run pytest tests/test_free_trial.py -q`
Expected: the three new tests FAIL with `IntegrityError ... uq_subscriptions_one_live_per_tenant`
at commit.

- [ ] **Step 3: Implement**

Add to `SubscriptionManager` (after `cancel`):

```python
    async def _retire_free_trial(
        self, session: AsyncSession, *, tenant_id: uuid.UUID, replaced_by: Subscription
    ) -> None:
        """End the workspace's free trial because a paid subscription is going live.

        Flushed before the caller sets the paid row's status, inside the same
        transaction: the trial leaves 0017's live set before the paid row
        enters it, so the one-live index never sees two rows.
        """
        trials = await session.scalars(
            select(Subscription)
            .where(
                Subscription.tenant_id == tenant_id,
                Subscription.status == SubscriptionStatus.trialing,
                Subscription.razorpay_subscription_id.is_(None),
                Subscription.id != replaced_by.id,
            )
            .with_for_update()
        )
        now = datetime.now(tz=UTC)
        retired = 0
        for trial in trials:
            trial.status = SubscriptionStatus.cancelled
            trial.cancelled_at = now
            trial.subscription_metadata = {
                **(trial.subscription_metadata or {}),
                "ended_by": "paid_subscription",
                "replaced_by": str(replaced_by.id),
            }
            retired += 1
        if retired:
            await session.flush()
            log.info("billing.trial.replaced", tenant=str(tenant_id), by=str(replaced_by.id))
```

In `verify_and_activate`, immediately before `sub.status = SubscriptionStatus.active`, add:

```python
        await self._retire_free_trial(session, tenant_id=tenant_id, replaced_by=sub)
```

In `handle_razorpay_event`, replace everything from `rzp_status = sub_entity.get("status")`
down to (and including) the termination block that sets `cancelled_at` with:

```python
        # Resolve the new status into a local first: the retirement query below
        # autoflushes, and the paid row must not reach a live status in the
        # database before the free trial has left it.
        rzp_status = sub_entity.get("status")
        new_status = row.status
        if rzp_status:
            new_status = _map_status(rzp_status, row.status)
        elif etype in ("subscription.authenticated", "subscription.activated"):
            new_status = SubscriptionStatus.active
        elif etype in ("subscription.charged", "payment.captured"):
            # Only a captured payment of at least the plan price activates.
            if await self._payment_covers_plan(session, row, payment_entity):
                new_status = SubscriptionStatus.active
            else:
                log.warning(
                    "billing.razorpay.charge_did_not_cover_plan",
                    sub=sub_id,
                    event_type=etype,
                    amount=payment_entity.get("amount"),
                )
        elif etype == "payment.failed":
            new_status = SubscriptionStatus.past_due

        # Termination is the one case where the event type outranks the entity.
        # Razorpay can deliver `subscription.cancelled` while the embedded
        # entity still reads `active` (the cancellation takes effect at cycle
        # end), and letting the entity win there would leave a cancelled
        # subscription looking live.
        terminated = etype in ("subscription.cancelled", "subscription.completed", "subscription.expired")
        if terminated:
            new_status = SubscriptionStatus.cancelled

        if new_status in LIVE_STATUSES:
            await self._retire_free_trial(session, tenant_id=row.tenant_id, replaced_by=row)
        row.status = new_status
        if terminated and row.cancelled_at is None:
            row.cancelled_at = datetime.now(tz=UTC)
```

Keep the lines before (`cps`/`cpe` handling, the ordering guard) and after (the
`last_event_ts` metadata write, `_queue_notify`, the final log line) unchanged.

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_free_trial.py tests/test_billing.py -q`
Expected: all pass (the mocked webhook and verify unit tests in `test_billing.py` still pass:
`await session.scalars(...)` on an `AsyncMock` iterates as empty).

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(billing): activating a paid plan ends the free trial in the same transaction

Covers verify_and_activate and the Razorpay webhook; an expired trial converts.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/billing/subscription_manager.py backend/tests/test_free_trial.py
```

---

### Task 7: Billing endpoints — start the trial, read the current subscription

**Files:**
- Modify: `backend/app/routers/billing.py`
- Test: `backend/tests/test_free_trial.py`

**Interfaces:**
- Produces: `POST /api/v1/billing/trial` (owner/admin) → 201 summary; `GET
  /api/v1/billing/subscription` → summary with `is_free_trial` and
  `razorpay_subscription_id`, from `current_subscription`; `GET /api/v1/billing/usage` uses
  the same row.
- Summary shape (used by the frontend in Task 8):
  `{id, plan_id, status, current_period_start, current_period_end, cancel_at_period_end,
  razorpay_subscription_id, is_free_trial}`.

- [ ] **Step 1: Write the failing tests**

Add `from app.config import get_settings` and `from app.core.security import hash_password`
to the import block at the top of `backend/tests/test_free_trial.py`, then append:

```python
PASSWORD = "TrialTest!2026x"


async def _member(client, db_session, tenant_id, role: str) -> dict[str, str]:
    """A signed-in member of a workspace that has never had a subscription."""
    slug = await db_session.scalar(text("SELECT slug FROM tenants WHERE id = :t"), {"t": str(tenant_id)})
    email = f"{role}-{uuid.uuid4().hex[:8]}@trial.example.com"
    await db_session.execute(
        text(
            "INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, "
            "active_industry, is_active) VALUES (:id, :t, :e, :h, 'Trial tester', :role, "
            "'fashion', TRUE)"
        ),
        {
            "id": str(uuid.uuid4()),
            "t": str(tenant_id),
            "e": email,
            "h": hash_password(PASSWORD, get_settings()),
            "role": role,
        },
    )
    await db_session.commit()
    r = await client.post(
        "/api/v1/auth/dev-login", json={"email": email, "password": PASSWORD, "tenant_slug": slug}
    )
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def test_an_owner_starts_the_trial_and_the_workspace_opens(client, db_session, make_tenant) -> None:
    tenant = await make_tenant()
    headers = await _member(client, db_session, tenant, "owner")
    assert (await client.get("/api/v1/products", headers=headers)).status_code == 402

    r = await client.post("/api/v1/billing/trial", headers=headers)
    assert r.status_code == 201, r.text
    body = r.json()
    assert (body["plan_id"], body["status"], body["is_free_trial"], body["razorpay_subscription_id"]) == (
        "growth_monthly",
        "trialing",
        True,
        None,
    )

    assert (await client.get("/api/v1/products", headers=headers)).status_code == 200
    current = (await client.get("/api/v1/billing/subscription", headers=headers)).json()
    assert current["id"] == body["id"]
    assert current["is_free_trial"] is True
    audited = await db_session.scalar(
        text("SELECT count(*) FROM audit_log WHERE tenant_id = :t AND action = 'billing.trial_started'"),
        {"t": str(tenant)},
    )
    assert audited == 1


async def test_the_trial_cannot_be_started_twice(client, db_session, make_tenant) -> None:
    tenant = await make_tenant()
    headers = await _member(client, db_session, tenant, "owner")
    assert (await client.post("/api/v1/billing/trial", headers=headers)).status_code == 201
    again = await client.post("/api/v1/billing/trial", headers=headers)
    assert again.status_code == 409
    assert again.json()["detail"] == "This workspace has already used its free trial."


async def test_only_owners_and_admins_start_the_trial(client, db_session, make_tenant) -> None:
    tenant = await make_tenant()
    headers = await _member(client, db_session, tenant, "viewer")
    assert (await client.post("/api/v1/billing/trial", headers=headers)).status_code == 403


async def test_billing_reads_the_trial_through_an_abandoned_checkout(client, db_session, make_tenant) -> None:
    tenant = await make_tenant()
    headers = await _member(client, db_session, tenant, "admin")
    trial = (await client.post("/api/v1/billing/trial", headers=headers)).json()
    db_session.add(_pending(tenant))
    await db_session.commit()

    current = (await client.get("/api/v1/billing/subscription", headers=headers)).json()
    usage = (await client.get("/api/v1/billing/usage", headers=headers)).json()
    assert current["id"] == trial["id"]
    assert usage["period_end"] == current["current_period_end"]
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd backend && uv run pytest tests/test_free_trial.py -q`
Expected: the four new tests FAIL — `POST /billing/trial` answers 404/405, and the summary has
no `is_free_trial`.

- [ ] **Step 3: Implement**

In `backend/app/routers/billing.py`:

1. Imports: add `from app.middleware.rate_limit import client_ip_from_request`,
   `from app.services import audit`, and extend the billing import to
   `BillingNotConfiguredError, PlanChangeNotSupportedError, SubscriptionManager,
   TrialAlreadyUsedError, current_subscription, get_razorpay_client, is_free_trial`.
2. Add a summary helper above `get_subscription`:

```python
def _summary(sub: Subscription) -> dict[str, Any]:
    """The one subscription shape the SPA reads (paywall, Billing, onboarding)."""
    return {
        "id": str(sub.id),
        "plan_id": sub.plan_id,
        "status": sub.status.value,
        "current_period_start": sub.current_period_start.isoformat(),
        "current_period_end": sub.current_period_end.isoformat(),
        "cancel_at_period_end": sub.cancel_at_period_end,
        "razorpay_subscription_id": sub.razorpay_subscription_id,
        "is_free_trial": is_free_trial(sub),
    }
```

3. Replace the body of `get_subscription` with:

```python
    db = request.app.state.db
    async with db.session(str(tenant_id)) as session:
        sub = await current_subscription(session, tenant_id)
        return _summary(sub) if sub is not None else None
```

4. After `get_subscription`, add:

```python
@router.post("/trial", status_code=201)
async def start_trial(
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    settings: SettingsDep,
    _rbac: None = require_admin_db,
) -> dict[str, Any]:
    """Start the workspace's one free trial. No card, no Razorpay (D1)."""
    db = request.app.state.db
    mgr = SubscriptionManager(get_razorpay_client(settings))
    async with db.session(str(tenant_id)) as session:
        try:
            sub = await mgr.start_trial(session, tenant_id=tenant_id)
        except TrialAlreadyUsedError as exc:
            raise HTTPException(
                status_code=409, detail="This workspace has already used its free trial."
            ) from exc
        except BillingNotConfiguredError as exc:
            log.error("billing.trial.not_configured", error=str(exc))
            raise HTTPException(
                status_code=503, detail="Free trials are not available right now."
            ) from exc
        except IntegrityError as exc:
            # Lost the race for the live-subscription slot (0017).
            raise HTTPException(
                status_code=409, detail="A subscription is already being set up for this workspace."
            ) from exc
        await audit.record(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            action="billing.trial_started",
            entity_type="subscription",
            entity_id=str(sub.id),
            new_value={"plan_id": sub.plan_id, "ends_at": sub.current_period_end.isoformat()},
            ip_address=client_ip_from_request(request, settings.trusted_proxy_count),
            user_agent=request.headers.get("User-Agent"),
            request_id=getattr(request.state, "request_id", None),
        )
        summary = _summary(sub)
    await mgr.flush_notifications()
    return summary
```

5. In `get_usage`, replace the `sub = await session.scalar(select(Subscription)...limit(1))`
   statement with `sub = await current_subscription(session, tenant_id)`.

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_free_trial.py tests/test_billing.py tests/test_entitlement.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(billing): POST /billing/trial, and billing reads the current subscription

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/routers/billing.py backend/tests/test_free_trial.py
```

---

### Task 8: Frontend foundations — error status helpers, trial helpers, billing types

**Files:**
- Modify: `frontend/src/utils/errors.ts`, `frontend/src/utils/errors.test.ts`
- Create: `frontend/src/utils/trial.ts`, `frontend/src/utils/trial.test.ts`
- Modify: `frontend/src/api/billing.ts`

**Interfaces:**
- Produces:
  - `httpStatus(err: unknown): number | undefined`
  - `isPaymentRequired(err: unknown): boolean`
  - `retryAfterMinutes(err: unknown): number` (15 when the header is absent)
  - `FREE_TRIAL_DAYS = 14`, `blocksNewPlan(sub)`, `daysLeft(sub, now?)`
  - `SubscriptionSummary.razorpay_subscription_id: string | null`,
    `SubscriptionSummary.is_free_trial: boolean`, `billingApi.startTrial(): Promise<SubscriptionSummary>`

- [ ] **Step 1: Write the failing tests**

In `frontend/src/utils/errors.test.ts` change the import to
`import { getErrorMessage, getServerErrorMessage, httpStatus, isPaymentRequired, isServerError, retryAfterMinutes } from "./errors";`
and append:

```ts
describe("status helpers", () => {
  it("reads the HTTP status of an API error", () => {
    expect(httpStatus({ response: { status: 402 } })).toBe(402);
    expect(httpStatus(new Error("offline"))).toBeUndefined();
  });

  it("recognises the paywall's 402", () => {
    expect(isPaymentRequired({ response: { status: 402 } })).toBe(true);
    expect(isPaymentRequired({ response: { status: 503 } })).toBe(false);
  });

  it("turns Retry-After seconds into whole minutes", () => {
    expect(retryAfterMinutes({ response: { status: 429, headers: { "retry-after": "600" } } })).toBe(10);
    expect(retryAfterMinutes({ response: { status: 429, headers: { "retry-after": "61" } } })).toBe(2);
    expect(retryAfterMinutes({ response: { status: 429, headers: {} } })).toBe(15);
  });
});
```

Create `frontend/src/utils/trial.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { SubscriptionSummary } from "@/api/billing";
import { blocksNewPlan, daysLeft, FREE_TRIAL_DAYS } from "./trial";

const base: SubscriptionSummary = {
  id: "s1",
  plan_id: "growth_monthly",
  status: "trialing",
  current_period_start: "2026-12-01T00:00:00Z",
  current_period_end: "2026-12-15T00:00:00Z",
  cancel_at_period_end: false,
  razorpay_subscription_id: null,
  is_free_trial: true,
};

describe("blocksNewPlan mirrors the server", () => {
  it("lets no subscription, a free trial, an abandoned checkout and a cancelled plan buy a plan", () => {
    expect(blocksNewPlan(null)).toBe(false);
    expect(blocksNewPlan(base)).toBe(false);
    expect(blocksNewPlan({ ...base, status: "incomplete", is_free_trial: false, razorpay_subscription_id: "sub_1" })).toBe(false);
    expect(blocksNewPlan({ ...base, status: "cancelled", is_free_trial: false, razorpay_subscription_id: "sub_1" })).toBe(false);
  });

  it("blocks only a live paid subscription", () => {
    for (const status of ["active", "past_due", "trialing"] as const) {
      expect(blocksNewPlan({ ...base, status, is_free_trial: false, razorpay_subscription_id: "sub_1" })).toBe(true);
    }
  });
});

describe("daysLeft", () => {
  it("counts whole days and never goes below zero", () => {
    expect(daysLeft(base, new Date("2026-12-06T12:00:00Z"))).toBe(9);
    expect(daysLeft(base, new Date("2026-12-20T00:00:00Z"))).toBe(0);
  });
});

it("matches the trial length on the server's Growth plan", () => {
  expect(FREE_TRIAL_DAYS).toBe(14);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd frontend && npx vitest run src/utils/errors.test.ts src/utils/trial.test.ts`
Expected: FAIL — `httpStatus` is not exported; `./trial` does not exist.

- [ ] **Step 3: Implement**

Append to `frontend/src/utils/errors.ts`:

```ts
/** HTTP status of an API (axios) error, if it carries one. */
export function httpStatus(err: unknown): number | undefined {
  const status = (err as { response?: { status?: unknown } })?.response?.status;
  return typeof status === "number" ? status : undefined;
}

/** 402: the workspace has no live subscription (the server-side paywall). */
export function isPaymentRequired(err: unknown): boolean {
  return httpStatus(err) === 402;
}

/** Whole minutes until a 429 lifts, from Retry-After seconds; 15 (the server window) when absent. */
export function retryAfterMinutes(err: unknown): number {
  const raw = (err as { response?: { headers?: Record<string, unknown> } })?.response?.headers?.["retry-after"];
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds / 60) : 15;
}
```

In `frontend/src/api/billing.ts`, add to `SubscriptionSummary`:

```ts
  razorpay_subscription_id: string | null;
  /** A no-card trial SANKET granted: trialing with no Razorpay subscription. */
  is_free_trial: boolean;
```

and add to `billingApi` (after `getSubscription`):

```ts
  /** Start the workspace's one free trial. No card; owner or admin only. */
  startTrial: () =>
    apiClient.post<SubscriptionSummary>("/billing/trial").then((r) => r.data),
```

Create `frontend/src/utils/trial.ts`:

```ts
import type { SubscriptionSummary } from "@/api/billing";

/** Length of the free trial: `plans.trial_days` for growth_monthly on the server. */
export const FREE_TRIAL_DAYS = 14;

const LIVE_STATUSES: ReadonlySet<SubscriptionSummary["status"]> = new Set(["trialing", "active", "past_due"]);

/**
 * Mirrors start_subscription on the server: only a live paid subscription
 * stops the workspace buying a plan. A free trial, an abandoned checkout and a
 * cancelled plan do not.
 */
export function blocksNewPlan(sub: SubscriptionSummary | null | undefined): boolean {
  return !!sub && !sub.is_free_trial && LIVE_STATUSES.has(sub.status);
}

/** Whole days left in a subscription period, never negative. */
export function daysLeft(sub: Pick<SubscriptionSummary, "current_period_end">, now: Date = new Date()): number {
  const ms = new Date(sub.current_period_end).getTime() - now.getTime();
  return Math.max(0, Math.ceil(ms / 86_400_000));
}
```

- [ ] **Step 4: Run the tests and the typecheck**

Run: `cd frontend && npx vitest run src/utils/errors.test.ts src/utils/trial.test.ts && npm run typecheck`
Expected: pass; typecheck clean.

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/utils/trial.ts frontend/src/utils/trial.test.ts
git commit -m "feat(billing-ui): status helpers, free-trial helpers and the trial API call

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/utils/errors.ts frontend/src/utils/errors.test.ts frontend/src/utils/trial.ts frontend/src/utils/trial.test.ts frontend/src/api/billing.ts
```

---

### Task 9: Sign-in page — a way in, workspace help, the invite hand-off

**Files:**
- Modify: `frontend/src/pages/Login.tsx`
- Test: `frontend/src/pages/Login.test.tsx`

- [ ] **Step 1: Write the failing tests**

In `frontend/src/pages/Login.test.tsx`, add `window.localStorage.clear();` as the first line
of the existing `beforeEach`, then append:

```tsx
describe("a way in for everyone who reaches sign-in", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    useAuthStore.setState({ isAuthenticated: false, ready: true });
  });

  it("offers invitees and prospects their next step", () => {
    renderLogin();
    expect(screen.getByText("Got an invitation? Open the link in your invite email to set your password.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request access" })).toHaveAttribute("href", "/request-access");
    expect(screen.queryByRole("button", { name: /create account/i })).not.toBeInTheDocument();
  });

  it("explains what the workspace field wants", () => {
    renderLogin();
    expect(screen.getByText("The short name in your invite, like atelier-kora.")).toBeInTheDocument();
  });

  it("picks up where the invite left off", () => {
    render(
      <MemoryRouter
        initialEntries={[{ pathname: "/login", state: { email: "jane@atelier.example.com", tenantSlug: "atelier-kora", workspaceName: "Atelier Kora" } }]}
      >
        <Routes><Route path="/login" element={<LoginPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("You've joined Atelier Kora. Sign in with the password you just set.");
    expect(screen.getByLabelText(/^workspace$/i)).toHaveValue("atelier-kora");
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("jane@atelier.example.com");
    expect(screen.getByLabelText(/^password$/i)).toHaveFocus();
  });

  it("remembers the last workspace used on this device", async () => {
    window.localStorage.setItem("sanket.lastWorkspace", "saved-workspace");
    useAuthStore.setState({ login: vi.fn().mockResolvedValue({}) });
    const user = userEvent.setup();
    renderLogin();
    const workspace = screen.getByLabelText(/^workspace$/i);
    expect(workspace).toHaveValue("saved-workspace");
    await user.clear(workspace);
    await user.type(workspace, "atelier-kora");
    await user.type(screen.getByLabelText(/^email$/i), "jane@atelier.example.com");
    await user.type(screen.getByLabelText(/^password$/i), "Sup3rSecret!");
    await user.click(screen.getByRole("button", { name: /^sign in/i }));
    await waitFor(() => expect(window.localStorage.getItem("sanket.lastWorkspace")).toBe("atelier-kora"));
  });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd frontend && npx vitest run src/pages/Login.test.tsx src/pages/DirectAccess.test.tsx`
Expected: the four new tests FAIL (no link, no hint, no notice, no memory). Existing tests pass.

- [ ] **Step 3: Implement**

In `frontend/src/pages/Login.tsx`:

1. Change the React import to `import { useEffect, useRef, useState, type FormEvent } from "react";`.
2. Above `export const LoginPage`, add:

```tsx
/** What AcceptInvite (and route guards) can hand to sign-in. */
type LoginState = { from?: string; email?: string; tenantSlug?: string; workspaceName?: string };

const LAST_WORKSPACE_KEY = "sanket.lastWorkspace";

/** The workspace slug last signed into on this device. Not a secret, only a convenience. */
function readLastWorkspace(): string {
  try {
    return window.localStorage.getItem(LAST_WORKSPACE_KEY) ?? "";
  } catch {
    return "";
  }
}

function rememberWorkspace(slug: string): void {
  try {
    window.localStorage.setItem(LAST_WORKSPACE_KEY, slug);
  } catch {
    // Private mode or storage disabled: the prefill is a nicety, never a blocker.
  }
}
```

3. In `LoginPage`, replace the `location` line and the `tenant_slug`/`email` state lines with:

```tsx
  const location = useLocation() as { state?: LoginState | null };
  const arrival: LoginState = location.state ?? {};
  // Arriving from a redeemed invite: the account exists, only the password is left.
  const joined = Boolean(arrival.email);
  const [tenant_slug, setSlug] = useState(() => arrival.tenantSlug ?? readLastWorkspace());
  const [email, setEmail] = useState(arrival.email ?? "");
  const passwordRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (joined) passwordRef.current?.focus();
  }, [joined]);
```

   (keep the `password`, `loading`, `error` state lines; keep these hooks above
   `if (isAuth) return ...`), and change `destination` to read `arrival.from`:

```tsx
  const destination = arrival.from?.startsWith("/workspace") ? arrival.from : "/workspace";
```

4. In `onSubmit`, after `await login({ tenant_slug, email, password });` add
   `if (!firebaseEnabled && tenant_slug) rememberWorkspace(tenant_slug);`.
5. In `handleGoogleSignIn`, change the not-provisioned message to
   `"This Google account hasn't been invited to a workspace. Open your invite link, or request access below."`.
6. Directly after the `</header>` of the form, add:

```tsx
                    {joined && (
                      <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">
                        You've joined {arrival.workspaceName ?? "your workspace"}. Sign in with the password you just set.
                      </div>
                    )}
```

7. On the Workspace `Input` add `hint="The short name in your invite, like atelier-kora."`.
8. On the Password `Input` add `ref={passwordRef}`.
9. Replace the final `<p className="mt-6 ...">Access is by invitation…</p>` with:

```tsx
          <div className="mt-6 space-y-1.5 text-center text-sm text-content-subtle">
            <p>Got an invitation? Open the link in your invite email to set your password.</p>
            <p>
              New to SANKET?{" "}
              <Link to="/request-access" className="font-semibold text-content underline-offset-4 hover:underline">
                Request access
              </Link>
            </p>
          </div>
```

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/pages/Login.test.tsx src/pages/DirectAccess.test.tsx && npm run typecheck`
Expected: all pass. If `DirectAccess.test.tsx`'s `getByText(/invitation/i)` reports several
matches, only the footer line may contain the word "invitation" — fix copy elsewhere, not the test.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(login): request-access link, workspace help and memory, invite hand-off

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/pages/Login.tsx frontend/src/pages/Login.test.tsx
```

---

### Task 10: Request-access page

**Files:**
- Create: `frontend/src/api/leads.ts`
- Create: `frontend/src/pages/RequestAccess.tsx`, `frontend/src/pages/RequestAccess.test.tsx`
- Modify: `frontend/src/App.tsx`

**Interfaces:**
- Consumes: `industryApi.catalog()` (`frontend/src/api/industry.ts`); `httpStatus`,
  `getErrorMessage` (Task 8).
- Produces: `leadsApi.requestAccess(body: AccessRequest): Promise<{ received: boolean }>`;
  route `/request-access`.

- [ ] **Step 1: Write the failing test**

Create `frontend/src/pages/RequestAccess.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ catalog: vi.fn(), requestAccess: vi.fn() }));
vi.mock("@/api/industry", () => ({ industryApi: { catalog: api.catalog } }));
vi.mock("@/api/leads", () => ({ leadsApi: { requestAccess: api.requestAccess } }));
import { RequestAccessPage } from "./RequestAccess";

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><RequestAccessPage /></MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.catalog.mockResolvedValue({
    fashion: { display_name: "Apparel & Fashion", default_horizon_weeks: 26, audit_level: "standard" },
    pharma: { display_name: "Pharmaceuticals", default_horizon_weeks: 52, audit_level: "gxp" },
  });
  api.requestAccess.mockResolvedValue({ received: true });
});

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/full name/i), "Priya Shah");
  await user.type(screen.getByLabelText(/work email/i), "priya@atelier.example.com");
  await user.type(screen.getByLabelText(/company/i), "Atelier Kora");
  await user.selectOptions(screen.getByLabelText(/^industry$/i), "fashion");
}

it("sends a request using the platform's own industry list", async () => {
  const user = userEvent.setup();
  renderPage();
  await screen.findByRole("option", { name: "Apparel & Fashion" });
  await fill(user);
  await user.type(screen.getByLabelText(/what do you want to plan/i), "Weekly buys");
  await user.click(screen.getByRole("button", { name: "Send request" }));
  await waitFor(() =>
    expect(api.requestAccess).toHaveBeenCalledWith({
      name: "Priya Shah",
      email: "priya@atelier.example.com",
      company: "Atelier Kora",
      industry: "fashion",
      message: "Weekly buys",
    }),
  );
  expect(await screen.findByRole("heading", { name: "Request received" })).toBeInTheDocument();
  expect(screen.getByText("priya@atelier.example.com")).toBeInTheDocument();
});

it("says so when the industry list cannot load, and never invents one", async () => {
  api.catalog.mockRejectedValueOnce(new Error("down"));
  const user = userEvent.setup();
  renderPage();
  expect(await screen.findByText(/couldn't load the industry list/i)).toBeInTheDocument();
  expect(screen.queryByRole("option", { name: "Apparel & Fashion" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Send request" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("option", { name: "Apparel & Fashion" })).toBeInTheDocument();
});

it("tells a busy network to wait", async () => {
  api.requestAccess.mockRejectedValueOnce({ response: { status: 429, data: { detail: "Too many" } } });
  const user = userEvent.setup();
  renderPage();
  await screen.findByRole("option", { name: "Apparel & Fashion" });
  await fill(user);
  await user.click(screen.getByRole("button", { name: "Send request" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Too many requests from this network. Try again in a few minutes.");
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `cd frontend && npx vitest run src/pages/RequestAccess.test.tsx`
Expected: FAIL — cannot resolve `./RequestAccess`.

- [ ] **Step 3: Implement**

Create `frontend/src/api/leads.ts`:

```ts
import { apiClient } from "@/api/client";
import type { IndustryCode } from "@/types/api";

export interface AccessRequest {
  name: string;
  email: string;
  company: string;
  industry: IndustryCode;
  message?: string;
}

export const leadsApi = {
  /** Public. Stores a lead for the SANKET team; it does not create an account. */
  requestAccess: (body: AccessRequest) =>
    apiClient
      .post<{ received: boolean }>("/demo-requests", { ...body, source: "request_access" })
      .then((r) => r.data),
};
```

Create `frontend/src/pages/RequestAccess.tsx`:

```tsx
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Building2, CheckCircle2, Mail, User } from "@/components/ui/icons";
import { AuthCard } from "@/components/auth/AuthCard";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { industryApi } from "@/api/industry";
import { leadsApi } from "@/api/leads";
import type { IndustryCode } from "@/types/api";
import { getErrorMessage, httpStatus } from "@/utils/errors";

const EMPTY = { name: "", email: "", company: "", industry: "", message: "" };

function sendError(err: unknown): string {
  const status = httpStatus(err);
  if (status === 429) return "Too many requests from this network. Try again in a few minutes.";
  if (status === 422) return getErrorMessage(err, "Check the details and try again.");
  return "We couldn't send your request. Please try again.";
}

/**
 * Ask for access. SANKET has no public signup (approved policy); this is the
 * path for someone who reaches sign-in without an invitation. It stores a lead
 * and promises a reply, not an account.
 */
export const RequestAccessPage = () => {
  const catalog = useQuery({ queryKey: ["industry", "catalog"], queryFn: industryApi.catalog, staleTime: Infinity });
  const [form, setForm] = useState(EMPTY);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const send = useMutation({
    mutationFn: () =>
      leadsApi.requestAccess({
        name: form.name,
        email: form.email,
        company: form.company,
        industry: form.industry as IndustryCode,
        message: form.message.trim() || undefined,
      }),
    onSuccess: () => setSentTo(form.email),
    onError: (err) => setError(sendError(err)),
  });

  const set = (key: keyof typeof EMPTY) => (e: { target: { value: string } }) =>
    setForm((current) => ({ ...current, [key]: e.target.value }));

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    send.mutate();
  };

  if (sentTo) {
    return (
      <AuthCard id="request-access">
        <div className="space-y-4 text-center" role="status">
          <div className="flex justify-center">
            <CheckCircle2 size={48} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <h1 className="font-heading text-2xl font-bold text-content">Request received</h1>
          <p className="text-sm leading-relaxed text-content-muted">
            The SANKET team reviews each request and replies to <strong className="text-content">{sentTo}</strong>.
          </p>
          <Link to="/login" className="inline-flex items-center gap-2 text-sm font-semibold text-accent hover:underline">
            <ArrowLeft size={14} aria-hidden="true" />
            Back to sign in
          </Link>
        </div>
      </AuthCard>
    );
  }

  const industries = Object.entries(catalog.data ?? {}).map(([value, ctx]) => ({ value, label: ctx.display_name }));

  return (
    <AuthCard id="request-access">
      <form onSubmit={onSubmit} className="space-y-4" aria-label="Request access">
        <div className="space-y-1">
          <h1 className="font-heading text-2xl font-bold text-content">Request access</h1>
          <p className="text-sm text-content-muted">
            Tell us about your business. Each workspace is set up for one industry, so pick the one you plan for.
          </p>
        </div>
        <Input id="request-name" label="Full name" value={form.name} onChange={set("name")} icon={<User size={15} aria-hidden="true" />} required autoComplete="name" />
        <Input id="request-email" label="Work email" type="email" value={form.email} onChange={set("email")} icon={<Mail size={15} aria-hidden="true" />} required autoComplete="email" />
        <Input id="request-company" label="Company" value={form.company} onChange={set("company")} icon={<Building2 size={15} aria-hidden="true" />} required autoComplete="organization" />
        {catalog.isError ? (
          <div role="alert" className="rounded-lg border border-line p-3 text-sm text-content-muted">
            Couldn't load the industry list.{" "}
            <button type="button" className="font-semibold text-accent hover:underline" onClick={() => void catalog.refetch()}>
              Retry
            </button>
          </div>
        ) : (
          <Select id="request-industry" label="Industry" value={form.industry} onChange={set("industry")} required disabled={catalog.isPending}>
            <option value="" disabled>
              {catalog.isPending ? "Loading industries…" : "Choose your industry"}
            </option>
            {industries.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
        )}
        <label className="block">
          <span className="t-label mb-1.5 block">
            What do you want to plan? <span className="font-normal text-content-subtle">(optional)</span>
          </span>
          <textarea
            id="request-message"
            value={form.message}
            onChange={set("message")}
            rows={3}
            maxLength={2000}
            className="focus-ring w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-content"
          />
        </label>
        {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        <Button type="submit" loading={send.isPending} disabled={catalog.isError} className="w-full">
          Send request
        </Button>
        <div className="text-center">
          <Link to="/login" className="inline-flex items-center gap-1.5 text-xs font-medium text-content-muted hover:text-accent">
            <ArrowLeft size={12} aria-hidden="true" />
            Back to sign in
          </Link>
        </div>
      </form>
    </AuthCard>
  );
};
```

In `frontend/src/App.tsx`, next to `const ForgotPasswordPage = lazy(...)`, add:

```tsx
const RequestAccessPage = lazy(() =>
  import("@/pages/RequestAccess").then((m) => ({ default: m.RequestAccessPage }))
);
```

and next to the `/forgot-password` route add:

```tsx
          {/* Public: how someone without an invitation asks for a workspace. */}
          <Route
            path="/request-access"
            element={
              <ErrorBoundary>
                <Suspense fallback={<PageFallback />}>
                  <RequestAccessPage />
                </Suspense>
              </ErrorBoundary>
            }
          />
```

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/pages/RequestAccess.test.tsx src/pages/DirectAccess.test.tsx && npm run typecheck`
Expected: pass.

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/api/leads.ts frontend/src/pages/RequestAccess.tsx frontend/src/pages/RequestAccess.test.tsx
git commit -m "feat(access): request-access page for people without an invitation

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/api/leads.ts frontend/src/pages/RequestAccess.tsx frontend/src/pages/RequestAccess.test.tsx frontend/src/App.tsx
```

---

### Task 11: Forgot password says what to do

**Files:**
- Modify: `frontend/src/pages/ForgotPassword.tsx`
- Create: `frontend/src/pages/ForgotPassword.test.tsx`, `frontend/src/pages/ForgotPassword.firebase.test.tsx`

- [ ] **Step 1: Write the failing tests**

Create `frontend/src/pages/ForgotPassword.test.tsx` (local mode — the test environment has no
Firebase config, so `firebaseEnabled` is false):

```tsx
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import { ForgotPasswordPage } from "./ForgotPassword";

it("tells a local user who can reset the password instead of showing a form that cannot work", () => {
  render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>);
  expect(screen.getByRole("heading", { name: "Reset your password" })).toBeInTheDocument();
  expect(
    screen.getByText("Reset links can't be sent from this copy of SANKET — it runs without email sign-in. Ask the person who runs it to set a new password for you."),
  ).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /send reset link/i })).not.toBeInTheDocument();
  expect(screen.queryByText(/requires firebase/i)).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: /back to sign in/i })).toHaveAttribute("href", "/login");
});
```

Create `frontend/src/pages/ForgotPassword.firebase.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/firebase", () => ({ firebaseEnabled: true, firebaseAuth: {} }));
vi.mock("firebase/auth", () => ({ sendPasswordResetEmail: send }));
import { ForgotPasswordPage } from "./ForgotPassword";

async function submit(email = "jane@atelier.example.com") {
  const user = userEvent.setup();
  render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>);
  await user.type(screen.getByLabelText(/email address/i), email);
  await user.click(screen.getByRole("button", { name: /send reset link/i }));
}

beforeEach(() => send.mockReset());

it("sends the reset link", async () => {
  send.mockResolvedValue(undefined);
  await submit();
  expect(await screen.findByRole("heading", { name: /check your email/i })).toBeInTheDocument();
  expect(send).toHaveBeenCalledWith({}, "jane@atelier.example.com");
});

it("does not reveal whether an address has an account", async () => {
  send.mockRejectedValue({ code: "auth/user-not-found", message: "Firebase: Error (auth/user-not-found)." });
  await submit();
  expect(await screen.findByRole("heading", { name: /check your email/i })).toBeInTheDocument();
});

it("explains errors in plain words, never Firebase's", async () => {
  send.mockRejectedValue({ code: "auth/too-many-requests", message: "Firebase: Error (auth/too-many-requests)." });
  await submit();
  expect(await screen.findByText("Too many attempts. Try again later.")).toBeInTheDocument();
  expect(screen.queryByText(/firebase:/i)).not.toBeInTheDocument();
});

it("falls back to a plain message for anything unexpected", async () => {
  send.mockRejectedValue({ code: "auth/internal-error", message: "Firebase: boom" });
  await submit();
  expect(await screen.findByText("We couldn't send the reset email. Please try again.")).toBeInTheDocument();
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd frontend && npx vitest run src/pages/ForgotPassword.test.tsx src/pages/ForgotPassword.firebase.test.tsx`
Expected: local test FAILS (the form renders); Firebase tests for user-not-found and
too-many-requests FAIL (raw message shown).

- [ ] **Step 3: Implement**

In `frontend/src/pages/ForgotPassword.tsx`:

1. Above the component, add:

```tsx
// Firebase's own messages ("Firebase: Error (auth/…)") are developer text.
const RESET_ERRORS: Record<string, string> = {
  "auth/invalid-email": "Enter a valid email address.",
  "auth/too-many-requests": "Too many attempts. Try again later.",
  "auth/network-request-failed": "Network error — please try again.",
};
```

2. Replace the `try`/`catch` in `onSubmit` with:

```tsx
    try {
      if (!firebaseAuth) return;
      await sendPasswordResetEmail(firebaseAuth, email);
      setSent(true);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "auth/user-not-found") {
        // The same answer as success: never reveal which addresses have accounts.
        setSent(true);
        return;
      }
      setError((code && RESET_ERRORS[code]) || "We couldn't send the reset email. Please try again.");
    } finally {
      setLoading(false);
    }
```

3. Immediately before `return (` add the local-mode panel (after all hooks):

```tsx
  if (!firebaseEnabled || !firebaseAuth) {
    // Local copies run without Firebase, so no email can be sent. Say what to
    // do instead of offering a form that can only fail.
    return (
      <AuthCard id="forgot-password-form">
        <div className="space-y-4" role="status">
          <h1 className="text-2xl font-bold text-content font-heading">Reset your password</h1>
          <p className="text-sm leading-relaxed text-content-muted">
            Reset links can't be sent from this copy of SANKET — it runs without email sign-in. Ask the person who runs it to set a new password for you.
          </p>
          <Link to="/login" className="inline-flex items-center gap-2 text-sm font-semibold text-accent hover:underline">
            <ArrowLeft size={14} aria-hidden="true" />
            Back to sign in
          </Link>
        </div>
      </AuthCard>
    );
  }
```

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/pages/ForgotPassword.test.tsx src/pages/ForgotPassword.firebase.test.tsx && npm run typecheck`
Expected: pass.

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/pages/ForgotPassword.test.tsx frontend/src/pages/ForgotPassword.firebase.test.tsx
git commit -m "fix(auth): forgot password explains local copies and maps Firebase errors

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/pages/ForgotPassword.tsx frontend/src/pages/ForgotPassword.test.tsx frontend/src/pages/ForgotPassword.firebase.test.tsx
```

---

### Task 12: Accept-invite shows the workspace first

**Files:**
- Modify: `frontend/src/api/auth.ts`
- Modify: `frontend/src/pages/AcceptInvite.tsx`
- Create: `frontend/src/pages/AcceptInvite.test.tsx`

**Interfaces:**
- Consumes: `POST /auth/invite-preview` (Task 3); `httpStatus`, `retryAfterMinutes` (Task 8).
- Produces: `authApi.invitePreview(token): Promise<InvitePreview>`; navigation to `/login` with
  state `{ email, tenantSlug, workspaceName }` (read by Task 9).

- [ ] **Step 1: Write the failing test**

Create `frontend/src/pages/AcceptInvite.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ invitePreview: vi.fn(), acceptInvite: vi.fn() }));
vi.mock("@/api/auth", () => ({ authApi: api }));
import { AcceptInvitePage } from "./AcceptInvite";
import { useAuthStore } from "@/stores/auth";

const TOKEN = "tok_1234567890abcdefghij";
const PREVIEW = {
  workspace_name: "Atelier Kora",
  industry: "fashion",
  industry_label: "Apparel & Fashion",
  role: "analyst",
  email: "jane@atelier.example.com",
  invited_by_name: "Priya Shah",
  expires_at: "2026-12-05T10:00:00Z",
};

const LoginProbe = () => {
  const location = useLocation();
  return <pre data-testid="login-state">{JSON.stringify(location.state)}</pre>;
};

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/accept-invite?token=${TOKEN}`]}>
        <Routes>
          <Route path="/accept-invite" element={<AcceptInvitePage />} />
          <Route path="/login" element={<LoginProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ isAuthenticated: false, ready: true });
});

it("shows who is inviting whom to what before asking for a password", async () => {
  api.invitePreview.mockResolvedValue(PREVIEW);
  renderPage();
  expect(await screen.findByRole("heading", { name: "Join Atelier Kora" })).toBeInTheDocument();
  expect(screen.getByText("Apparel & Fashion · you'll join as Analyst")).toBeInTheDocument();
  expect(screen.getByText("Invited by Priya Shah")).toBeInTheDocument();
  expect(screen.getByText("jane@atelier.example.com")).toBeInTheDocument();
  expect(screen.getByText(/this invite expires on/i)).toBeInTheDocument();
  expect(api.invitePreview).toHaveBeenCalledWith(TOKEN);
});

it("joins and hands the sign-in page everything it needs", async () => {
  api.invitePreview.mockResolvedValue(PREVIEW);
  api.acceptInvite.mockResolvedValue({ email: "jane@atelier.example.com", tenant_slug: "atelier-kora" });
  const user = userEvent.setup();
  renderPage();
  await screen.findByRole("heading", { name: "Join Atelier Kora" });
  await user.type(screen.getByLabelText(/full name/i), "Jane Doe");
  await user.type(screen.getByLabelText(/^password$/i), "An0therSecret!");
  await user.type(screen.getByLabelText(/confirm password/i), "An0therSecret!");
  await user.click(screen.getByRole("button", { name: "Join workspace" }));
  await waitFor(() => expect(api.acceptInvite).toHaveBeenCalledWith({ token: TOKEN, name: "Jane Doe", password: "An0therSecret!" }));
  expect(JSON.parse((await screen.findByTestId("login-state")).textContent ?? "null")).toEqual({
    email: "jane@atelier.example.com",
    tenantSlug: "atelier-kora",
    workspaceName: "Atelier Kora",
  });
});

it("says plainly when a link is no good", async () => {
  api.invitePreview.mockRejectedValue({ response: { status: 404, data: { detail: "Invite not found" } } });
  renderPage();
  expect(await screen.findByText("This invite link isn't valid any more. It may have been used already or have expired. Ask your admin to send a new one.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Go to sign in" })).toHaveAttribute("href", "/login");
});

it("tells a network that guessed too often how long to wait", async () => {
  api.invitePreview.mockRejectedValue({ response: { status: 429, headers: { "retry-after": "600" }, data: { detail: "Too many attempts. Try again later." } } });
  renderPage();
  expect(await screen.findByText("Too many attempts from this network. Try again in 10 minutes.")).toBeInTheDocument();
});

it("offers a retry when the check itself fails", async () => {
  api.invitePreview.mockRejectedValueOnce({ response: { status: 500 } }).mockResolvedValue(PREVIEW);
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("heading", { name: "Join Atelier Kora" })).toBeInTheDocument();
});

it("treats a link used meanwhile like any other bad link", async () => {
  api.invitePreview.mockResolvedValue(PREVIEW);
  api.acceptInvite.mockRejectedValue({ response: { status: 404, data: { detail: "Invite not found" } } });
  const user = userEvent.setup();
  renderPage();
  await screen.findByRole("heading", { name: "Join Atelier Kora" });
  await user.type(screen.getByLabelText(/full name/i), "Jane Doe");
  await user.type(screen.getByLabelText(/^password$/i), "An0therSecret!");
  await user.type(screen.getByLabelText(/confirm password/i), "An0therSecret!");
  await user.click(screen.getByRole("button", { name: "Join workspace" }));
  expect(await screen.findByText(/this invite link isn't valid any more/i)).toBeInTheDocument();
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `cd frontend && npx vitest run src/pages/AcceptInvite.test.tsx`
Expected: FAIL — no "Join Atelier Kora" heading; `invitePreview` never called.

- [ ] **Step 3: Implement**

In `frontend/src/api/auth.ts`, import `UserRole` from `@/types/api` alongside the existing
types, add above `authApi`:

```ts
/** What an invitee is about to join (POST /auth/invite-preview). */
export interface InvitePreview {
  workspace_name: string;
  industry: IndustryCode;
  industry_label: string;
  role: UserRole;
  email: string;
  invited_by_name: string | null;
  expires_at: string;
}
```

and add to `authApi`, before `acceptInvite`:

```ts
  /** Public: look at an invitation before redeeming it. Reads only. */
  invitePreview: (token: string) =>
    apiClient.post<InvitePreview>("/auth/invite-preview", { token }).then((r) => r.data),
```

Replace `frontend/src/pages/AcceptInvite.tsx` with:

```tsx
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { Lock, User } from "@/components/ui/icons";
import { authApi } from "@/api/auth";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { BrandLogo } from "@/components/ui/Logo";
import { useAuthStore } from "@/stores/auth";
import { getErrorMessage, httpStatus, retryAfterMinutes } from "@/utils/errors";

const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  analyst: "Analyst",
  viewer: "Viewer",
  api_service: "Service account",
};

const INVALID = "This invite link isn't valid any more. It may have been used already or have expired. Ask your admin to send a new one.";

const Shell = ({ children }: { children: ReactNode }) => (
  <main className="grid min-h-screen place-items-center bg-canvas px-6 py-10">
    <div className="w-full max-w-sm">
      <BrandLogo height={48} className="mb-8" />
      {children}
    </div>
  </main>
);

const SignInLink = () => (
  <Link to="/login" className="text-sm font-medium text-accent underline underline-offset-2">
    Go to sign in
  </Link>
);

/**
 * Redeem a workspace invitation.
 *
 * The invitee first sees which workspace, industry and role they are joining
 * and who invited them, from the invite record on the server. There is still
 * no industry or role control: both come from that record.
 */
export const AcceptInvitePage = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = useMemo(() => params.get("token") ?? "", [params]);
  const isAuth = useAuthStore((s) => s.isAuthenticated);

  const preview = useQuery({
    queryKey: ["invite-preview", token],
    queryFn: () => authApi.invitePreview(token),
    enabled: !!token && !isAuth,
    retry: false,
    staleTime: Infinity,
  });

  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usedMeanwhile, setUsedMeanwhile] = useState(false);

  if (isAuth) return <Navigate to="/workspace" replace />;

  if (!token) {
    return (
      <Shell>
        <div className="space-y-2">
          <h1 className="font-heading text-2xl font-bold tracking-tight text-content">Invitation link incomplete</h1>
          <p className="text-sm text-content-subtle">This link is missing its token. Ask whoever invited you to send it again.</p>
          <SignInLink />
        </div>
      </Shell>
    );
  }

  if (preview.isPending) {
    return (
      <Shell>
        <p role="status" className="text-sm text-content-subtle">Checking your invite…</p>
      </Shell>
    );
  }

  const previewStatus = httpStatus(preview.error);
  if (usedMeanwhile || previewStatus === 404) {
    return (
      <Shell>
        <div className="space-y-3">
          <h1 className="font-heading text-2xl font-bold tracking-tight text-content">Invite not valid</h1>
          <p className="text-sm text-content-subtle">{INVALID}</p>
          <SignInLink />
        </div>
      </Shell>
    );
  }
  if (previewStatus === 429) {
    return (
      <Shell>
        <div className="space-y-3">
          <h1 className="font-heading text-2xl font-bold tracking-tight text-content">Please wait</h1>
          <p className="text-sm text-content-subtle">
            Too many attempts from this network. Try again in {retryAfterMinutes(preview.error)} minutes.
          </p>
        </div>
      </Shell>
    );
  }
  if (preview.isError || !preview.data) {
    return (
      <Shell>
        <div className="space-y-3">
          <p className="text-sm text-content-subtle">We couldn't check this invite.</p>
          <Button variant="secondary" onClick={() => void preview.refetch()}>Retry</Button>
        </div>
      </Shell>
    );
  }

  const invite = preview.data;
  const expires = new Date(invite.expires_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("Passwords do not match");
      return;
    }
    setLoading(true);
    try {
      const session = await authApi.acceptInvite({ token, name, password });
      // Redemption creates the account; it does not sign anyone in. Hand the
      // sign-in page what it needs so only the password is left to type.
      toast.success("You're in — sign in to open your workspace.");
      navigate("/login", {
        replace: true,
        state: { email: session.email, tenantSlug: session.tenant_slug, workspaceName: invite.workspace_name },
      });
    } catch (err) {
      const status = httpStatus(err);
      if (status === 404) setUsedMeanwhile(true);
      else if (status === 429) setError(`Too many attempts from this network. Try again in ${retryAfterMinutes(err)} minutes.`);
      else setError(getErrorMessage(err, "We couldn't create your account. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Shell>
      <form onSubmit={onSubmit} className="space-y-4" aria-label="Accept invitation">
        <div className="space-y-2">
          <h1 className="font-heading text-2xl font-bold tracking-tight text-content">Join {invite.workspace_name}</h1>
          <p className="text-sm text-content-muted">
            {invite.industry_label} · you'll join as {ROLE_LABEL[invite.role] ?? invite.role}
          </p>
          {invite.invited_by_name && <p className="text-sm text-content-subtle">Invited by {invite.invited_by_name}</p>}
          <p className="text-sm text-content-subtle">
            Your account: <strong className="text-content">{invite.email}</strong>
          </p>
          <p className="text-xs text-content-subtle">This invite expires on {expires}</p>
        </div>

        <Input id="invite-name" name="invite-name" label="Full name" value={name} onChange={(e) => setName(e.target.value)} icon={<User size={15} aria-hidden="true" />} placeholder="Jane Smith" required autoComplete="name" />
        <Input id="invite-password" name="invite-password" label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} icon={<Lock size={15} aria-hidden="true" />} placeholder="Min. 8 characters" required autoComplete="new-password" />
        <Input id="invite-confirm-password" name="invite-confirm-password" label="Confirm password" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} icon={<Lock size={15} aria-hidden="true" />} required autoComplete="new-password" error={error ?? undefined} />

        <Button type="submit" loading={loading} className="w-full">Join workspace</Button>
      </form>
    </Shell>
  );
};
```

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/pages/AcceptInvite.test.tsx && npm run typecheck`
Expected: pass. If the expiry check is flaky across locales, keep the regex `/this invite expires on/i`.

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/pages/AcceptInvite.test.tsx
git commit -m "feat(invites): accept-invite shows the workspace, role and inviter first

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/api/auth.ts frontend/src/pages/AcceptInvite.tsx frontend/src/pages/AcceptInvite.test.tsx
```

---

### Task 13: Step 5 offers the free trial on a 402

**Files:**
- Create: `frontend/src/pages/onboarding/TrialPanel.tsx`
- Modify: `frontend/src/pages/onboarding/StepBaseline.tsx`
- Test: `frontend/src/pages/onboarding/StepBaseline.test.tsx`

**Interfaces:**
- Consumes: `billingApi.getSubscription`, `billingApi.startTrial`, `isPaymentRequired`,
  `FREE_TRIAL_DAYS`, `useAuthStore((s) => s.role)`.

- [ ] **Step 1: Write the failing tests**

In `frontend/src/pages/onboarding/StepBaseline.test.tsx`:

1. Change the vitest import to `import { beforeEach, expect, it, vi } from "vitest";` and add
   `import { MemoryRouter } from "react-router-dom";`.
2. After the `vi.mock("@/api/hybridForecast", ...)` line add:

```tsx
const billing = vi.hoisted(() => ({ getSubscription: vi.fn(), startTrial: vi.fn() }));
vi.mock("@/api/billing", () => ({ billingApi: billing }));
import { useAuthStore } from "@/stores/auth";
```

3. Append:

```tsx
const paywall = { response: { status: 402, data: { detail: "An active subscription is required." } } };
const renderStep = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><StepBaseline thisStep="baseline" save={vi.fn()} /></MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  billing.getSubscription.mockReset();
  billing.startTrial.mockReset();
  useAuthStore.setState({ role: "owner" });
});

it("offers the free trial when the forecast step is behind the paywall", async () => {
  api.health.mockRejectedValueOnce(paywall).mockResolvedValue({ status: "ok" });
  billing.getSubscription.mockResolvedValue(null);
  billing.startTrial.mockResolvedValue({ id: "s1", status: "trialing", is_free_trial: true });
  renderStep();
  expect(await screen.findByText("Your workspace is set up. Start your free 14-day trial to build your first forecast. No card needed.")).toBeInTheDocument();
  expect(screen.queryByText("Forecast engine unavailable")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Start free trial" }));
  expect(billing.startTrial).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.getByRole("button", { name: "Generate baseline" })).toBeEnabled());
});

it("sends a workspace whose trial has ended to the plans", async () => {
  api.health.mockRejectedValueOnce(paywall);
  billing.getSubscription.mockResolvedValue({
    id: "s1", plan_id: "growth_monthly", status: "trialing", is_free_trial: true, razorpay_subscription_id: null,
    current_period_start: "2026-11-01T00:00:00Z", current_period_end: "2026-11-15T00:00:00Z", cancel_at_period_end: false,
  });
  renderStep();
  expect(await screen.findByText("Your free trial has ended. Choose a plan to build forecasts.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Choose a plan" })).toHaveAttribute("href", "/workspace/billing");
  expect(screen.queryByRole("button", { name: "Start free trial" })).not.toBeInTheDocument();
});

it("asks a viewer to fetch the owner", async () => {
  useAuthStore.setState({ role: "viewer" });
  api.health.mockRejectedValueOnce(paywall);
  billing.getSubscription.mockResolvedValue(null);
  renderStep();
  expect(await screen.findByText("Ask your workspace owner to start the free trial.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Start free trial" })).not.toBeInTheDocument();
});

it("still reports a real engine outage as one", async () => {
  api.health.mockRejectedValueOnce({ response: { status: 503, data: { detail: "down" } } });
  renderStep();
  expect(await screen.findByText("Forecast engine unavailable")).toBeInTheDocument();
  expect(billing.getSubscription).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd frontend && npx vitest run src/pages/onboarding/StepBaseline.test.tsx`
Expected: the first three new tests FAIL ("Forecast engine unavailable" shows instead).

- [ ] **Step 3: Implement**

Create `frontend/src/pages/onboarding/TrialPanel.tsx`:

```tsx
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Clock, Sparkles } from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";
import type { SubscriptionSummary } from "@/api/billing";
import { FREE_TRIAL_DAYS } from "@/utils/trial";

interface Props {
  /** undefined while unknown; null when the workspace has never had a subscription. */
  subscription: SubscriptionSummary | null | undefined;
  canStart: boolean;
  starting: boolean;
  onStart: () => void;
}

const PlansLink = () => (
  <Link to="/workspace/billing" className="inline-flex items-center rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-accent-fg hover:opacity-90">
    Choose a plan
  </Link>
);

/**
 * Step 5's answer to a 402. Forecasts are behind the paywall by policy ("you
 * can put data in, you cannot get anything out"), so this offers the way
 * through instead of calling the paywall an engine outage.
 */
export function TrialPanel({ subscription, canStart, starting, onStart }: Props) {
  let title: string;
  let body: string;
  let action: ReactNode;
  if (subscription) {
    title = subscription.is_free_trial ? "Your free trial has ended" : "Choose a plan";
    body = subscription.is_free_trial
      ? "Your free trial has ended. Choose a plan to build forecasts."
      : "Choose a plan to build forecasts.";
    action = <PlansLink />;
  } else if (canStart) {
    title = "Start your free trial";
    body = `Your workspace is set up. Start your free ${FREE_TRIAL_DAYS}-day trial to build your first forecast. No card needed.`;
    action = (
      <Button icon={<Sparkles size={15} aria-hidden="true" />} loading={starting} onClick={onStart}>
        Start free trial
      </Button>
    );
  } else {
    title = "Free trial not started";
    body = "Ask your workspace owner to start the free trial.";
    action = null;
  }

  return (
    <div className="rounded-2xl border border-line bg-surface p-6">
      <div className="flex items-start gap-4">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent">
          <Clock size={22} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-heading text-base font-semibold tracking-tight text-content">{title}</h3>
          <p className="mt-1 text-sm leading-relaxed text-content-subtle">{body}</p>
          {action && <div className="mt-4">{action}</div>}
        </div>
      </div>
    </div>
  );
}
```

In `frontend/src/pages/onboarding/StepBaseline.tsx`:

1. Imports: change the react-query import to
   `import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";` and add

```tsx
import toast from "react-hot-toast";
import { billingApi } from "@/api/billing";
import { useAuthStore } from "@/stores/auth";
import { isPaymentRequired } from "@/utils/errors";
import { TrialPanel } from "./TrialPanel";
```

   (merge `isPaymentRequired` into the existing `@/utils/errors` import).
2. After the `start` mutation, add:

```tsx
  const qc = useQueryClient();
  const role = useAuthStore((s) => s.role);
  // 402 is the paywall, not an outage: offer the free trial instead.
  const paymentRequired = isPaymentRequired(health.error) || isPaymentRequired(start.error);
  const subscription = useQuery({
    queryKey: ["billing", "subscription"],
    queryFn: billingApi.getSubscription,
    enabled: paymentRequired,
  });
  const trial = useMutation({
    mutationFn: () => billingApi.startTrial(),
    onSuccess: () => {
      toast.success("Your free trial has started.");
      start.reset();
      void qc.invalidateQueries({ queryKey: ["billing"] });
      void qc.invalidateQueries({ queryKey: ["forecasts", "ml-health"] });
    },
  });
```

3. In the JSX, inside `<div className="space-y-4">`, render
   `{paymentRequired ? (<TrialPanel subscription={subscription.data} canStart={role === "owner" || role === "admin"} starting={trial.isPending} onStart={() => trial.mutate()} />) : ( ...the existing rounded-2xl card... )}`.

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/pages/onboarding/StepBaseline.test.tsx && npm run typecheck`
Expected: 5 passed (the original test plus four).

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/pages/onboarding/TrialPanel.tsx
git commit -m "fix(onboarding): step 5 offers the free trial on a 402 instead of an outage

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/pages/onboarding/TrialPanel.tsx frontend/src/pages/onboarding/StepBaseline.tsx frontend/src/pages/onboarding/StepBaseline.test.tsx
```

---

### Task 14: The paywall's trial card starts the trial in one click

**Files:**
- Modify: `frontend/src/components/auth/SubscriptionGate.tsx`
- Create: `frontend/src/components/auth/SubscriptionGate.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `frontend/src/components/auth/SubscriptionGate.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getSubscription: vi.fn(),
  getConfig: vi.fn(),
  startTrial: vi.fn(),
  startSubscription: vi.fn(),
  verifySubscription: vi.fn(),
}));
vi.mock("@/api/billing", () => ({ billingApi: api }));
import { SubscriptionGate } from "./SubscriptionGate";
import { useAuthStore } from "@/stores/auth";

const renderGate = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/workspace"]}>
        <SubscriptionGate><p>Workspace content</p></SubscriptionGate>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.getSubscription.mockResolvedValue(null);
  api.getConfig.mockResolvedValue({ configured: false, key_id: null });
  useAuthStore.setState({ role: "owner", email: "owner@atelier.example.com" });
});

it("starts the free trial in one click, with no card or billing form", async () => {
  api.startTrial.mockResolvedValue({ id: "s1", status: "trialing", is_free_trial: true });
  renderGate();
  expect(await screen.findByText("No card needed. Choose a plan before it ends to keep going.")).toBeInTheDocument();
  expect(screen.queryByText(/then ₹4,995\/mo/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Start Free Trial" }));
  await waitFor(() => expect(api.startTrial).toHaveBeenCalledTimes(1));
  expect(api.startSubscription).not.toHaveBeenCalled();
  expect(screen.queryByText("Confirm Subscription Setup")).not.toBeInTheDocument();
});

it("tells a viewer that the owner starts the trial", async () => {
  useAuthStore.setState({ role: "viewer" });
  renderGate();
  expect(await screen.findByRole("button", { name: "Ask your workspace owner" })).toBeDisabled();
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `cd frontend && npx vitest run src/components/auth/SubscriptionGate.test.tsx`
Expected: FAIL — the copy is "Test-drive growth forecasting tools…" and clicking opens the
"Confirm Subscription Setup" form.

- [ ] **Step 3: Implement**

In `frontend/src/components/auth/SubscriptionGate.tsx`:

1. Add `import { FREE_TRIAL_DAYS } from "@/utils/trial";`.
2. Change `const { email: userEmail, logout } = useAuthStore();` to
   `const { email: userEmail, logout, role } = useAuthStore();` and below it add
   `const canStartTrial = role === "owner" || role === "admin";`.
3. After the `subscribe` mutation (before any early `return`), add:

```tsx
  // The free trial needs no card and no payment page (D1). 403, 409 and 5xx
  // answers are toasted once by the API client's interceptor.
  const trial = useMutation({
    mutationFn: () => billingApi.startTrial(),
    onSuccess: () => {
      toast.success("Your free trial has started. Welcome aboard!");
      qc.invalidateQueries({ queryKey: ["billing"] });
    },
  });
```

4. In the trial card: heading `{FREE_TRIAL_DAYS}-Day Free Trial`; replace the description text
   with `No card needed. Choose a plan before it ends to keep going.`; replace
   `<span className="text-xs text-content-muted">then ₹4,995/mo</span>` with
   `<span className="text-xs text-content-muted">for {FREE_TRIAL_DAYS} days</span>`; replace the
   button with:

```tsx
            <Button
              className="w-full mt-4"
              variant={hasTrialHistory ? "secondary" : "primary"}
              disabled={hasTrialHistory || !canStartTrial}
              loading={trial.isPending}
              onClick={() => trial.mutate()}
            >
              {hasTrialHistory ? "Trial Already Used" : canStartTrial ? "Start Free Trial" : "Ask your workspace owner"}
            </Button>
```

5. In the expired banner, change `Your 14-day free trial has expired.` to
   `Your {FREE_TRIAL_DAYS}-day free trial has expired.`.

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/components/auth/SubscriptionGate.test.tsx && npm run typecheck && npm run lint`
Expected: pass; lint 0 errors.

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/components/auth/SubscriptionGate.test.tsx
git commit -m "fix(paywall): the trial card starts a no-card trial in one click

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/components/auth/SubscriptionGate.tsx frontend/src/components/auth/SubscriptionGate.test.tsx
```

---

### Task 15: Billing page on a free trial

**Files:**
- Modify: `frontend/src/pages/Billing.tsx`
- Test: `frontend/src/pages/Billing.test.tsx`

**Interfaces:**
- Consumes: `blocksNewPlan`, `daysLeft` (Task 8); `SubscriptionSummary.is_free_trial`.

- [ ] **Step 1: Write the failing tests**

Append to `frontend/src/pages/Billing.test.tsx` (add `import userEvent from "@testing-library/user-event";`):

```tsx
const DAY = 86_400_000;
const summary = (over: Record<string, unknown> = {}) => ({
  id: "s1",
  plan_id: "p1",
  status: "trialing",
  current_period_start: new Date(Date.now() - 5 * DAY).toISOString(),
  current_period_end: new Date(Date.now() + 9 * DAY - 60_000).toISOString(),
  cancel_at_period_end: false,
  razorpay_subscription_id: null,
  is_free_trial: true,
  ...over,
});

it("shows a free trial as a trial, with the days left and nothing to cancel", async () => {
  api.getSubscription.mockResolvedValue(summary());
  renderPage();
  expect(await screen.findByText("Free trial")).toBeInTheDocument();
  expect(screen.getByText(/9 days left/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /manage payment/i })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /cancel at period end/i })).not.toBeInTheDocument();
});

it("lets a trial, an abandoned checkout or a cancelled plan buy a plan", async () => {
  for (const sub of [
    summary(),
    summary({ status: "incomplete", is_free_trial: false, razorpay_subscription_id: "sub_1" }),
    summary({ status: "cancelled", is_free_trial: false, razorpay_subscription_id: "sub_1" }),
  ]) {
    api.getSubscription.mockResolvedValue(sub);
    const { unmount } = renderPage();
    expect(await screen.findByRole("button", { name: "Subscribe" })).toBeEnabled();
    expect(screen.queryByText("Current Plan")).not.toBeInTheDocument();
    unmount();
  }
});

it("keeps 'cancel first' for a live paid plan", async () => {
  api.listPlans.mockResolvedValue([plan, { ...plan, id: "p2", display_name: "Scale", tier: "scale" }]);
  api.getSubscription.mockResolvedValue(summary({ status: "active", is_free_trial: false, razorpay_subscription_id: "sub_1" }));
  renderPage();
  expect(await screen.findByText("Current Plan")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Cancel current plan to switch" })).toBeDisabled();
});

it("says billing starts today when subscribing during the trial", async () => {
  api.getSubscription.mockResolvedValue(summary());
  renderPage();
  await userEvent.click(await screen.findByRole("button", { name: "Subscribe" }));
  expect(await screen.findByText("Billing starts today. Your free trial ends when this plan activates.")).toBeInTheDocument();
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd frontend && npx vitest run src/pages/Billing.test.tsx`
Expected: the four new tests FAIL (badge reads `trialing`; buttons disabled).

- [ ] **Step 3: Implement**

In `frontend/src/pages/Billing.tsx`:

1. Add `import { blocksNewPlan, daysLeft } from "@/utils/trial";`.
2. Replace `const activePlanId = sub?.plan_id;` with:

```tsx
  // Mirrors the server: only a live paid subscription blocks buying a plan.
  const blocked = blocksNewPlan(sub);
  const activePlanId = blocked ? sub?.plan_id : undefined;
```

3. In the current-subscription card, replace the status `Badge` with:

```tsx
                  {current.is_free_trial ? (
                    <Badge variant="success">Free trial</Badge>
                  ) : (
                    <Badge
                      variant={
                        current.status === "active" || current.status === "trialing"
                          ? "success"
                          : current.status === "past_due"
                          ? "warning"
                          : "danger"
                      }
                    >
                      {current.status}
                    </Badge>
                  )}
```

   replace the "Current period:" line with:

```tsx
                <div className="text-sm text-content-muted font-medium">
                  {current.is_free_trial
                    ? new Date(current.current_period_end) > new Date()
                      ? `${daysLeft(current)} days left · ends ${new Date(current.current_period_end).toLocaleDateString()}`
                      : `Ended ${new Date(current.current_period_end).toLocaleDateString()}`
                    : `Current period: ${new Date(current.current_period_start).toLocaleDateString()} → ${new Date(current.current_period_end).toLocaleDateString()}`}
                </div>
```

   and wrap the "Manage payment" and "Cancel at period end" buttons in
   `{!current.is_free_trial && ( <> ...both buttons... </> )}`.
4. Change the plans card title to
   `title={blocked ? "Switch plan" : sub ? "Choose a plan" : "Available plans"}`.
5. On the plan button: `disabled={sub === undefined || blocked}`;
   `title={blocked ? "Cancel your current subscription before switching plans" : sub === undefined ? "Your subscription has not loaded yet" : undefined}`;
   label `{blocked ? "Cancel current plan to switch" : "Subscribe"}`.
6. In the subscribe modal, after the "You'll be redirected…" paragraph, add:

```tsx
          {sub?.is_free_trial && (
            <p className="text-sm text-content-muted">Billing starts today. Your free trial ends when this plan activates.</p>
          )}
```

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/pages/Billing.test.tsx && npm run typecheck`
Expected: all pass (the five existing tests included).

- [ ] **Step 5: Commit**

```bash
git commit -m "fix(billing): a free trial reads as a trial and can buy any plan

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/pages/Billing.tsx frontend/src/pages/Billing.test.tsx
```

---

### Task 16: Full verification and review

- [ ] **Step 1: Frontend checks**

Run: `cd frontend && npm run typecheck && npm run lint && npm test` (full Vitest ~13 min; run in
the background and wait for it).
Expected: typecheck clean; lint 0 errors (5 warnings existed before B — report the count);
Vitest all pass. Report the real numbers.

- [ ] **Step 2: Backend suite**

Run: `cd backend && uv run pytest -q` (~22 min; Docker Desktop running).
Expected: all pass except the known pre-existing failure
`tests/test_repository_secret_policy.py` (tracked `backups/backend.env.before-timeout`).
Report the real totals.

- [ ] **Step 3: Review the whole diff against the spec**

Run `git diff 5f2bb8c..HEAD --stat` and read every changed file against the spec's sections
1–5, its error table and its security section. Fix anything missing with a failing test first,
then commit. Record what you checked in the QA README (Task 17).

---

### Task 17: Live QA on `sanket_fashion_qa`

- [ ] **Step 1: Migrate the QA database**

```bash
cd backend && MIGRATION_DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/sanket_fashion_qa uv run alembic upgrade head
```

Expected: upgrades 0043 → 0048. Confirm with
`docker exec prisma-postgres-1 psql -U postgres -d sanket_fashion_qa -tAc "select version_num from alembic_version"` → `0048`.

- [ ] **Step 2: Start the stack from the worktree and prove it**

Start in the background: `cmd /c scripts\start-dev.bat --api-port 8020 --ml-port 8002 --web-port 5180 --no-open-browser`.
Never use a launch.json preview (it can start the main checkout's code against the main DB).
Prove: `curl -s http://127.0.0.1:8020/health` → `git_sha` equals `git rev-parse --short HEAD`;
`docker exec prisma-postgres-1 psql -U postgres -tAc "select distinct datname from pg_stat_activity where usename='sanket_app'"` → only `sanket_fashion_qa`.

- [ ] **Step 3: Fixtures (QA database only)**

With a script in your scratch area (never in the repo) using
`app.core.security.hash_password` against `sanket_fashion_qa` only:
create a synthetic workspace `atelier-kora-trial-qa` (fashion, no subscription row) with owner
`owner.atelier-kora-trial-qa@example.com`; store the generated password in a scratch file and
never print it. Use `app.services.workspace.create_tenant` so onboarding starts at step 1.

- [ ] **Step 4: Walk the checks in the browser and save screenshots**

Save JPEG screenshots in `docs/audit/2026-11-28-first-run-access/` named `NN-<what>.jpg`.

1. `/login` shows the two footer lines and "Request access"; Request access → submit →
   "Request received"; a row exists with `source=request_access`
   (`psql -U postgres -d sanket_fashion_qa -c "select source, industry from demo_requests"`).
2. Landing page demo form → row with `source=landing_demo`.
3. Sign in as the trial owner (workspace hint visible), walk onboarding steps 1–4 (upload the
   synthetic catalogue from `docs/audit/2026-11-28-fashion-catalog/fixtures/` through a
   temporary untracked `frontend/public/__qa__/` folder, attached to the uploader's file input;
   delete the folder afterwards). Step 5 shows the trial panel, not "Forecast engine
   unavailable" → Start free trial → Generate baseline runs.
4. Create an invite with the owner's token (`POST /api/v1/invites`), open
   `/accept-invite?token=…`: the card shows workspace, industry, role, inviter, expiry → join →
   `/login` prefilled with the notice → sign in.
5. `/forgot-password` shows the local-mode panel.
6. Billing page on the free trial: "Free trial · N days left", no Manage/Cancel, plans
   selectable; choosing a plan shows "Billing starts today…" then the honest 503 message
   because plans are not synced to Razorpay.
7. **Ask the user before** running `scripts/sync_razorpay_plans.py` (it creates plans in the
   Razorpay test account, an outside system). Only with a yes: sync, buy Growth with a
   Razorpay test card, and confirm the trial row becomes `cancelled` and the paid row `active`.

- [ ] **Step 5: Write the README and commit**

Write `docs/audit/2026-11-28-first-run-access/README.md` in the format of
`docs/audit/2026-11-28-fashion-catalog/README.md` (date, build sha, set-up, a numbered check
table with results and screenshot names, findings, what was not checked). Then:

```bash
git add -- docs/audit/2026-11-28-first-run-access
git commit -m "docs(audit): live QA of first-run access and the free trial

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- docs/audit/2026-11-28-first-run-access
```

Stop the stack afterwards.
