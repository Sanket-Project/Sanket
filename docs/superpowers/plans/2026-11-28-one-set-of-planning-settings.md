# One set of planning settings (sub-project C) — Implementation Plan

> **For agentic workers:** if you can invoke skills, use `superpowers:executing-plans`
> (inline, task by task). If you cannot, follow AGENTS.md §3 by hand and say so. Steps use
> checkbox (`- [ ]`) syntax. Every task is test-first: write the test, run it, watch it fail
> for the stated reason, then write the code. Start only after sub-project B is complete.

**Goal:** The planning settings people set are the ones ordering and forecasting use, each is
stored once and edited in one form, settings that do nothing are gone, and the Dashboard,
Decisions, Inventory and Forecasts pages count and default the same way.

**Architecture:** Backend first — a flat planning API backed by the industry profile (horizon)
and `settings["planning"]` (service level, review cadence), `load_policy` reading it, derived
revenue readiness, an honest decisions count, one stock-attention rule, and an
outdated-failure flag on the latest forecast. Then one shared settings form used by onboarding
and Settings, and the page fixes.

**Tech stack:** FastAPI, SQLAlchemy 2 async, pytest + testcontainers; React + TypeScript,
TanStack Query, react-hook-form + zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-28-one-set-of-planning-settings-design.md`.

## Global Constraints

- Worktree `C:\Users\admin\Desktop\Prisma\.claude\worktrees\fashion-journey`, branch
  `feat/fashion-client-journey`. Never push.
- Pathspec commits only (`git add -- <new paths>`, then `git commit -m "..." -- <paths>`); never
  `git add -A`, `commit -a`, stash or reset. Messages end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- No RLS bypass; icons only from `@/components/ui/icons`; fail honestly.
- C-D1 only horizon, service level and review cadence are offered; C-D2 unsaved defaults are
  97 % and monthly (28 days); C-D3 horizon lives in `IndustryProfile.custom_horizon_weeks`
  (1–52); C-D4 `settings["decisions"]` keys win, then planning settings, then defaults.
- Review cadence → days: `weekly` 7, `biweekly` 14, `monthly` 28.
- Backend: `cd backend && uv run pytest <path> -q` (Docker running). Frontend:
  `cd frontend && npx vitest run <path>`.
- Copy below is exact.

## File structure

| File | Responsibility |
|---|---|
| `backend/app/schemas/planning.py` | Flat `PlanningConfig`, `PlanningRules`, `load_planning_rules`, `REVIEW_DAYS` |
| `backend/app/services/industry_config.py` | `get_or_create_profile` shared helper |
| `backend/app/routers/planning.py` | GET/PUT on the real stores |
| `backend/app/routers/industry_router.py` | Uses `get_or_create_profile` |
| `backend/app/services/decision_builder.py` | `load_policy` precedence |
| `backend/app/services/integrations/analytics_readiness.py` | Derived revenue |
| `backend/app/routers/decisions.py` | SQL urgency order, `total`, all-row totals |
| `backend/app/services/stock_attention.py` (new) | `location_attention`, `ATTENTION_STATUSES` |
| `backend/app/services/inventory_overview.py` | Scoped filter, `attention_counts` |
| `backend/app/services/warehouse_summary.py` | Same attention rule |
| `backend/app/services/persisted_forecasts.py` | `refresh_outdated` |
| `frontend/src/types/api.ts`, `frontend/src/api/onboarding.ts` | Planning types |
| `frontend/src/components/settings/PlanningSettingsForm.tsx` (new) | The one form |
| `frontend/src/components/settings/PlanningCard.tsx` (new) | Settings card |
| `frontend/src/pages/onboarding/StepCalendar.tsx` | Uses the form |
| `frontend/src/components/settings/FocusProfileCard.tsx` | Horizon input removed |
| `frontend/src/pages/Settings.tsx` | Planning card in the Industry tab |
| `frontend/src/pages/Forecasts.tsx` | Workspace horizon |
| `frontend/src/components/dashboard/PlanningBriefDashboard.tsx`, `frontend/src/api/decisions.ts`, `frontend/src/pages/Decisions.tsx` | Counts and copy |
| `frontend/src/pages/Inventory.tsx`, `frontend/src/api/inventory.ts` | Filter counts |
| `frontend/src/hooks/usePersistedForecast.ts`, `frontend/src/api/forecasts.ts` | Outdated failures |

---

### Task 1: Planning settings API on the real stores

**Files:**
- Modify: `backend/app/schemas/planning.py` (rewrite)
- Modify: `backend/app/services/industry_config.py` (add `get_or_create_profile`)
- Modify: `backend/app/routers/planning.py` (rewrite), `backend/app/routers/industry_router.py`
- Test: `backend/tests/test_planning_config.py` (new)

**Interfaces:**
- Produces: `PlanningRules(service_level: float = 0.97, review_cadence = "monthly")`;
  `PlanningConfig(PlanningRules) + horizon_weeks, industry_default_horizon_weeks, saved`;
  `PlanningConfigUpdate(horizon_weeks?, service_level?, review_cadence?)`;
  `load_planning_rules(settings) -> PlanningRules`; `REVIEW_DAYS: dict[str, int]`;
  `get_or_create_profile(session, tenant_id, industry: IndustryCode) -> IndustryProfile`.

- [ ] **Step 1: Write the failing tests**

Create `backend/tests/test_planning_config.py`:

```python
"""Planning settings are read from, and written to, the stores SANKET uses (spec C-D1..C-D3)."""

from __future__ import annotations

import pytest
from sqlalchemy import text

pytestmark = pytest.mark.asyncio


async def test_unsaved_settings_show_what_ordering_uses(client, signed_in_workspace) -> None:
    _tenant, headers = await signed_in_workspace("fashion")
    r = await client.get("/api/v1/planning/config", headers=headers)
    assert r.status_code == 200, r.text
    assert r.json() == {
        "horizon_weeks": 26,
        "industry_default_horizon_weeks": 26,
        "service_level": 0.97,
        "review_cadence": "monthly",
        "saved": False,
    }


async def test_saving_puts_the_horizon_in_the_industry_profile(client, signed_in_workspace, db_session) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    r = await client.put(
        "/api/v1/planning/config",
        json={"horizon_weeks": 20, "service_level": 0.95, "review_cadence": "weekly"},
        headers=headers,
    )
    assert r.status_code == 200, r.text
    assert r.json() == {
        "horizon_weeks": 20,
        "industry_default_horizon_weeks": 26,
        "service_level": 0.95,
        "review_cadence": "weekly",
        "saved": True,
    }
    profile = (await client.get("/api/v1/industry/profile", headers=headers)).json()
    assert profile["effective_horizon"] == 20
    stored = (
        await db_session.execute(
            text(
                "SELECT (settings->'planning'->>'service_level')::float, settings->'planning'->>'review_cadence', "
                "settings->'planning' ? 'calendar' FROM tenants WHERE id = :t"
            ),
            {"t": str(tenant)},
        )
    ).one()
    assert tuple(stored) == (0.95, "weekly", False)


async def test_a_partial_save_keeps_the_other_settings(client, signed_in_workspace) -> None:
    _tenant, headers = await signed_in_workspace("fashion")
    r = await client.put("/api/v1/planning/config", json={"service_level": 0.9}, headers=headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert (body["horizon_weeks"], body["service_level"], body["review_cadence"]) == (26, 0.9, "monthly")


async def test_the_old_onboarding_shape_still_counts(client, signed_in_workspace, db_session) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    await db_session.execute(
        text(
            "UPDATE tenants SET settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{planning}', "
            "'{\"calendar\": {\"horizon_weeks\": 13}, \"rules\": {\"default_service_level\": 0.95, \"review_cadence\": \"weekly\"}}'::jsonb) "
            "WHERE id = :t"
        ),
        {"t": str(tenant)},
    )
    await db_session.commit()
    body = (await client.get("/api/v1/planning/config", headers=headers)).json()
    assert (body["horizon_weeks"], body["service_level"], body["review_cadence"], body["saved"]) == (
        26, 0.95, "weekly", True,
    ), "the old calendar horizon was never used; the industry horizon is the real one"


async def test_out_of_range_values_are_refused(client, signed_in_workspace) -> None:
    _tenant, headers = await signed_in_workspace("fashion")
    for body in ({"horizon_weeks": 60}, {"horizon_weeks": 0}, {"service_level": 1.2}, {"review_cadence": "daily"}):
        r = await client.put("/api/v1/planning/config", json=body, headers=headers)
        assert r.status_code == 422, body
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd backend && uv run pytest tests/test_planning_config.py -q`
Expected: FAIL — the GET body is the nested `{calendar, rules}` shape with horizon 13.

- [ ] **Step 3: Implement**

Replace `backend/app/schemas/planning.py` with:

```python
"""Planning settings: what ordering and forecasting actually use.

Three settings, each stored once (spec C-D1..C-D3):

* ``horizon_weeks`` lives in ``IndustryProfile.custom_horizon_weeks`` (else the
  industry's default) — the value hybrid forecasting and release admin read;
* ``service_level`` and ``review_cadence`` live in ``Tenant.settings["planning"]``
  and feed ``decision_builder.load_policy``.

Weeks run Monday to Sunday everywhere (``app/core/calendar.py``), so no
calendar options are offered. The defaults equal decision_engine's, so a
workspace that never saved anything sees exactly what ordering uses.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

ReviewCadence = Literal["weekly", "biweekly", "monthly"]

#: How many days each review cadence covers between orders.
REVIEW_DAYS: dict[str, int] = {"weekly": 7, "biweekly": 14, "monthly": 28}


class PlanningRules(BaseModel):
    service_level: float = Field(0.97, ge=0.50, le=0.999)
    review_cadence: ReviewCadence = "monthly"


class PlanningConfig(PlanningRules):
    horizon_weeks: int = Field(ge=1, le=52)
    industry_default_horizon_weeks: int
    saved: bool


class PlanningConfigUpdate(BaseModel):
    """Partial update: omitted settings are left as they are."""

    horizon_weeks: int | None = Field(default=None, ge=1, le=52)
    service_level: float | None = Field(default=None, ge=0.50, le=0.999)
    review_cadence: ReviewCadence | None = None


def load_planning_rules(settings: dict[str, Any] | None) -> PlanningRules:
    """Saved service level and cadence, reading the old onboarding shape too."""
    raw = (settings or {}).get("planning")
    if not isinstance(raw, dict):
        return PlanningRules()
    legacy = raw.get("rules") if isinstance(raw.get("rules"), dict) else {}
    candidate = {
        "service_level": raw.get("service_level", legacy.get("default_service_level")),
        "review_cadence": raw.get("review_cadence", legacy.get("review_cadence")),
    }
    try:
        return PlanningRules.model_validate({k: v for k, v in candidate.items() if v is not None})
    except ValidationError:
        return PlanningRules()
```

Add to `backend/app/services/industry_config.py` (after `resolve_effective_config`):

```python
async def get_or_create_profile(session: Any, tenant_id: uuid.UUID, industry: IndustryCode) -> IndustryProfile:
    """The workspace's profile row for its industry, created empty if missing."""
    from sqlalchemy import select

    profile = await session.scalar(
        select(IndustryProfile).where(
            IndustryProfile.tenant_id == tenant_id,
            IndustryProfile.industry == industry,
        )
    )
    if profile is None:
        profile = IndustryProfile(
            id=uuid.uuid4(),
            tenant_id=tenant_id,
            industry=industry,
            custom_signal_types=[],
            model_overrides={},
            feature_flags={},
        )
        session.add(profile)
    return profile
```

(add `from typing import Any` if the module lacks it). In `industry_router.update_industry_profile`,
replace the `select(...)`/`if profile is None:` block with
`profile = await get_or_create_profile(session, tenant_id, industry)` and import it.

Replace `backend/app/routers/planning.py` with:

```python
"""Planning settings endpoints (spec: one set of planning settings).

GET shows the settings ordering and forecasting use; PUT (owner/admin) writes
the horizon to the industry profile and the rest to Tenant.settings["planning"].
"""

from __future__ import annotations

import structlog
from fastapi import APIRouter, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AuthenticationError
from app.core.rbac import require_admin
from app.models.tenant import Tenant
from app.routers.industry_router import TenantId
from app.schemas.planning import PlanningConfig, PlanningConfigUpdate, load_planning_rules
from app.services.industry_config import get_or_create_profile, resolve_effective_config

log = structlog.get_logger(__name__)

router = APIRouter(prefix="/planning", tags=["planning"])


async def _current(session: AsyncSession, tenant: Tenant) -> PlanningConfig:
    effective = await resolve_effective_config(session, tenant.id, tenant.industry.value)
    rules = load_planning_rules(tenant.settings)
    return PlanningConfig(
        **rules.model_dump(),
        horizon_weeks=effective.effective_horizon,
        industry_default_horizon_weeks=effective.base.default_horizon_weeks,
        saved="planning" in (tenant.settings or {}),
    )


@router.get("/config", response_model=PlanningConfig)
async def get_config(request: Request, tenant_id: TenantId) -> PlanningConfig:
    async with request.app.state.db.session(str(tenant_id)) as session:
        tenant = await session.get(Tenant, tenant_id)
        if tenant is None:
            raise AuthenticationError()
        return await _current(session, tenant)


@router.put("/config", response_model=PlanningConfig)
async def update_config(
    body: PlanningConfigUpdate,
    request: Request,
    tenant_id: TenantId,
    _rbac: None = require_admin,
) -> PlanningConfig:
    async with request.app.state.db.session(str(tenant_id)) as session:
        tenant = await session.get(Tenant, tenant_id)
        if tenant is None:
            raise AuthenticationError()
        if body.horizon_weeks is not None:
            profile = await get_or_create_profile(session, tenant.id, tenant.industry)
            profile.custom_horizon_weeks = body.horizon_weeks
        changes = {
            key: value
            for key, value in (("service_level", body.service_level), ("review_cadence", body.review_cadence))
            if value is not None
        }
        rules = load_planning_rules(tenant.settings).model_copy(update=changes)
        settings = dict(tenant.settings or {})
        settings["planning"] = rules.model_dump(mode="json")
        tenant.settings = settings
        await session.flush()
        result = await _current(session, tenant)
    log.info("planning.config.updated", tenant_id=str(tenant_id))
    return result
```

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_planning_config.py tests/test_entitlement.py tests/test_industry_customization.py -q`
(drop the last file if it does not exist). Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add -- backend/tests/test_planning_config.py
git commit -m "feat(planning): one planning API on the stores SANKET uses

Horizon in the industry profile; service level and review cadence in
settings.planning; unsaved values equal what ordering uses.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/schemas/planning.py backend/app/services/industry_config.py backend/app/routers/planning.py backend/app/routers/industry_router.py backend/tests/test_planning_config.py
```

---

### Task 2: Ordering uses the planning settings

**Files:**
- Modify: `backend/app/services/decision_builder.py` (`load_policy`)
- Test: `backend/tests/test_planning_policy.py` (new)

- [ ] **Step 1: Write the failing tests**

Create `backend/tests/test_planning_policy.py`:

```python
"""Ordering reads the planning settings people set (spec C-D2, C-D4)."""

from app.schemas.planning import REVIEW_DAYS, PlanningRules
from app.services.decision_builder import load_policy
from app.services.decision_engine import PolicyConfig


def test_no_settings_keep_the_engine_defaults() -> None:
    policy = load_policy(None)
    assert (policy.service_level, policy.review_period_days) == (0.97, 28)


def test_the_shown_defaults_are_the_engine_defaults() -> None:
    rules = PlanningRules()
    assert rules.service_level == PolicyConfig().service_level
    assert REVIEW_DAYS[rules.review_cadence] == PolicyConfig().review_period_days


def test_ordering_uses_the_saved_planning_settings() -> None:
    policy = load_policy({"planning": {"service_level": 0.9, "review_cadence": "biweekly"}})
    assert (policy.service_level, policy.review_period_days) == (0.9, 14)


def test_settings_saved_by_the_old_onboarding_step_count() -> None:
    policy = load_policy({"planning": {"rules": {"default_service_level": 0.95, "review_cadence": "weekly"}}})
    assert (policy.service_level, policy.review_period_days) == (0.95, 7)


def test_explicit_decision_keys_still_win() -> None:
    policy = load_policy(
        {"planning": {"service_level": 0.9}, "decisions": {"service_level": 0.99, "review_period_days": 3}}
    )
    assert (policy.service_level, policy.review_period_days) == (0.99, 3)
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd backend && uv run pytest tests/test_planning_policy.py -q`
Expected: the two "uses the saved" / "old onboarding" tests FAIL (0.97, 28 returned).

- [ ] **Step 3: Implement**

In `backend/app/services/decision_builder.py` import
`from app.schemas.planning import REVIEW_DAYS, load_planning_rules` and change `load_policy` to:

```python
def load_policy(tenant_settings: dict | None) -> PolicyConfig:
    """The tenant's ordering policy.

    Service level and review period come from, in order: explicit
    ``settings['decisions']`` keys (operators and tests), the planning settings
    people set in onboarding or Settings, then the engine defaults (97 %,
    28 days), which are also what the planning form shows until saved.
    """
    raw = (tenant_settings or {}).get("decisions") or {}
    planning = load_planning_rules(tenant_settings)
    base = PolicyConfig(
        service_level=planning.service_level,
        review_period_days=REVIEW_DAYS[planning.review_cadence],
    )
    try:
        return PolicyConfig(
            service_level=float(raw.get("service_level", base.service_level)),
            review_period_days=int(raw.get("review_period_days", base.review_period_days)),
            holding_cost_pct=float(raw.get("holding_cost_pct", base.holding_cost_pct)),
            min_confidence_to_act=int(raw.get("min_confidence_to_act", base.min_confidence_to_act)),
            min_allocation_units=int(raw.get("min_allocation_units", base.min_allocation_units)),
            min_transfer_units=int(raw.get("min_transfer_units", base.min_transfer_units)),
            transfer_lead_time_days=int(raw.get("transfer_lead_time_days", base.transfer_lead_time_days)),
            transfer_cost_per_unit=(
                None if raw.get("transfer_cost_per_unit") is None else float(raw["transfer_cost_per_unit"])
            ),
        )
    except (TypeError, ValueError):
        log.warning("decisions.policy.invalid", raw=raw)
        return base
```

If importing `app.schemas.planning` from `decision_builder` raises a circular import, move
`REVIEW_DAYS` and `load_planning_rules` imports inside the function body.

- [ ] **Step 4: Run the tests and the decision suites**

Run: `cd backend && uv run pytest tests/test_planning_policy.py tests/test_decision_engine.py tests/test_inventory_coverage.py tests/test_inventory_planning.py tests/test_location_decisions_ledger.py -q`
Expected: all pass (no fixture saves planning settings, so their numbers are unchanged).

- [ ] **Step 5: Commit**

```bash
git add -- backend/tests/test_planning_policy.py
git commit -m "fix(decisions): ordering uses the service level and review cadence people set

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/decision_builder.py backend/tests/test_planning_policy.py
```

---

### Task 3: Revenue computed by the importer counts as available

**Files:**
- Modify: `backend/app/services/integrations/analytics_readiness.py`
- Test: `backend/tests/test_analytics_readiness.py`

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/test_analytics_readiness.py`:

```python
def test_revenue_from_price_and_quantity_counts_as_available():
    result = sales_readiness({"sku", "quantity", "timestamp", "price"}, 4)

    assert result["revenue_by_date"] == {"status": "available", "label": "Revenue by date (price × quantity)"}


def test_a_price_without_quantity_does_not_make_revenue():
    result = sales_readiness({"sku", "timestamp", "price"}, 4)

    assert result["revenue_by_date"]["status"] == "unavailable"


def test_a_revenue_column_keeps_its_plain_label():
    result = sales_readiness({"sku", "quantity", "timestamp", "price", "revenue"}, 4)

    assert result["revenue_by_date"]["label"] == "Revenue by date"
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd backend && uv run pytest tests/test_analytics_readiness.py -q`
Expected: the first test FAILS ("Missing fields: revenue").

- [ ] **Step 3: Implement**

Replace the body of `sales_readiness` with:

```python
def sales_readiness(fields: Collection[str], rows: int) -> dict[str, dict[str, str]]:
    """Describe only analytics supported by the fields actually imported.

    The importer computes revenue as price × quantity when a file has a price
    column and no revenue column, so that counts as revenue here too.
    """
    available = rows > 0
    present = set(fields)
    derived_revenue = "revenue" not in present and {"price", "quantity"} <= present
    if derived_revenue:
        present.add("revenue")
    result: dict[str, dict[str, str]] = {}
    for name, required, label in (
        (
            "revenue_by_date",
            {"timestamp", "revenue"},
            "Revenue by date (price × quantity)" if derived_revenue else "Revenue by date",
        ),
        ("sales_by_product", {"sku", "quantity"}, "Sales by product"),
        ("units_sold", {"quantity"}, "Units sold"),
        ("regional_revenue", {"region", "revenue"}, "Regional revenue"),
        ("gross_margin", {"revenue", "cogs"}, "Gross margin"),
        ("returns", {"returns"}, "Returns"),
    ):
        missing = sorted(required - present)
        if available and not missing:
            result[name] = {"status": "available", "label": label}
        else:
            result[name] = {
                "status": "unavailable",
                "label": label,
                "reason": "No imported records" if not available else f"Missing fields: {', '.join(missing)}",
            }
    return result
```

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_analytics_readiness.py tests/test_file_import.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git commit -m "fix(import): revenue computed from price and quantity counts as available

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/analytics_readiness.py backend/tests/test_analytics_readiness.py
```

---

### Task 4: One honest decision count

**Files:**
- Modify: `backend/app/routers/decisions.py` (`list_decisions`)
- Test: `backend/tests/test_decision_list_counts.py` (new)

**Interfaces:**
- Produces: `GET /decisions` adds `total: int` (all matching rows); `count` stays the page
  length; `totals` are over all matching rows; rows ordered critical → high → normal → low,
  then confidence desc, then newest.

- [ ] **Step 1: Write the failing tests**

Create `backend/tests/test_decision_list_counts.py`:

```python
"""The decision queue reports every open decision, most urgent first, whatever the page size."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text

pytestmark = pytest.mark.asyncio


async def _sku(db, tenant, code):
    pid, sid = uuid.uuid4(), uuid.uuid4()
    await db.execute(
        text("INSERT INTO products (id, tenant_id, industry, name, category, status) "
             "VALUES (:p, :t, 'fashion', 'Kurti', 'Kurtis', 'active')"),
        {"p": str(pid), "t": str(tenant)},
    )
    await db.execute(
        text("INSERT INTO skus (id, tenant_id, product_id, industry, sku_code) VALUES (:s, :t, :p, 'fashion', :c)"),
        {"s": str(sid), "t": str(tenant), "p": str(pid), "c": code},
    )
    return sid


async def _rec(db, tenant, sku, *, urgency="normal", confidence=50, created_at=None):
    rid = uuid.uuid4()
    await db.execute(
        text(
            "INSERT INTO recommendations (id, tenant_id, industry, sku_id, kind, status, urgency, headline, "
            "recommended_units, confidence, expires_at, created_at) VALUES (:r, :t, 'fashion', :s, "
            "'purchase_order', 'open', :u, 'Order 10 units', 10, :c, :e, :at)"
        ),
        {
            "r": str(rid), "t": str(tenant), "s": str(sku), "u": urgency, "c": confidence,
            "e": datetime.now(UTC) + timedelta(days=1), "at": created_at or datetime.now(UTC),
        },
    )
    return str(rid)


async def test_a_short_page_still_reports_every_open_decision(client, signed_in_workspace, db_session) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    for n in range(25):
        await _rec(db_session, tenant, await _sku(db_session, tenant, f"CNT-{n:02}"))
    await db_session.commit()

    body = (await client.get("/api/v1/decisions?status=open&limit=20", headers=headers)).json()
    assert (body["count"], body["total"], len(body["decisions"])) == (20, 25, 20)
    assert (body["totals"]["purchase_orders"], body["totals"]["units_to_order"]) == (25, 250)


async def test_the_most_urgent_decision_is_on_the_first_page_even_when_older(
    client, signed_in_workspace, db_session
) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    critical = await _rec(
        db_session, tenant, await _sku(db_session, tenant, "URG-OLD"),
        urgency="critical", created_at=datetime.now(UTC) - timedelta(days=2),
    )
    for n in range(5):
        await _rec(db_session, tenant, await _sku(db_session, tenant, f"URG-NEW-{n}"), urgency="normal")
    await db_session.commit()

    body = (await client.get("/api/v1/decisions?status=open&limit=3", headers=headers)).json()
    assert body["decisions"][0]["id"] == critical
    assert body["total"] == 6
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd backend && uv run pytest tests/test_decision_list_counts.py -q`
Expected: FAIL — `KeyError: 'total'`, and the critical row is missing from the 3-row page.

- [ ] **Step 3: Implement**

In `backend/app/routers/decisions.py`: add `case` to the `sqlalchemy` import and
`from app.models.enums import DecisionUrgency` (extend the existing enums import). Replace the
block from `rows = (` to the end of `list_decisions` with:

```python
        urgency_rank = case(
            (Recommendation.urgency == DecisionUrgency.critical, 0),
            (Recommendation.urgency == DecisionUrgency.high, 1),
            (Recommendation.urgency == DecisionUrgency.normal, 2),
            else_=3,
        )
        # Every matching row: the totals and the headline count must describe the
        # whole queue, not whichever page a caller asked for. Urgency is ordered
        # in SQL so a short page still starts with the most urgent decision.
        rows = (
            await session.execute(
                stmt.order_by(urgency_rank, Recommendation.confidence.desc(), Recommendation.created_at.desc())
            )
        ).scalars().all()
        page = rows[:limit]
        codes = await _sku_codes(session, tenant_id, [r.sku_id for r in rows])
        location_ids = {lid for r in page for lid in (r.location_id, r.source_location_id) if lid}
        location_codes = dict((await session.execute(
            select(Location.id, Location.code).where(
                Location.tenant_id == tenant_id, Location.id.in_(location_ids))
        )).all()) if location_ids else {}

    every = [_serialize(r, now, sku_code=codes.get(r.sku_id)) for r in rows]
    items = every[:limit]
    for item, rec in zip(items, page, strict=True):
        item["location_code"] = location_codes.get(rec.location_id)
        item["source_location_code"] = location_codes.get(rec.source_location_id)

    return {
        "industry": ctx.code,
        "status": status,
        "count": len(items),
        "total": len(every),
        "decisions": items,
        "totals": _totals(every),
    }
```

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_decision_list_counts.py tests/test_decision_expiry.py tests/test_location_decisions_ledger.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add -- backend/tests/test_decision_list_counts.py
git commit -m "fix(decisions): the queue reports every open decision, most urgent first

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/routers/decisions.py backend/tests/test_decision_list_counts.py
```

---

### Task 5: One stock-attention rule, scoped to the chosen location, with counts

**Files:**
- Create: `backend/app/services/stock_attention.py`
- Modify: `backend/app/services/inventory_overview.py`, `backend/app/services/warehouse_summary.py`
- Test: `backend/tests/test_stock_attention.py` (new)

**Interfaces:**
- Produces: `location_attention(loc: dict) -> str` (`critical|low|healthy|excess|unknown`);
  `ATTENTION_STATUSES = {"needs": {"critical", "low"}, "excess": {"excess"}, "unknown": {"unknown"}}`;
  `inventory_overview(...)["attention_counts"] = {"needs": int, "excess": int, "unknown": int}`.

- [ ] **Step 1: Write the failing tests**

Create `backend/tests/test_stock_attention.py`:

```python
"""The Inventory filter, its counts and the rows' labels follow one rule."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text

import app.services.inventory_overview as overview_module
from app.services.inventory_overview import inventory_overview
from app.services.stock_attention import location_attention

pytestmark = pytest.mark.asyncio


def test_the_rule_matches_the_inventory_page() -> None:
    assert location_attention({"status": "critical", "cover_days": 3}) == "critical"
    assert location_attention({"status": "low", "cover_days": None}) == "unknown"
    assert location_attention({"status": None, "cover_days": 10}) == "unknown"
    assert location_attention(
        {"status": "healthy", "cover_days": None, "location_demand": {"weekly_units": 0}}
    ) == "healthy"


async def _stock(db, tenant, code, locations):
    pid, sid = uuid.uuid4(), uuid.uuid4()
    await db.execute(
        text("INSERT INTO products (id, tenant_id, industry, name, category) VALUES (:p,:t,'fashion','Kurta','Kurtas')"),
        {"p": pid, "t": tenant},
    )
    await db.execute(
        text("INSERT INTO skus (id, tenant_id, product_id, industry, sku_code) VALUES (:s,:t,:p,'fashion',:c)"),
        {"s": sid, "t": tenant, "p": pid, "c": code},
    )
    for loc in locations:
        await db.execute(
            text(
                "INSERT INTO inventory_levels (tenant_id,sku_id,industry,location,on_hand_units,reserved_units,inbound_units) "
                "VALUES (:t,:s,'fashion',:l,10,0,0)"
            ),
            {"t": tenant, "s": sid, "l": loc},
        )
    return str(sid)


async def test_needs_stock_only_counts_the_chosen_location(db_session, app_role_db, make_tenant, monkeypatch) -> None:
    tenant = await make_tenant()
    a = await _stock(db_session, tenant, "KURTA-A", ["Hyderabad", "Warangal"])
    b = await _stock(db_session, tenant, "KURTA-B", ["Hyderabad", "Warangal"])
    await db_session.commit()
    statuses = {
        a: {"Hyderabad": ("critical", 3), "Warangal": ("healthy", 40)},
        b: {"Hyderabad": ("healthy", 40), "Warangal": ("low", 9)},
    }

    async def fake_coverage(session, *, tenant_id, industry, sku_ids=None):
        wanted = {str(s) for s in sku_ids} if sku_ids is not None else set(statuses)
        return {"skus": [
            {"sku_id": sid, "locations": [
                {"location": loc, "status": status, "cover_days": days, "location_demand": {"weekly_units": 5}}
                for loc, (status, days) in locs.items()
            ]}
            for sid, locs in statuses.items() if sid in wanted
        ]}

    monkeypatch.setattr(overview_module, "coverage", fake_coverage)
    async with app_role_db.session(str(tenant)) as session:
        everywhere = await inventory_overview(session, tenant_id=tenant, industry="fashion", attention="needs")
        hyderabad = await inventory_overview(
            session, tenant_id=tenant, industry="fashion", location="Hyderabad", attention="needs"
        )

    assert {s["sku_code"] for s in everywhere["skus"]} == {"KURTA-A", "KURTA-B"}
    assert everywhere["attention_counts"] == {"needs": 2, "excess": 0, "unknown": 0}
    assert [s["sku_code"] for s in hyderabad["skus"]] == ["KURTA-A"]
    assert hyderabad["attention_counts"]["needs"] == 1
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd backend && uv run pytest tests/test_stock_attention.py -q`
Expected: collection error — `No module named 'app.services.stock_attention'`.

- [ ] **Step 3: Implement**

Create `backend/app/services/stock_attention.py`:

```python
"""One rule for "does this stock position need attention?".

Shared by the Inventory filter, its counts, the warehouse cards and (in
TypeScript, `storeStatus` in pages/Inventory.tsx) the row labels, so a SKU
listed under "Needs stock" never reads "Enough stock".
"""

from __future__ import annotations

from typing import Any

ATTENTION_STATUSES: dict[str, set[str]] = {
    "needs": {"critical", "low"},
    "excess": {"excess"},
    "unknown": {"unknown"},
}


def location_attention(loc: dict[str, Any]) -> str:
    status = loc.get("status")
    if status == "healthy" and (loc.get("location_demand") or {}).get("weekly_units") == 0:
        return "healthy"
    if loc.get("cover_days") is None or status is None:
        return "unknown"
    return str(status)


def in_location(loc: dict[str, Any], location: str) -> bool:
    """Whether a coverage location falls inside the page's location filter."""
    return not location or str(loc.get("location") or "").strip().lower() == location.strip().lower()
```

In `backend/app/services/inventory_overview.py`, import
`from app.services.stock_attention import ATTENTION_STATUSES, in_location, location_attention`,
and replace the `if attention != "all":` block with:

```python
    # One coverage pass for the whole scope: it decides the filter, the counts
    # and the page's coverage, all by the same rule and the same location.
    scope_ids = set((await session.execute(
        select(func.distinct(InventoryLevel.sku_id))
        .join(Sku, Sku.id == InventoryLevel.sku_id)
        .join(Product, Product.id == Sku.product_id)
        .where(*predicates)
    )).scalars().all())
    scope_coverage = await coverage(session, tenant_id=tenant_id, industry=industry, sku_ids=list(scope_ids)) if scope_ids else {"skus": []}

    def kinds_for(item: dict[str, Any]) -> set[str]:
        states = {location_attention(loc) for loc in item["locations"] if in_location(loc, location)}
        return {kind for kind, wanted in ATTENTION_STATUSES.items() if states & wanted}

    attention_counts = {kind: 0 for kind in ATTENTION_STATUSES}
    matching: set[uuid.UUID] = set()
    for item in scope_coverage["skus"]:
        kinds = kinds_for(item)
        for kind in kinds:
            attention_counts[kind] += 1
        if attention != "all" and attention in kinds:
            matching.add(uuid.UUID(item["sku_id"]))
    if attention != "all":
        predicates.append(Sku.id.in_(matching) if matching else Sku.id == uuid.UUID(int=0))
```

Then replace `cov = await coverage(session, tenant_id=tenant_id, industry=industry, sku_ids=ids)` with:

```python
    page_ids = {str(i) for i in ids}
    cov = {**scope_coverage, "skus": [s for s in scope_coverage["skus"] if s["sku_id"] in page_ids]}
```

and add `"attention_counts": attention_counts,` to the returned dict. If `coverage()` returns
other top-level keys the page uses, keep them (the spread above does).

In `backend/app/services/warehouse_summary.py`, import `location_attention` and replace
`status = level["status"]` with `status = location_attention(level)`. There `level` is an
entry of `sku["locations"]` from `coverage()`, so it carries `status`, `cover_days` and
`location_demand`. The `elif status in (None, "unknown")` branch keeps working because the
rule returns `"unknown"`.

- [ ] **Step 4: Run the tests and a timing check**

Run: `cd backend && uv run pytest tests/test_stock_attention.py tests/test_inventory_overview.py tests/test_inventory_coverage.py -q`
Expected: all pass.

Timing: with `backend/benchmarks/` (see its README), or a scratch script, time
`inventory_overview` for a synthetic 2,000-SKU tenant before and after this change. If it is
more than twice as slow, stop and report the numbers instead of committing.

- [ ] **Step 5: Commit**

```bash
git add -- backend/app/services/stock_attention.py backend/tests/test_stock_attention.py
git commit -m "fix(inventory): one stock-attention rule, scoped to the chosen location, with counts

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/stock_attention.py backend/app/services/inventory_overview.py backend/app/services/warehouse_summary.py backend/tests/test_stock_attention.py
```

---

### Task 6: Mark forecast failures that newer data has made outdated

**Files:**
- Modify: `backend/app/services/persisted_forecasts.py` (`read_latest`)
- Test: `backend/tests/test_refresh_outdated.py` (new)

**Interfaces:**
- Produces: `read_latest(...)["refresh_outdated"]: bool`.

- [ ] **Step 1: Write the failing tests**

Create `backend/tests/test_refresh_outdated.py`:

```python
"""A forecast failure stops counting once newer data arrives (spec C §9)."""

from __future__ import annotations

import pytest
from sqlalchemy import text

from app.services.persisted_forecasts import read_latest

pytestmark = pytest.mark.asyncio


async def _failed_job(db, tenant, *, revision_sql: str):
    await db.execute(
        text(
            "INSERT INTO forecast_refreshes (tenant_id, industry, horizon_weeks, status, error, input_revision, completed_at) "
            f"VALUES (:t, 'fashion', 12, 'failed', 'No sales history', {revision_sql}, now())"
        ),
        {"t": tenant},
    )


async def _inputs_changed(db, tenant, when_sql: str):
    await db.execute(
        text(
            "INSERT INTO forecast_input_changes (tenant_id, industry, changed_at) "
            f"VALUES (:t, 'fashion', {when_sql}) "
            "ON CONFLICT (tenant_id, industry) DO UPDATE SET changed_at = EXCLUDED.changed_at"
        ),
        {"t": tenant},
    )


async def test_a_failure_before_new_data_is_outdated(db_session, app_role_db, make_tenant) -> None:
    tenant = await make_tenant()
    await _inputs_changed(db_session, tenant, "now() - interval '2 hours'")
    await _failed_job(db_session, tenant, revision_sql="now() - interval '2 hours'")
    await _inputs_changed(db_session, tenant, "now()")
    await db_session.commit()

    latest = await read_latest(app_role_db, tenant, "fashion", view="summary")
    assert latest["refresh"]["status"] == "failed"
    assert latest["refresh_outdated"] is True


async def test_a_failure_on_the_current_data_still_counts(db_session, app_role_db, make_tenant) -> None:
    tenant = await make_tenant()
    await _inputs_changed(db_session, tenant, "now() - interval '1 hour'")
    await _failed_job(db_session, tenant, revision_sql="(SELECT changed_at FROM forecast_input_changes WHERE tenant_id = :t)")
    await db_session.commit()

    latest = await read_latest(app_role_db, tenant, "fashion", view="summary")
    assert latest["refresh_outdated"] is False
```

(`now()` is fixed for the whole transaction, so both `now() - interval '2 hours'` values are
equal and the final `now()` differs from them.)

- [ ] **Step 2: Run them to see them fail**

Run: `cd backend && uv run pytest tests/test_refresh_outdated.py -q`
Expected: FAIL — `KeyError: 'refresh_outdated'`.

- [ ] **Step 3: Implement**

In `backend/app/services/persisted_forecasts.py`, add after `refresh_status`:

```python
async def refresh_outdated(session, tenant_id, industry, refresh: dict | None) -> bool:
    """True when the latest job failed and the forecast inputs changed since it began.

    Such a failure describes data that is gone; the UI hides it and tries once more.
    """
    if not refresh or refresh.get("status") != "failed":
        return False
    changed = await session.scalar(text(
        'SELECT changed_at FROM forecast_input_changes '
        'WHERE tenant_id=:t AND industry=CAST(:i AS industry_code)'
    ), {'t': tenant_id, 'i': industry})
    return changed is not None and changed != refresh.get("input_revision")
```

In `read_latest`, after `refresh = await refresh_status(session, tenant_id, industry)` add
`outdated = await refresh_outdated(session, tenant_id, industry, refresh)`, then add
`'refresh_outdated': outdated` to both returned dicts (the `run is None` early return and the
final `return {'forecast': {...}, ...}`).

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_refresh_outdated.py tests/test_persisted_forecasts.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add -- backend/tests/test_refresh_outdated.py
git commit -m "feat(forecasts): flag a failed refresh that newer data has made outdated

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/persisted_forecasts.py backend/tests/test_refresh_outdated.py
```

---

### Task 7: One planning settings form (onboarding Step 3)

**Files:**
- Modify: `frontend/src/types/api.ts` (planning types), `frontend/src/api/onboarding.ts`
- Create: `frontend/src/components/settings/PlanningSettingsForm.tsx`
- Modify: `frontend/src/pages/onboarding/StepCalendar.tsx` (rewrite)
- Test: `frontend/src/pages/onboarding/StepCalendar.test.tsx` (rewrite)

**Interfaces:**
- Produces: `PlanningConfig { horizon_weeks; service_level; review_cadence; industry_default_horizon_weeks; saved }`,
  `PlanningConfigUpdate`, `planningApi.updateConfig(body: PlanningConfigUpdate)`;
  `PlanningSettingsForm` props `{ value: PlanningConfig; industryLabel?: string; onSubmit: (v: PlanningConfigUpdate) => Promise<void>; formRef?: Ref<PlanningFormHandle> }`
  with `PlanningFormHandle = { submit(): Promise<boolean> }`.

- [ ] **Step 1: Rewrite the Step 3 test**

Replace `frontend/src/pages/onboarding/StepCalendar.test.tsx` with:

```tsx
import { createRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import toast from "react-hot-toast";
import { planningApi } from "@/api/onboarding";
import { StepCalendar } from "./StepCalendar";
import type { StepHandle } from "./types";

const UNSAVED = { horizon_weeks: 26, industry_default_horizon_weeks: 26, service_level: 0.97, review_cadence: "monthly", saved: false };
vi.mock("@/api/onboarding", () => ({ planningApi: { getConfig: vi.fn(), updateConfig: vi.fn() } }));
vi.mock("react-hot-toast", () => ({ default: { error: vi.fn() } }));

const save = vi.fn();
const setup = () => {
  const ref = createRef<StepHandle>();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><StepCalendar ref={ref} thisStep="calendar" nextStep="team" save={save} /></QueryClientProvider>);
  return ref;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(planningApi.getConfig).mockResolvedValue(UNSAVED as never);
});

it("offers only the settings SANKET uses, with the industry's horizon", async () => {
  setup();
  expect(await screen.findByDisplayValue("26")).toBeInTheDocument();
  expect(screen.getByRole("spinbutton", { name: "Service level (%)" })).toHaveValue(97);
  expect(screen.getByRole("combobox", { name: "How often you place orders" })).toHaveValue("monthly");
  for (const gone of ["Fiscal year starts", "Planning period", "Week starts on", "Min. history (weeks)"]) {
    expect(screen.queryByLabelText(gone)).not.toBeInTheDocument();
  }
  expect(screen.getByText("Weeks run Monday to Sunday.")).toBeInTheDocument();
});

it("saves the three settings, service level as a fraction", async () => {
  vi.mocked(planningApi.updateConfig).mockResolvedValue({ ...UNSAVED, saved: true } as never);
  const ref = setup();
  await screen.findByDisplayValue("26");
  let ok: boolean | undefined;
  await act(async () => { ok = await ref.current?.submit(); });
  expect(ok).toBe(true);
  expect(planningApi.updateConfig).toHaveBeenCalledWith({ horizon_weeks: 26, service_level: 0.97, review_cadence: "monthly" });
  expect(save).toHaveBeenCalledWith({ mark_step: "calendar", current_step: "team", step_meta: { horizon_weeks: 26 } });
});

it("says why when saving fails instead of silently staying put", async () => {
  vi.mocked(planningApi.updateConfig).mockRejectedValue(new Error("down"));
  const ref = setup();
  await screen.findByDisplayValue("26");
  let ok: boolean | undefined;
  await act(async () => { ok = await ref.current?.submit(); });
  expect(ok).toBe(false);
  expect(toast.error).toHaveBeenCalled();
});

it("shows why a value is invalid", async () => {
  const ref = setup();
  const horizon = await screen.findByDisplayValue("26") as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(horizon, "60");
    horizon.dispatchEvent(new Event("input", { bubbles: true }));
    await ref.current?.submit();
  });
  expect(horizon).toHaveAttribute("aria-invalid", "true");
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `cd frontend && npx vitest run src/pages/onboarding/StepCalendar.test.tsx`
Expected: FAIL — the old form shows 13 and the removed controls.

- [ ] **Step 3: Implement**

In `frontend/src/types/api.ts` replace the planning block with:

```ts
// ── Planning settings (GET/PUT /planning/config) ─────────────────────────────
export type ReviewCadence = "weekly" | "biweekly" | "monthly";
export interface PlanningConfig {
  horizon_weeks: number;
  industry_default_horizon_weeks: number;
  /** 0.50–0.999 — shown to people as a percentage. */
  service_level: number;
  review_cadence: ReviewCadence;
  /** False until someone saves; the values are then what ordering already uses. */
  saved: boolean;
}
export type PlanningConfigUpdate = Partial<Pick<PlanningConfig, "horizon_weeks" | "service_level" | "review_cadence">>;
```

and in `frontend/src/api/onboarding.ts` type `updateConfig` as
`(body: PlanningConfigUpdate) => apiClient.put<PlanningConfig>("/planning/config", body).then((r) => r.data)`
(import `PlanningConfigUpdate`). Fix any other import of `PlanningCalendar`/`PlanningRules`
reported by `npm run typecheck`.

Create `frontend/src/components/settings/PlanningSettingsForm.tsx`:

```tsx
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useImperativeHandle, type Ref } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import type { PlanningConfig, PlanningConfigUpdate } from "@/types/api";

const schema = z.object({
  horizon_weeks: z.number().int().min(1).max(52),
  service_level_pct: z.number().min(50).max(99.9),
  review_cadence: z.enum(["weekly", "biweekly", "monthly"]),
});
type Values = z.infer<typeof schema>;

export interface PlanningFormHandle {
  submit: () => Promise<boolean>;
}

interface Props {
  value: PlanningConfig;
  industryLabel?: string;
  onSubmit: (body: PlanningConfigUpdate) => Promise<void>;
  formRef?: Ref<PlanningFormHandle>;
}

const toValues = (c: PlanningConfig): Values => ({
  horizon_weeks: c.horizon_weeks,
  service_level_pct: Math.round(c.service_level * 1000) / 10,
  review_cadence: c.review_cadence,
});

/** The planning settings ordering and forecasting use. Shared by onboarding and Settings. */
export function PlanningSettingsForm({ value, industryLabel, onSubmit, formRef }: Props) {
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: toValues(value),
  });
  useEffect(() => reset(toValues(value)), [value, reset]);

  useImperativeHandle(formRef, () => ({
    submit: () =>
      new Promise<boolean>((resolve) => {
        void handleSubmit(
          async (v) => {
            try {
              await onSubmit({
                horizon_weeks: v.horizon_weeks,
                service_level: Math.round(v.service_level_pct * 10) / 1000,
                review_cadence: v.review_cadence,
              });
              resolve(true);
            } catch {
              resolve(false);
            }
          },
          () => resolve(false),
        )();
      }),
  }));

  return (
    <form className="space-y-4" onSubmit={(e) => e.preventDefault()}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Input
          label="Forecast horizon (weeks)"
          hint={`How far ahead each plan looks.${industryLabel ? ` ${industryLabel} usually plans ${value.industry_default_horizon_weeks} weeks.` : ""}`}
          type="number" min={1} max={52}
          error={errors.horizon_weeks && "Enter 1 to 52 weeks"}
          {...register("horizon_weeks", { valueAsNumber: true })}
        />
        <Input
          label="Service level (%)"
          hint="How often you want to have stock when a customer asks. Higher means more stock."
          type="number" step="0.1" min={50} max={99.9}
          error={errors.service_level_pct && "Enter 50 to 99.9"}
          {...register("service_level_pct", { valueAsNumber: true })}
        />
        <Select label="How often you place orders" {...register("review_cadence")}>
          <option value="weekly">Every week</option>
          <option value="biweekly">Every two weeks</option>
          <option value="monthly">Every month</option>
        </Select>
      </div>
      <p className="text-xs text-content-subtle">Weeks run Monday to Sunday.</p>
    </form>
  );
}
```

Replace `frontend/src/pages/onboarding/StepCalendar.tsx` with:

```tsx
import { useQuery } from "@tanstack/react-query";
import { forwardRef, useImperativeHandle, useRef } from "react";
import toast from "react-hot-toast";
import { planningApi } from "@/api/onboarding";
import { PlanningSettingsForm, type PlanningFormHandle } from "@/components/settings/PlanningSettingsForm";
import { getErrorMessage } from "@/utils/errors";
import type { StepHandle, StepProps } from "./types";

/**
 * Onboarding step 3: the planning settings. The server answers with what
 * SANKET uses right now (the industry's horizon and the engine's defaults
 * until saved), so there is nothing to seed or second-guess here.
 */
export const StepCalendar = forwardRef<StepHandle, StepProps>(function StepCalendar({ nextStep, thisStep, save }, ref) {
  const { data, isError, refetch } = useQuery({ queryKey: ["planning", "config"], queryFn: planningApi.getConfig });
  const form = useRef<PlanningFormHandle>(null);

  useImperativeHandle(ref, () => ({
    submit: async () => (form.current ? form.current.submit() : false),
  }));

  if (isError) {
    return (
      <div role="alert" className="text-sm text-content-muted">
        Couldn't load your planning settings.{" "}
        <button type="button" className="font-semibold text-accent hover:underline" onClick={() => void refetch()}>Retry</button>
      </div>
    );
  }
  if (!data) return <p className="text-sm text-content-subtle">Loading planning settings…</p>;

  return (
    <PlanningSettingsForm
      value={data}
      formRef={form}
      onSubmit={async (body) => {
        try {
          await planningApi.updateConfig(body);
          await save({ mark_step: thisStep, current_step: nextStep, step_meta: { horizon_weeks: body.horizon_weeks } });
        } catch (e) {
          toast.error(getErrorMessage(e, "Could not save the planning settings"));
          throw e;
        }
      }}
    />
  );
});
```

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/pages/onboarding/StepCalendar.test.tsx && npm run typecheck`
Expected: pass.

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/components/settings/PlanningSettingsForm.tsx
git commit -m "feat(planning-ui): one planning form; step 3 offers only settings SANKET uses

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/types/api.ts frontend/src/api/onboarding.ts frontend/src/components/settings/PlanningSettingsForm.tsx frontend/src/pages/onboarding/StepCalendar.tsx frontend/src/pages/onboarding/StepCalendar.test.tsx
```

---

### Task 8: The same form in Settings; Focus Profile loses its horizon

**Files:**
- Create: `frontend/src/components/settings/PlanningCard.tsx`, `frontend/src/components/settings/PlanningCard.test.tsx`
- Modify: `frontend/src/pages/Settings.tsx` (Industry tab), `frontend/src/components/settings/FocusProfileCard.tsx`

- [ ] **Step 1: Write the failing test**

Create `frontend/src/components/settings/PlanningCard.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getConfig: vi.fn(), updateConfig: vi.fn() }));
vi.mock("@/api/onboarding", () => ({ planningApi: api }));
import { PlanningCard } from "./PlanningCard";

const CONFIG = { horizon_weeks: 26, industry_default_horizon_weeks: 26, service_level: 0.97, review_cadence: "monthly", saved: false };
const renderCard = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PlanningCard /></QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  api.getConfig.mockResolvedValue(CONFIG);
  api.updateConfig.mockResolvedValue({ ...CONFIG, service_level: 0.95, saved: true });
});

it("edits the planning settings after onboarding", async () => {
  const user = userEvent.setup();
  renderCard();
  const level = await screen.findByRole("spinbutton", { name: "Service level (%)" });
  await user.clear(level);
  await user.type(level, "95");
  await user.click(screen.getByRole("button", { name: "Save planning settings" }));
  await waitFor(() => expect(api.updateConfig).toHaveBeenCalledWith({ horizon_weeks: 26, service_level: 0.95, review_cadence: "monthly" }));
});

it("tells people the defaults are what ordering already uses", async () => {
  renderCard();
  expect(await screen.findByText("Not saved yet — these are the values ordering uses today.")).toBeInTheDocument();
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `cd frontend && npx vitest run src/components/settings/PlanningCard.test.tsx`
Expected: FAIL — cannot resolve `./PlanningCard`.

- [ ] **Step 3: Implement**

Create `frontend/src/components/settings/PlanningCard.tsx`:

```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import toast from "react-hot-toast";
import { Save } from "@/components/ui/icons";
import { planningApi } from "@/api/onboarding";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { getErrorMessage } from "@/utils/errors";
import { PlanningSettingsForm, type PlanningFormHandle } from "./PlanningSettingsForm";

/** Settings → Industry: the same planning form onboarding uses. */
export function PlanningCard() {
  const qc = useQueryClient();
  const config = useQuery({ queryKey: ["planning", "config"], queryFn: planningApi.getConfig });
  const form = useRef<PlanningFormHandle>(null);
  const [error, setError] = useState<string | null>(null);
  const update = useMutation({
    mutationFn: planningApi.updateConfig,
    onSuccess: (saved) => {
      qc.setQueryData(["planning", "config"], saved);
      void qc.invalidateQueries({ queryKey: ["industry-profile"] });
      void qc.invalidateQueries({ queryKey: ["industry", "profile"] });
      toast.success("Planning settings saved");
    },
  });

  return (
    <Card title="Planning" description="What ordering and forecasting use for this workspace.">
      {config.isError ? (
        <p role="alert" className="text-sm text-content-muted">Couldn't load the planning settings.</p>
      ) : !config.data ? (
        <p className="text-sm text-content-subtle">Loading…</p>
      ) : (
        <div className="space-y-4">
          {!config.data.saved && (
            <p className="text-xs text-content-subtle">Not saved yet — these are the values ordering uses today.</p>
          )}
          <PlanningSettingsForm
            value={config.data}
            formRef={form}
            onSubmit={async (body) => {
              setError(null);
              try {
                await update.mutateAsync(body);
              } catch (e) {
                setError(getErrorMessage(e, "Could not save the planning settings"));
                throw e;
              }
            }}
          />
          {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
          <Button size="sm" icon={<Save size={14} aria-hidden="true" />} loading={update.isPending} onClick={() => void form.current?.submit()}>
            Save planning settings
          </Button>
        </div>
      )}
    </Card>
  );
}
```

In `frontend/src/pages/Settings.tsx` `IndustryTab`, render `<PlanningCard />` above
`<FocusProfileCard />` and import it.

In `frontend/src/components/settings/FocusProfileCard.tsx`: delete the `horizon` state, the
`setHorizon(...)` line in the effect, `horizonNum`/`horizonValid`, the horizon check in `save`,
`custom_horizon_weeks: horizonNum` in the mutation body, and the whole "Forecast horizon
(weeks)" `<div>`. Create `frontend/src/components/settings/FocusProfileCard.test.tsx` (no
test file exists for it yet) with:

```tsx
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("leaves the horizon to the Planning card", () => {
  const source = readFileSync("src/components/settings/FocusProfileCard.tsx", "utf8");
  expect(source).not.toMatch(/custom_horizon_weeks|focus-horizon/);
});
```

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/components/settings && npm run typecheck && npm run lint`
Expected: pass; lint 0 errors.

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/components/settings/PlanningCard.tsx frontend/src/components/settings/PlanningCard.test.tsx frontend/src/components/settings/FocusProfileCard.test.tsx
git commit -m "feat(settings): planning settings editable after onboarding; one horizon control

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/components/settings/PlanningCard.tsx frontend/src/components/settings/PlanningCard.test.tsx frontend/src/components/settings/FocusProfileCard.tsx frontend/src/components/settings/FocusProfileCard.test.tsx frontend/src/pages/Settings.tsx
```

---

### Task 9: Forecasts opens at the workspace horizon

**Files:**
- Modify: `frontend/src/pages/Forecasts.tsx`
- Test: `frontend/src/pages/Forecasts.horizon.test.tsx` (new)

- [ ] **Step 1: Write the failing test**

Create `frontend/src/pages/Forecasts.horizon.test.tsx`:

```tsx
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { horizonOptions } from "./Forecasts";

it("puts the workspace horizon first among the presets and marks it", () => {
  expect(horizonOptions("fashion", 26)).toEqual([
    { value: "4", label: "4w" },
    { value: "8", label: "8w" },
    { value: "12", label: "12w" },
    { value: "26", label: "26w · your plan" },
  ]);
  expect(horizonOptions("fashion", 20).map((o) => o.value)).toEqual(["4", "8", "12", "20", "26"]);
});

it("no longer hard-codes a recommended horizon that disagrees with the workspace", () => {
  const source = readFileSync("src/pages/Forecasts.tsx", "utf8");
  expect(source).not.toMatch(/matches seasonal sell-through planning cycle|recommended: true/);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `cd frontend && npx vitest run src/pages/Forecasts.horizon.test.tsx`
Expected: FAIL — `horizonOptions` is not exported.

- [ ] **Step 3: Implement**

In `frontend/src/pages/Forecasts.tsx`:

1. Delete `INDUSTRY_HORIZON_HINT`. In `HORIZON_PRESETS`, remove every `recommended: true`
   (keep labels and weeks) and change the type to `{ label: string; weeks: number }[]`.
2. Add and export:

```tsx
/** Presets plus the workspace's own horizon, which is marked and always present. */
export function horizonOptions(industry: IndustryCode, planWeeks: number | undefined) {
  const weeks = new Set(HORIZON_PRESETS[industry].map((p) => p.weeks));
  if (planWeeks) weeks.add(planWeeks);
  return [...weeks].sort((a, b) => a - b).map((w) => ({
    value: String(w),
    label: w === planWeeks ? `${w}w · your plan` : `${w}w`,
  }));
}
```

3. In `ChronosForecastPage`, replace the `presets`/`recommendedWeeks`/`useState` lines with:

```tsx
  const profile = useQuery({ queryKey: ["industry", "profile"], queryFn: industryApi.profile, staleTime: 5 * 60_000 });
  const planWeeks = profile.data?.effective_horizon;
  const [chosen, setHorizon] = useState<number | null>(null);
  const horizon = chosen ?? planWeeks ?? HORIZON_PRESETS[industry][1].weeks;
```

   (import `industryApi` from `@/api/industry` if not already imported).
4. Replace the horizon `SegmentedControl` options with `horizonOptions(industry, planWeeks)` and
   the hint paragraph with:

```tsx
                <p className="mt-2 text-xs text-content-subtle">
                  {planWeeks
                    ? `${planWeeks} weeks is your workspace's planning horizon. Change it in Settings → Industry.`
                    : "Planning horizon unavailable — showing industry presets."}
                </p>
```

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/pages/Forecasts && npm run typecheck`
Expected: pass (existing Forecasts tests too; update any that asserted "· recommended").

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/pages/Forecasts.horizon.test.tsx
git commit -m "fix(forecasts): open at the workspace's planning horizon

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/pages/Forecasts.tsx frontend/src/pages/Forecasts.horizon.test.tsx
```

---

### Task 10: Dashboard and Decisions count the same queue; history-aware copy

**Files:**
- Modify: `frontend/src/api/decisions.ts` (`DecisionListResponse.total`)
- Modify: `frontend/src/components/dashboard/PlanningBriefDashboard.tsx`
- Modify: `frontend/src/pages/Decisions.tsx`
- Test: `frontend/src/components/dashboard/PlanningBriefDashboard.test.tsx`, `frontend/src/pages/Decisions.test.tsx`

- [ ] **Step 1: Write the failing tests**

Append inside the main `describe` of `PlanningBriefDashboard.test.tsx` (after the test that
uses one decision; it calls `happyPath()` in its `beforeEach`):

```tsx
  it("counts the whole open queue, not the page it loaded", async () => {
    const decisions = await api.decisions();
    api.decisions.mockResolvedValue({ ...decisions, count: 1, total: 25, decisions: [{ id: "order-1", sku_id: "a", sku_code: "PRD-1",
      headline: "Order 20 units", recommended_units: 20, reasons: [], inputs: {}, economics: {} }] });
    renderDashboard();
    expect(await screen.findByText(/25 decisions need you/)).toBeInTheDocument();
  });

  it("does not ask for sales history the workspace already has", async () => {
    api.latest.mockResolvedValue({ stale: true, refresh: null, forecast: null });
    renderDashboard();
    expect(await screen.findByText("Your sales history is in. The first forecast starts on its own — open Forecasts to watch it or start it now.")).toBeInTheDocument();
    expect(screen.queryByText("Upload sales history to begin.")).not.toBeInTheDocument();
  });
```

(`happyPath` provides weekly history, so `hasHistory` is true.) Append to
`frontend/src/pages/Decisions.test.tsx` (it already defines `decision()`, `listOf()` and
`renderPage()`):

```tsx
it("says when the list shows only part of the queue", async () => {
  api.list.mockResolvedValue({ ...listOf([decision()]), count: 1, total: 240 });
  renderPage();
  expect(await screen.findByText("Showing 1 of 240 open decisions")).toBeInTheDocument();
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd frontend && npx vitest run src/components/dashboard/PlanningBriefDashboard.test.tsx src/pages/Decisions.test.tsx`
Expected: FAIL — headline shows "1 decision", the copy is "Upload sales history to begin.",
no "Showing … of …".

- [ ] **Step 3: Implement**

- `frontend/src/api/decisions.ts`: add `/** Every matching decision; `count` is this page. */ total: number;` to `DecisionListResponse`.
- `PlanningBriefDashboard.tsx`: after `const open = ...` add
  `const openTotal = decisions.data?.total ?? open.length;` and in the headline use
  `${openTotal} decision${openTotal === 1 ? "" : "s"} need you`. Replace the final `heroCopy`
  fallback `{ title: "No forecast yet", reason: "Upload sales history to begin." }` with
  `hasHistory ? { title: "No forecast yet", reason: "Your sales history is in. The first forecast starts on its own — open Forecasts to watch it or start it now." } : { title: "No forecast yet", reason: "Upload sales history to begin." }`
  (move the `hasHistory` line above `heroCopy` if needed).
- `Decisions.tsx`: under the page header, when `data && data.total > data.count`, render
  `<p className="text-xs text-content-subtle">Showing {data.count} of {data.total} open decisions</p>`
  (use the variable that holds the list response in that file).

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/components/dashboard src/pages/Decisions.test.tsx && npm run typecheck`
Expected: pass.

- [ ] **Step 5: Commit**

```bash
git commit -m "fix(dashboard): count the whole decision queue; no upload prompt when sales exist

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/api/decisions.ts frontend/src/components/dashboard/PlanningBriefDashboard.tsx frontend/src/components/dashboard/PlanningBriefDashboard.test.tsx frontend/src/pages/Decisions.tsx frontend/src/pages/Decisions.test.tsx
```

---

### Task 11: Inventory filter shows its counts

**Files:**
- Modify: `frontend/src/api/inventory.ts`, `frontend/src/pages/Inventory.tsx`
- Test: `frontend/src/pages/Inventory.test.tsx`

- [ ] **Step 1: Write the failing test**

Append to `frontend/src/pages/Inventory.test.tsx` (it defines `payload()` and `renderPage()`;
`SegmentedControl` options have `role="radio"`):

```tsx
it("shows how many SKUs each attention option holds", async () => {
  api.overview.mockResolvedValue({ ...payload(), attention_counts: { needs: 7, excess: 2, unknown: 3 } });
  renderPage();
  expect(await screen.findByRole("radio", { name: "Needs stock (7)" })).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "Overstock (2)" })).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "Missing data (3)" })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `cd frontend && npx vitest run src/pages/Inventory.test.tsx`
Expected: FAIL — labels have no counts.

- [ ] **Step 3: Implement**

- `frontend/src/api/inventory.ts`: add
  `/** SKUs needing attention within the current search and location (server rule). */ attention_counts?: { needs: number; excess: number; unknown: number };`
  to `InventoryOverview`.
- `frontend/src/pages/Inventory.tsx`: build the options as

```tsx
const counted = (label: string, n: number | undefined) => (n === undefined ? label : `${label} (${fmt(n)})`);
const attentionOptions = [
  { value: "all", label: "All" },
  { value: "needs", label: counted("Needs stock", data?.attention_counts?.needs) },
  { value: "excess", label: counted("Overstock", data?.attention_counts?.excess) },
  { value: "unknown", label: counted("Missing data", data?.attention_counts?.unknown) },
];
```

  and pass `options={attentionOptions}` to the Attention `SegmentedControl`. Add a comment above
  `storeStatus` that it mirrors `backend/app/services/stock_attention.location_attention`.

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/pages/Inventory.test.tsx && npm run typecheck`
Expected: pass.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(inventory): the attention filter shows how many SKUs each option holds

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/api/inventory.ts frontend/src/pages/Inventory.tsx frontend/src/pages/Inventory.test.tsx
```

---

### Task 12: An outdated forecast failure clears and retries once

**Files:**
- Modify: `frontend/src/api/forecasts.ts`, `frontend/src/hooks/usePersistedForecast.ts`
- Test: `frontend/src/hooks/usePersistedForecast.test.tsx`

- [ ] **Step 1: Write the failing tests**

Append to `frontend/src/hooks/usePersistedForecast.test.tsx`:

```tsx
it("retries on its own once new data makes a failed forecast outdated", async () => {
  api.latest.mockResolvedValue({ forecast: null, stale: true, refresh_outdated: true,
    refresh: { id: "old", status: "failed", industry: "fashion", error: "No sales history", horizon_weeks: 12 } });
  api.refresh.mockReturnValue(new Promise(() => {}));
  const { result } = renderHook(() => usePersistedForecast({ horizon: 12 }), { wrapper });
  await waitFor(() => expect(api.refresh).toHaveBeenCalledTimes(1));
  expect(result.current.refreshError).toBeNull();
});

it("still shows a failure on the current data and does not loop", async () => {
  api.latest.mockResolvedValue({ forecast: null, stale: true, refresh_outdated: false,
    refresh: { id: "now", status: "failed", industry: "fashion", error: "No sales history", horizon_weeks: 12 } });
  const { result } = renderHook(() => usePersistedForecast({ horizon: 12 }), { wrapper });
  await waitFor(() => expect(result.current.refreshError).toBe("No sales history"));
  expect(api.refresh).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd frontend && npx vitest run src/hooks/usePersistedForecast.test.tsx`
Expected: the first new test FAILS (no refresh call; error shown).

- [ ] **Step 3: Implement**

- `frontend/src/api/forecasts.ts`: add `/** The latest job failed on inputs that have since changed. */ refresh_outdated?: boolean;` to `LatestForecastResponse`.
- `usePersistedForecast.ts`:
  1. After `const waitingForOtherIndustry = ...` add
     `const outdatedFailure = !foreignRefresh && saved?.refresh?.status === "failed" && Boolean(saved?.refresh_outdated);`
  2. In the effect, change the key to
     ``const key = `${tenant}:${industry}:${saved.forecast?.run_id ?? "none"}:${horizon}:${outdatedFailure ? `after-${saved.refresh?.id}` : "current"}`;``
  3. Change `(!foreignRefresh && saved.refresh?.status === "failed")` in the early-return
     condition to `(!foreignRefresh && saved.refresh?.status === "failed" && !outdatedFailure)`.
  4. Change the `refreshError` expression's second branch to
     `!foreignRefresh && saved?.refresh?.status === "failed" && !outdatedFailure ? saved.refresh.error || "Forecast refresh failed" : null`.
  5. Add `outdatedFailure` to the effect's dependency array.

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/hooks/usePersistedForecast.test.tsx src/components/dashboard src/pages/Forecasts && npm run typecheck`
Expected: pass.

- [ ] **Step 5: Commit**

```bash
git commit -m "fix(forecasts): an outdated failure clears and the forecast retries once

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/api/forecasts.ts frontend/src/hooks/usePersistedForecast.ts frontend/src/hooks/usePersistedForecast.test.tsx
```

---

### Task 13: Verification and live QA

- [ ] **Step 1: Full checks** — `cd frontend && npm run typecheck && npm run lint && npm test`
  (background) and `cd backend && uv run pytest -q` (background). Report the real totals; only
  the known `tests/test_repository_secret_policy.py` failure may remain.
- [ ] **Step 2: Review the diff against the spec** — `git diff <first C commit>^..HEAD`; check
  every spec section 1–9 has a passing test; fix gaps test-first.
- [ ] **Step 3: Live QA on `sanket_fashion_qa`** — start the stack exactly as in the B plan's
  Task 17 Step 2 and prove it. In the in-app Browser pane, with the `atelier-kora-trial-qa`
  workspace from B: onboarding Step 3 shows 26 weeks / 97 % / Every month and "Weeks run Monday
  to Sunday."; Settings → Industry shows the Planning card and no horizon in Focus Profile;
  saving 95 % weekly then refreshing decisions changes `inputs.service_level` on a decision to
  0.95; Forecasts opens at "26w · your plan"; Dashboard headline count equals the Decisions
  total; Inventory filter labels show counts and a filtered location's rows all read "Needs
  stock soon" or "Running low"; after a catalogue-only import followed by a sales import, the
  forecast error clears and a new refresh starts without clicking Retry. Save screenshots to
  `docs/audit/2026-11-28-planning-settings/` and write its `README.md` like B's.
- [ ] **Step 4: Commit the QA evidence**

```bash
git add -- docs/audit/2026-11-28-planning-settings
git commit -m "docs(audit): live QA of one set of planning settings

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- docs/audit/2026-11-28-planning-settings
```
