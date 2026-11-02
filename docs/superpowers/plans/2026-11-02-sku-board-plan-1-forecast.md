# SKU board plan 1: ranking, advice and the Forecast page

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Forecast page's six large SKU cards with three sections (Good, Mid, Low) of compact cards that show a small chart, what to do, and a "Why this advice?" pop-up.

**Architecture:** Two pure Python modules decide the group (`sku_performance`) and the wording (`sku_advice`). `forecast_board` ranks every SKU cheaply, then loads history, forecast and coverage only for the SKUs on the page. The React board calls one route for the page and one for the pop-up.

**Tech Stack:** FastAPI, SQLAlchemy async, PostgreSQL RLS, pytest with testcontainers (Docker must be running), React 18, TanStack Query, Vitest, inline SVG.

**Spec:** `docs/superpowers/specs/2026-11-02-sku-performance-board-and-warehouse-views-design.md`

Plans 2 to 4 (`2026-11-02-sku-board-plan-2-hybrid.md`, `-plan-3-sales.md`, `-plan-4-inventory.md`) build on this one. Run them in order.

## Global Constraints

- Top 20% Good, next 50% Mid, bottom 30% Low, by units sold per week over 90 days.
- Below 5 ranked SKUs the board shows one list headed "Not enough SKUs to compare yet".
- Fail honestly: stock missing or stale is never treated as zero, and no synthetic numbers appear anywhere.
- Tenant data uses `db.session(str(tenant_id))`. Never a superuser connection in application code.
- Icons come from `frontend/src/components/ui/icons.tsx` only.
- Group state is an icon plus a word, never colour alone.
- No AI model writes the explanation text or numbers.
- Plain language in everything a user reads. No "P50", "z-score" or "service level" on cards or in the pop-up.
- **Commits:** always `git commit -m "..." -- <paths>`. Never `git add -A`, never `git commit -a`, never stash or reset in this checkout. `backups/backend.env.before-timeout` is staged by the user and must stay out of every commit.
- **Files that stay uncommitted:** these already held other uncommitted work before this plan started, so edit them but leave them out of commits, and list them in your task report: `backend/app/main.py`, `backend/app/routers/export.py`, `backend/app/routers/forecasts.py`, `backend/app/services/decision_builder.py`, `backend/app/services/locations.py`, `backend/app/services/persisted_forecasts.py`, `backend/app/services/buying_sheet_loader.py`, `backend/tests/test_buying_sheet_loader.py`, `frontend/src/api/export.ts`, `frontend/DESIGN.md`, `frontend/e2e/planning-fixture.ts`.

## File map

| File | Responsibility |
|---|---|
| Create `backend/app/services/sku_performance.py` | Pure ranking rules |
| Create `backend/app/services/sales_window.py` | The 90-day sales query and all-time first sale |
| Modify `backend/app/services/buying_sheet_loader.py` | Use the shared query |
| Modify `backend/app/services/locations.py` | `display_name`, `location_noun` |
| Create `backend/app/services/sku_advice.py` | Pure advice states and wording |
| Modify `backend/app/services/decision_builder.py` | Record `decisions_refreshed_at` |
| Modify `backend/app/services/persisted_forecasts.py` | Refresh decisions after a forecast |
| Create `backend/app/services/forecast_board.py` | Rank all SKUs, build cards |
| Create `backend/app/services/sku_explanation.py` | Pure pop-up wording and working |
| Create `backend/app/services/forecast_board_why.py` | Pop-up data |
| Create `backend/app/services/forecast_board_export.py` | Excel workbook |
| Create `backend/app/routers/forecast_board.py` | Board routes |
| Modify `backend/app/main.py`, `backend/app/routers/export.py` | Wire routes |
| Create `backend/tests/board_fixtures.py` and `test_*` files | Tests |
| Create `frontend/src/api/forecastBoard.ts` | Client types and calls |
| Create `frontend/src/components/forecast-board/*` | Board UI |
| Modify `frontend/src/pages/Forecasts.tsx` and its test | Use the board |

---

### Task 1: Ranking rules

**Files:**
- Create: `backend/app/services/sku_performance.py`
- Test: `backend/tests/test_sku_performance.py`

**Interfaces:**
- Produces: `SkuSales(sku_id: str, units_90: float, first_sale: datetime | None, available_units: float, created_at: datetime | None)`, `SkuRank(group: str, units_per_week: float, faster_than_pct: int | None = None, no_recent_sales: bool = False)`, `Ranking(ranks: dict[str, SkuRank], ranked_count: int, hidden_no_stock_no_sales: int)` with property `too_few: bool`, and `rank_skus(rows: Iterable[SkuSales], now: datetime) -> Ranking`.

- [ ] **Step 1: Write the failing test**

```python
"""Good / Mid / Low rules (SKU board spec section 3)."""
from datetime import UTC, datetime, timedelta

from app.services.sku_performance import SkuSales, rank_skus, sales_speed

NOW = datetime(2026, 11, 2, tzinfo=UTC)
OLD = NOW - timedelta(days=300)


def sold(sku, units, first=OLD, stock=5.0):
    return SkuSales(sku, units, first, stock, OLD)


def groups(ranking):
    return {sku: rank.group for sku, rank in ranking.ranks.items()}


def test_ten_skus_split_twenty_fifty_thirty():
    rows = [sold(f"s{i}", 100 - i * 10) for i in range(10)]
    result = groups(rank_skus(rows, NOW))
    assert [result[f"s{i}"] for i in range(10)] == ["good"] * 2 + ["mid"] * 5 + ["low"] * 3


def test_tied_skus_share_a_group_across_the_boundary():
    rows = [sold("a", 90), sold("b", 50), sold("c", 50), *[sold(f"s{i}", 10 - i) for i in range(7)]]
    result = groups(rank_skus(rows, NOW))
    assert result["b"] == result["c"] == "good"


def test_a_new_sku_is_not_ranked_low():
    ranking = rank_skus([*[sold(f"s{i}", 100 - i) for i in range(6)],
                         sold("fresh", 1, first=NOW - timedelta(days=10))], NOW)
    assert ranking.ranks["fresh"].group == "new"
    assert ranking.ranked_count == 6


def test_never_sold_new_sku_is_new_by_creation_date():
    fresh = SkuSales("fresh", 0, None, 4.0, NOW - timedelta(days=3))
    assert rank_skus([fresh], NOW).ranks["fresh"].group == "new"


def test_dead_stock_is_low_and_does_not_count_towards_the_percentages():
    rows = [*[sold(f"s{i}", 100 - i * 10) for i in range(10)], *[sold(f"d{i}", 0) for i in range(30)]]
    ranking = rank_skus(rows, NOW)
    assert ranking.ranked_count == 10
    assert ranking.ranks["d0"].group == "low"
    assert ranking.ranks["d0"].no_recent_sales is True
    assert sum(g == "good" for g in groups(ranking).values()) == 2


def test_no_sales_and_no_stock_is_left_off_and_counted():
    ranking = rank_skus([sold("gone", 0, stock=0)], NOW)
    assert "gone" not in ranking.ranks
    assert ranking.hidden_no_stock_no_sales == 1


def test_too_few_ranked_skus_is_flagged():
    assert rank_skus([sold(f"s{i}", 10 + i) for i in range(4)], NOW).too_few is True
    assert rank_skus([sold(f"s{i}", 10 + i) for i in range(5)], NOW).too_few is False


def test_speed_uses_a_minimum_of_four_weeks_and_a_maximum_of_ninety_days():
    assert sales_speed(40, NOW - timedelta(days=35), NOW) == 8
    assert round(sales_speed(90, OLD, NOW), 2) == 7.0


def test_faster_than_counts_only_strictly_slower_skus():
    rows = [sold("a", 30), sold("b", 20), sold("c", 20), sold("d", 10)]
    ranks = rank_skus(rows, NOW).ranks
    assert ranks["a"].faster_than_pct == 75
    assert ranks["b"].faster_than_pct == 25
    assert ranks["d"].faster_than_pct == 0
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_sku_performance.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.services.sku_performance'`

- [ ] **Step 3: Write the implementation**

```python
"""Good / Mid / Low sales-speed groups (SKU board spec section 3). Pure: no database."""
from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

WINDOW_DAYS = 90
MIN_WEEKS = 4.0
MAX_WEEKS = WINDOW_DAYS / 7
NEW_SKU_DAYS = 28
MIN_RANKED = 5
GOOD_CUTOFF = 0.20
MID_CUTOFF = 0.70


@dataclass(frozen=True, slots=True)
class SkuSales:
    sku_id: str
    units_90: float
    first_sale: datetime | None
    available_units: float
    created_at: datetime | None


@dataclass(frozen=True, slots=True)
class SkuRank:
    group: str
    units_per_week: float
    faster_than_pct: int | None = None
    no_recent_sales: bool = False


@dataclass(frozen=True, slots=True)
class Ranking:
    ranks: dict[str, SkuRank]
    ranked_count: int
    hidden_no_stock_no_sales: int

    @property
    def too_few(self) -> bool:
        return self.ranked_count < MIN_RANKED


def _utc(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def sales_speed(units_90: float, first_sale: datetime | None, now: datetime) -> float:
    """Units a week over the window, held between 4 weeks and the full 90 days."""
    weeks = (now - _utc(first_sale)).total_seconds() / (7 * 86400) if first_sale else MAX_WEEKS
    return units_90 / min(MAX_WEEKS, max(MIN_WEEKS, weeks))


def _is_new(row: SkuSales, now: datetime) -> bool:
    started = row.first_sale or row.created_at
    return started is not None and _utc(started) > now - timedelta(days=NEW_SKU_DAYS)


def rank_skus(rows: Iterable[SkuSales], now: datetime) -> Ranking:
    ranks: dict[str, SkuRank] = {}
    sold: list[tuple[float, SkuSales]] = []
    hidden = 0
    for row in rows:
        if _is_new(row, now):
            ranks[row.sku_id] = SkuRank("new", sales_speed(row.units_90, row.first_sale, now))
        elif row.units_90 > 0:
            sold.append((sales_speed(row.units_90, row.first_sale, now), row))
        elif row.available_units > 0:
            ranks[row.sku_id] = SkuRank("low", 0.0, no_recent_sales=True)
        else:
            hidden += 1

    sold.sort(key=lambda item: -item[0])
    count = len(sold)
    first_at: dict[float, int] = {}
    last_at: dict[float, int] = {}
    for index, (speed, _) in enumerate(sold):
        first_at.setdefault(speed, index)
        last_at[speed] = index
    for speed, row in sold:
        position = first_at[speed] / count
        group = "good" if position < GOOD_CUTOFF else "mid" if position < MID_CUTOFF else "low"
        slower = count - last_at[speed] - 1
        ranks[row.sku_id] = SkuRank(group, speed, round(slower / count * 100))
    return Ranking(ranks, count, hidden)
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && uv run pytest tests/test_sku_performance.py -v`
Expected: 9 passed

- [ ] **Step 5: Commit**

```bash
git add backend/app/services/sku_performance.py backend/tests/test_sku_performance.py
git commit -m "feat(board): rank SKUs into good, mid and low by sales speed" -- backend/app/services/sku_performance.py backend/tests/test_sku_performance.py
```

---

### Task 2: Shared sales query

**Files:**
- Create: `backend/app/services/sales_window.py`
- Modify: `backend/app/services/buying_sheet_loader.py:64-83`
- Test: `backend/tests/test_sales_window.py`

**Interfaces:**
- Produces: `sku_sales_windows(session, tenant_id, industry: IndustryCode, now) -> dict[UUID, Row]` where each row has `.units_90`, `.sold`, `.first_sale` (first sale inside the window). `first_sales(session, tenant_id, industry: IndustryCode, now) -> dict[UUID, datetime]` is the all-time first sale.

- [ ] **Step 1: Write the failing test**

```python
from datetime import UTC, datetime, timedelta

from test_buying_sheet_loader import seed

from app.models.enums import IndustryCode
from app.models.sales import HistoricalSale
from app.services.sales_window import first_sales, sku_sales_windows


async def test_window_counts_ninety_days_and_first_sale_is_all_time(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids = await seed(session, tenant, count=1, forecast=False, stock=False, now=now)
        old = now - timedelta(days=200)
        session.add(HistoricalSale(tenant_id=tenant, industry="fashion", sku_id=ids[0], sale_time=old, units_sold=500))
        await session.flush()
        windows = await sku_sales_windows(session, tenant, IndustryCode.fashion, now)
        firsts = await first_sales(session, tenant, IndustryCode.fashion, now)
    assert float(windows[ids[0]].units_90) == 26  # 20 + 6; the sale dated tomorrow is excluded.
    assert firsts[ids[0]] == old
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_sales_window.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.services.sales_window'`

- [ ] **Step 3: Write `sales_window.py`**

```python
"""Per-SKU sales windows shared by the Buying Sheet and the SKU board."""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import IndustryCode
from app.models.sales import HistoricalSale


async def sku_sales_windows(
    session: AsyncSession, tenant_id: UUID, industry: IndustryCode, now: datetime
) -> dict[UUID, Any]:
    rows = (
        await session.execute(
            select(
                HistoricalSale.sku_id,
                func.sum(HistoricalSale.units_sold).label("units_90"),
                func.sum(HistoricalSale.units_sold)
                .filter(HistoricalSale.sale_time >= now - timedelta(days=30))
                .label("sold"),
                func.min(HistoricalSale.sale_time).label("first_sale"),
            )
            .where(
                HistoricalSale.tenant_id == tenant_id,
                HistoricalSale.industry == industry,
                HistoricalSale.sale_time >= now - timedelta(days=90),
                HistoricalSale.sale_time <= now,
            )
            .group_by(HistoricalSale.sku_id)
        )
    ).all()
    return {r.sku_id: r for r in rows}


async def first_sales(
    session: AsyncSession, tenant_id: UUID, industry: IndustryCode, now: datetime
) -> dict[UUID, datetime]:
    """The all-time first sale. ``sku_sales_windows`` only sees the last 90 days."""
    rows = (
        await session.execute(
            select(HistoricalSale.sku_id, func.min(HistoricalSale.sale_time).label("first_sale"))
            .where(
                HistoricalSale.tenant_id == tenant_id,
                HistoricalSale.industry == industry,
                HistoricalSale.sale_time <= now,
            )
            .group_by(HistoricalSale.sku_id)
        )
    ).all()
    return {r.sku_id: r.first_sale for r in rows}
```

- [ ] **Step 4: Point the Buying Sheet at it**

In `backend/app/services/buying_sheet_loader.py`, replace the whole `sales = (await session.execute(select(HistoricalSale.sku_id, ... .group_by(HistoricalSale.sku_id))).all()` statement and the `sales_by_sku = {r.sku_id: r for r in sales}` line after it with:

```python
    sales_by_sku = await sku_sales_windows(session, tenant_id, ind, now)
```

Add `from app.services.sales_window import sku_sales_windows` to the imports. Remove `timedelta` and `func` imports only if ruff reports them unused.

- [ ] **Step 5: Run both test files**

Run: `cd backend && uv run pytest tests/test_sales_window.py tests/test_buying_sheet_loader.py tests/test_buying_sheet.py -v`
Expected: all pass. The Buying Sheet behaves exactly as before.

- [ ] **Step 6: Commit**

```bash
git add backend/app/services/sales_window.py backend/tests/test_sales_window.py
git commit -m "feat(board): share the 90-day sales query" -- backend/app/services/sales_window.py backend/tests/test_sales_window.py
```

`buying_sheet_loader.py` stays uncommitted (Global Constraints).

---

### Task 3: Warehouse names

**Files:**
- Modify: `backend/app/services/locations.py`
- Test: `backend/tests/test_location_names.py`

**Interfaces:**
- Produces: `display_name(code: str, name: str | None) -> str` and `location_noun(locations: Iterable[Location]) -> str`, returning `"warehouse"`, `"store"` or `"location"`.

- [ ] **Step 1: Write the failing test**

```python
from types import SimpleNamespace

from app.services.locations import display_name, location_noun


def loc(kind, active=True):
    return SimpleNamespace(kind=kind, is_active=active)


def test_display_name_tidies_a_raw_code():
    assert display_name("delhi-saket", "delhi-saket") == "Delhi Saket"
    assert display_name("main_store", None) == "Main Store"


def test_display_name_keeps_a_real_name():
    assert display_name("hyd central", "HYD Central") == "HYD Central"


def test_noun_is_warehouse_unless_stores_are_confirmed():
    assert location_noun([loc("unconfirmed"), loc("unconfirmed")]) == "warehouse"
    assert location_noun([loc("warehouse"), loc("unconfirmed")]) == "warehouse"
    assert location_noun([loc("store"), loc("store")]) == "store"
    assert location_noun([loc("store"), loc("warehouse")]) == "location"
    assert location_noun([loc("store"), loc("warehouse", active=False)]) == "store"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_location_names.py -v`
Expected: FAIL with `ImportError: cannot import name 'display_name'`

- [ ] **Step 3: Add the functions**

Add `import re` and `from collections.abc import Iterable` to the imports in `backend/app/services/locations.py`, then add below `normalize_code`:

```python
def display_name(code: str, name: str | None) -> str:
    """The stored name, or a tidied code while the name is still the raw code."""
    if name and name != code:
        return name
    return " ".join(part.capitalize() for part in re.split(r"[-_\s]+", code) if part)


def location_noun(locations: Iterable[Location]) -> str:
    """The word pages use: confirmed stores are stores, a mix is a location."""
    kinds = {str(location.kind) for location in locations if location.is_active}
    if "store" not in kinds:
        return "warehouse"
    return "store" if kinds == {"store"} else "location"
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && uv run pytest tests/test_location_names.py tests/test_locations_service.py -v`
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add backend/tests/test_location_names.py
git commit -m "test(locations): cover display names and the location noun" -- backend/tests/test_location_names.py
```

`locations.py` stays uncommitted (Global Constraints).

---

### Task 4: Advice wording

**Files:**
- Create: `backend/app/services/sku_advice.py`
- Test: `backend/tests/test_sku_advice.py`

**Interfaces:**
- Consumes: `SkuRank` from Task 1.
- Produces: `DecisionView`, `Advice`, `advise(...)`, `describe(decision, min_confidence) -> Advice`, `primary(decisions) -> DecisionView | None`, `with_cover(advice, cover_days) -> Advice`, `summary_bucket(advice) -> str | None`, `needs_action(advice) -> bool`, `sort_key(advice) -> int`.

- [ ] **Step 1: Write the failing test**

```python
from datetime import UTC, datetime

from app.services.sku_advice import (
    Advice,
    DecisionView,
    advise,
    needs_action,
    sort_key,
    summary_bucket,
    with_cover,
)
from app.services.sku_performance import SkuRank

GOOD = SkuRank("good", 20.0, 80)
DEAD = SkuRank("low", 0.0, no_recent_sales=True)


def order(units=140, urgency="high", confidence=80, **inputs):
    return DecisionView(id="d1", kind="purchase_order", urgency=urgency, confidence=confidence, units=units,
                        inputs={"days_of_cover": 9.2, "lead_time_days": 14, **inputs}, economics={})


def run(rank=GOOD, decisions=(), decided=None, blocked=None, available=10.0):
    return advise(rank=rank, decisions=list(decisions), decided=decided, blocked_reason=blocked,
                  available_units=available, min_confidence=60)


def test_urgent_order_says_this_week_and_explains_the_gap():
    advice = run(decisions=[order()])
    assert advice.state == "act"
    assert advice.text == "Order 140 units this week"
    assert advice.note == "Stock lasts 9 days, supplier takes 14"


def test_low_confidence_order_is_a_check():
    advice = run(decisions=[order(confidence=40)])
    assert advice.state == "check"
    assert advice.text == "Check before ordering"
    assert "40 out of 100" in advice.note


def test_most_urgent_decision_wins_and_the_rest_are_counted():
    move = DecisionView(id="d2", kind="transfer", urgency="critical", confidence=80, units=30,
                        inputs={}, economics={}, destination="Pune", source="Delhi")
    advice = run(decisions=[order(urgency="normal"), move])
    assert advice.text == "Move 30 units to Pune"
    assert advice.note == "From Delhi, which has extra"
    assert advice.more_actions == 1


def test_safety_stock_changes_never_reach_the_card():
    update = DecisionView(id="d3", kind="safety_stock_update", urgency="low", confidence=80, units=5,
                          inputs={}, economics={})
    assert run(decisions=[update]).state == "none"


def test_excess_names_the_money_when_known():
    excess = DecisionView(id="d4", kind="excess_stock", urgency="low", confidence=80, units=0, inputs={},
                          economics={"excess_units": 120.0, "capital_locked": 84000.0, "currency": "INR"})
    advice = run(decisions=[excess])
    assert advice.text == "Stop reordering"
    assert advice.note == "120 units extra, INR 84,000 stuck in stock"


def test_blocked_beats_no_action():
    advice = run(blocked="Stock was last updated 40 days ago.")
    assert advice.state == "blocked"
    assert advice.text == "Can't advise yet"
    assert advice.note == "Stock was last updated 40 days ago."


def test_dead_stock_gets_the_card_only_advice():
    advice = run(rank=DEAD, available=45.0)
    assert (advice.state, advice.kind) == ("act", "no_sales")
    assert advice.text == "Clear or stop stocking"
    assert advice.note == "45 units left, none sold in 90 days"
    assert advice.decision_id is None


def test_decided_reports_what_the_user_did():
    done = DecisionView(id="d5", kind="purchase_order", urgency="high", confidence=80, units=10, inputs={},
                        economics={}, status="accepted", decided_at=datetime(2026, 11, 2, tzinfo=UTC))
    advice = run(decided=done)
    assert advice.state == "decided"
    assert advice.text == "You accepted this order on 2 Nov"


def test_no_action_gains_cover_later():
    advice = with_cover(run(), 52.4)
    assert (advice.state, advice.text, advice.note) == ("none", "No action needed", "Stock lasts 52 days")
    assert with_cover(run(), None).note == ""


def test_buckets_and_action_flags():
    assert summary_bucket(run(decisions=[order()])) == "order"
    assert summary_bucket(run(blocked="x")) == "needs_check"
    assert summary_bucket(run()) is None
    assert needs_action(run(decisions=[order()])) is True
    assert needs_action(run()) is False


def test_sort_puts_urgent_action_first_and_no_action_last():
    urgent = run(decisions=[order(urgency="critical")])
    normal = run(decisions=[order(urgency="normal")])
    check = run(decisions=[order(confidence=10)])
    blocked = run(blocked="x")
    none = run()
    ordered = sorted([none, blocked, check, normal, urgent], key=sort_key)
    assert ordered == [urgent, normal, check, blocked, none]
    assert isinstance(urgent, Advice)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_sku_advice.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.services.sku_advice'`

- [ ] **Step 3: Write the implementation**

```python
"""What a SKU card tells the user to do (SKU board spec section 4). Pure: no database."""
from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import datetime

from app.services.sku_performance import SkuRank

ACTION_KINDS = ("purchase_order", "allocation", "transfer", "excess_stock")
_URGENCY = {"critical": 0, "high": 1, "normal": 2, "low": 3}
_STATE_RANK = {"check": 4, "blocked": 5, "decided": 6, "none": 7}
_DECIDED_NOUN = {"purchase_order": "order", "allocation": "transfer", "transfer": "move",
                 "excess_stock": "advice"}


@dataclass(frozen=True, slots=True)
class DecisionView:
    id: str
    kind: str
    urgency: str
    confidence: int
    units: int
    inputs: dict = field(default_factory=dict)
    economics: dict = field(default_factory=dict)
    destination: str | None = None
    source: str | None = None
    status: str = "open"
    decided_at: datetime | None = None


@dataclass(frozen=True, slots=True)
class Advice:
    state: str
    text: str
    note: str = ""
    kind: str | None = None
    urgency: str | None = None
    more_actions: int = 0
    decision_id: str | None = None


def _order_text(units: int, urgency: str) -> str:
    if urgency in ("critical", "high"):
        return f"Order {units:,} units this week"
    return f"Plan an order of {units:,} units" if urgency == "low" else f"Order {units:,} units"


def _order_note(inputs: dict) -> str:
    days, lead = inputs.get("days_of_cover"), inputs.get("lead_time_days")
    takes = f"supplier takes {lead}" + (" (assumed)" if inputs.get("lead_time_assumed") else "")
    return f"Stock lasts {days:.0f} days, {takes}" if days is not None else takes.capitalize()


def _excess_note(economics: dict) -> str:
    note = f"{economics.get('excess_units', 0):,.0f} units extra"
    capital = economics.get("capital_locked")
    return f"{note}, {economics.get('currency', 'INR')} {capital:,.0f} stuck in stock" if capital else note


def describe(decision: DecisionView, min_confidence: int) -> Advice:
    common = {"kind": decision.kind, "urgency": decision.urgency, "decision_id": decision.id}
    if decision.kind == "purchase_order":
        if decision.confidence < min_confidence:
            return Advice("check", "Check before ordering",
                          f"Forecast data score is {decision.confidence} out of 100, so confirm "
                          f"before ordering {decision.units:,} units", **common)
        return Advice("act", _order_text(decision.units, decision.urgency), _order_note(decision.inputs), **common)
    if decision.kind == "allocation":
        return Advice("act", f"Send {decision.units:,} units to {decision.destination}", f"From {decision.source}", **common)
    if decision.kind == "transfer":
        return Advice("act", f"Move {decision.units:,} units to {decision.destination}",
                      f"From {decision.source}, which has extra", **common)
    return Advice("act", "Stop reordering", _excess_note(decision.economics), **common)


def primary(decisions: list[DecisionView]) -> DecisionView | None:
    actions = [d for d in decisions if d.kind in ACTION_KINDS]
    return min(actions, key=lambda d: (_URGENCY.get(d.urgency, 9), ACTION_KINDS.index(d.kind)), default=None)


def advise(*, rank: SkuRank, decisions: list[DecisionView], decided: DecisionView | None,
           blocked_reason: str | None, available_units: float, min_confidence: int) -> Advice:
    top = primary(decisions)
    if top is not None:
        count = sum(d.kind in ACTION_KINDS for d in decisions)
        return replace(describe(top, min_confidence), more_actions=count - 1)
    if blocked_reason:
        return Advice("blocked", "Can't advise yet", blocked_reason)
    if rank.no_recent_sales:
        return Advice("act", "Clear or stop stocking", f"{available_units:,.0f} units left, none sold in 90 days",
                      kind="no_sales", urgency="low")
    if decided is not None and decided.decided_at is not None:
        verb = "accepted" if decided.status == "accepted" else "dismissed"
        noun = _DECIDED_NOUN.get(decided.kind, "advice")
        when = f"{decided.decided_at.day} {decided.decided_at:%b}"
        return Advice("decided", f"You {verb} this {noun} on {when}", kind=decided.kind, decision_id=decided.id)
    return Advice("none", "No action needed")


def with_cover(advice: Advice, cover_days: float | None) -> Advice:
    if advice.state != "none" or cover_days is None:
        return advice
    return replace(advice, note=f"Stock lasts {cover_days:.0f} days")


def summary_bucket(advice: Advice) -> str | None:
    if advice.state in ("check", "blocked"):
        return "needs_check"
    if advice.state != "act":
        return None
    if advice.kind == "purchase_order":
        return "order"
    return "move" if advice.kind in ("allocation", "transfer") else "excess"


def needs_action(advice: Advice) -> bool:
    return advice.state in ("act", "check", "blocked")


def sort_key(advice: Advice) -> int:
    if advice.state == "act":
        return _URGENCY.get(advice.urgency or "low", 3)
    return _STATE_RANK[advice.state]
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && uv run pytest tests/test_sku_advice.py -v`
Expected: 11 passed

- [ ] **Step 5: Commit**

```bash
git add backend/app/services/sku_advice.py backend/tests/test_sku_advice.py
git commit -m "feat(board): turn decisions into plain card advice" -- backend/app/services/sku_advice.py backend/tests/test_sku_advice.py
```

---

### Task 5: Keep advice current

**Files:**
- Modify: `backend/app/services/decision_builder.py` (`refresh`, near the end of the file)
- Modify: `backend/app/services/persisted_forecasts.py`
- Test: `backend/tests/test_decisions_after_forecast.py`

**Interfaces:**
- Produces: `run.metrics["decisions_refreshed_at"]` (ISO string), and `refresh_decisions_after_forecast(db, tenant_id: str, industry: str) -> None` in `persisted_forecasts.py`, which never raises.

- [ ] **Step 1: Write the failing test**

```python
from datetime import UTC, datetime

from sqlalchemy import select
from test_buying_sheet_loader import seed

from app.models.forecast import ForecastRun
from app.services import decision_builder
from app.services.persisted_forecasts import refresh_decisions_after_forecast


async def test_refresh_records_when_decisions_ran(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed(session, tenant, now=now)
    await refresh_decisions_after_forecast(app_role_db, str(tenant), "fashion")
    async with app_role_db.session(str(tenant)) as session:
        run = await session.scalar(select(ForecastRun).where(ForecastRun.tenant_id == tenant))
        assert datetime.fromisoformat(run.metrics["decisions_refreshed_at"]) >= now


async def test_a_failed_refresh_does_not_fail_the_forecast(app_role_db, make_tenant, monkeypatch):
    tenant = await make_tenant()

    async def boom(*args, **kwargs):
        raise RuntimeError("decisions failed")

    monkeypatch.setattr(decision_builder, "refresh", boom)
    await refresh_decisions_after_forecast(app_role_db, str(tenant), "fashion")
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_decisions_after_forecast.py -v`
Expected: FAIL with `ImportError: cannot import name 'refresh_decisions_after_forecast'`

- [ ] **Step 3: Record the time in `refresh`**

In `backend/app/services/decision_builder.py`, change the `from sqlalchemy import func, or_, select` import to include `text`. Then replace the end of `refresh`:

```python
    rows = await persist_decisions(
        session,
        tenant_id=tenant_id,
        industry=industry,
        run_id=result.run_id,
        decisions=result.decisions,
        alerts=alerts,
        valid_until=result.valid_until,
        now=now,
    )
    # A card may only say "No action needed" once decisions have run for this forecast.
    await session.execute(
        text(
            "UPDATE forecast_runs SET metrics = COALESCE(metrics, CAST('{}' AS jsonb)) "
            "|| jsonb_build_object('decisions_refreshed_at', CAST(:at AS text)) "
            "WHERE id = :run AND tenant_id = :t"
        ),
        {"at": now.isoformat(), "run": result.run_id, "t": tenant_id},
    )
    return result, rows
```

- [ ] **Step 4: Add the best-effort step to the forecast job**

In `backend/app/services/persisted_forecasts.py`, add `import structlog` with the other imports and `log = structlog.get_logger(__name__)` below them. Add this function above `execute_baseline_refresh`:

```python
async def refresh_decisions_after_forecast(db, tenant_id: str, industry: str) -> None:
    """Best effort. A failure leaves the board's "Update advice" prompt, not a failed forecast."""
    from app.models.tenant import Tenant
    from app.services import decision_builder

    try:
        async with db.session(tenant_id) as session:
            tid = uuid.UUID(tenant_id)
            tenant = await session.get(Tenant, tid)
            await decision_builder.refresh(
                session, tenant_id=tid, industry=industry,
                tenant_settings=tenant.settings if tenant else None,
            )
    except Exception as exc:
        log.warning("forecast.decisions_refresh_failed", tenant=tenant_id, error=str(exc)[:200])
```

Then in `execute_baseline_refresh`, add this as the last line inside the `try:` block, after the `async with db.session(tenant_id) as session:` block that sets `status='completed'`, at the same indentation as that `async with`:

```python
        await refresh_decisions_after_forecast(db, tenant_id, job['industry'])
```

- [ ] **Step 5: Run the tests**

Run: `cd backend && uv run pytest tests/test_decisions_after_forecast.py tests/test_persisted_forecasts.py -v`
Expected: all pass

- [ ] **Step 6: Commit**

```bash
git add backend/tests/test_decisions_after_forecast.py
git commit -m "test(decisions): cover the refresh after a forecast" -- backend/tests/test_decisions_after_forecast.py
```

`decision_builder.py` and `persisted_forecasts.py` stay uncommitted (Global Constraints).

---

### Task 6: Board data and routes

**Files:**
- Create: `backend/app/services/forecast_board.py`
- Create: `backend/app/routers/forecast_board.py`
- Modify: `backend/app/main.py:416-417,533`
- Create: `backend/tests/board_fixtures.py`
- Test: `backend/tests/test_forecast_board.py`

**Interfaces:**
- Consumes: Tasks 1 to 5.
- Produces: `company_ranking(session, *, tenant_id, industry, now) -> CompanyRanking`, `load_inputs(session, *, tenant_id, industry, now) -> BoardInputs`, `board(session, *, tenant_id, industry, search="", needs=False, filter_=None, now=None) -> dict`, `board_cards(session, *, tenant_id, industry, group, search="", needs=False, filter_=None, offset=0, limit=24, now=None) -> dict`, `ordered_ids(inputs, group, search, needs, filter_) -> list[str]`, `recent_weeks(...)`, `forecast_weeks(...)`. Routes `GET /forecasts/board` and `GET /forecasts/board/cards`.

- [ ] **Step 1: Write the fixture**

Create `backend/tests/board_fixtures.py`:

```python
"""Synthetic board data: one product whose SKUs sell at known speeds."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from app.core.calendar import current_week_start, week_start_instant
from app.models.enums import DecisionKind, DecisionStatus, DecisionUrgency
from app.models.forecast import ForecastResult, ForecastRun
from app.models.inventory import InventoryLevel
from app.models.product import Product, Sku
from app.models.recommendation import Recommendation
from app.models.sales import HistoricalSale

SPEEDS = (100, 90, 80, 70, 60, 50, 40, 30, 20, 10)


async def seed_board(session, tenant, *, now: datetime, speeds=SPEEDS, locations=("Delhi", "Pune"),
                     forecast=True, stock=True, refreshed=True):
    product = uuid.uuid4()
    session.add(Product(id=product, tenant_id=tenant, industry="fashion", name="Synthetic kurta", category="Kurtas"))
    await session.flush()
    ids = [uuid.uuid4() for _ in speeds]
    for i, sku in enumerate(ids):
        session.add(Sku(id=sku, tenant_id=tenant, industry="fashion", product_id=product,
                        sku_code=f"BRD-{i:03}", attributes={"color": "Black", "size": f"M{i}"}))
    await session.flush()
    # Aligned to complete weeks, so every test sees one sale a week on any day it runs.
    this_week = current_week_start(now)
    for sku, speed in zip(ids, speeds, strict=True):
        for week in range(12):
            sold_at = week_start_instant(this_week - timedelta(weeks=week + 1)) + timedelta(days=2)
            session.add(HistoricalSale(tenant_id=tenant, industry="fashion", sku_id=sku,
                                       sale_time=sold_at, units_sold=speed,
                                       location=locations[week % len(locations)]))
        if stock:
            for place in locations:
                session.add(InventoryLevel(tenant_id=tenant, industry="fashion", sku_id=sku, location=place,
                                           on_hand_units=500, reserved_units=0, inbound_units=0, as_of=now))
    run = uuid.uuid4()
    if forecast:
        metrics = {"decisions_refreshed_at": now.isoformat()} if refreshed else {}
        session.add(ForecastRun(id=run, tenant_id=tenant, industry="fashion", horizon_weeks=8,
                                status="completed", completed_at=now, metrics=metrics, model_stack=["chronos"]))
        await session.flush()
        monday = (now - timedelta(days=now.weekday())).date()
        for sku in ids:
            for week in range(10):
                session.add(ForecastResult(tenant_id=tenant, run_id=run, sku_id=sku,
                                           forecast_date=monday + timedelta(weeks=week),
                                           p10=8, p50=10, p90=12, model_name="synthetic"))
    await session.flush()
    return ids, run


def order(tenant, sku, run, *, units=140, urgency=DecisionUrgency.high, confidence=80, status=DecisionStatus.open,
          decided_at=None):
    return Recommendation(
        tenant_id=tenant, industry="fashion", sku_id=sku, run_id=run, kind=DecisionKind.purchase_order,
        status=status, urgency=urgency, headline=f"Raise a purchase order for {units} units",
        recommended_units=units, confidence=confidence, confidence_band="high", decided_at=decided_at,
        inputs={"days_of_cover": 9.0, "lead_time_days": 14, "protection_days": 42, "demand_p50_over_window": 180.0,
                "safety_stock_units": 40.0, "on_hand_units": 60.0, "reserved_units": 0.0, "inbound_units": 20.0,
                "position_units": 80.0, "moq": 1, "lead_time_assumed": False},
        economics={"currency": "INR"},
    )
```

- [ ] **Step 2: Write the failing test**

Create `backend/tests/test_forecast_board.py`:

```python
from datetime import UTC, datetime, timedelta

from board_fixtures import order, seed_board

from app.services.forecast_board import board, board_cards


async def test_board_groups_every_sku_and_summarises_actions(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(order(tenant, ids[9], run))
        await session.flush()
        data = await board(session, tenant_id=tenant, industry="fashion", now=now)
    assert data["state"] == "ready"
    assert {k: v["count"] for k, v in data["groups"].items()} == {"good": 2, "mid": 5, "low": 3, "new": 0}
    assert data["summary"] == {"order": 1, "move": 0, "excess": 0, "needs_check": 0}
    assert data["groups"]["low"]["cards"][0]["sku_code"] == "BRD-009"  # Action comes first.
    assert data["advice"]["current"] is True


async def test_card_has_history_forecast_cover_and_trend(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
        data = await board(session, tenant_id=tenant, industry="fashion", now=now)
    card = data["groups"]["good"]["cards"][0]
    assert card["sku_code"] == "BRD-000"
    assert card["product_name"] == "Synthetic kurta"
    assert card["variant"] == "Black M0"
    assert len(card["history"]) == 12
    assert card["history"][-1]["units"] == 100
    assert len(card["forecast"]) == 8
    assert card["forecast"][0]["p50"] == 10
    assert card["trend_pct"] == 0
    assert card["cover_days"] is not None
    assert card["advice"]["state"] == "none"
    assert card["advice"]["note"].startswith("Stock lasts")


async def test_no_action_needs_decisions_to_have_run(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now, refreshed=False)
        data = await board(session, tenant_id=tenant, industry="fashion", now=now)
    assert data["advice"]["current"] is False
    assert "worked out" in data["advice"]["blocked_reason"]
    assert data["groups"]["good"]["cards"][0]["advice"]["state"] == "blocked"
    assert data["summary"]["needs_check"] == 10


async def test_stale_stock_blocks_advice_rather_than_counting_as_zero(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now, stock=False)
        data = await board(session, tenant_id=tenant, industry="fashion", now=now)
    assert data["groups"]["good"]["cards"][0]["advice"]["note"] == "No stock recorded for this SKU."


async def test_too_few_skus_come_back_as_one_list(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now, speeds=(30, 20, 10))
        data = await board(session, tenant_id=tenant, industry="fashion", now=now)
    assert data["state"] == "few_skus"
    assert data["groups"]["all"]["count"] == 3


async def test_no_forecast_and_no_sales_states(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        empty = await board(session, tenant_id=tenant, industry="fashion", now=now)
        await seed_board(session, tenant, now=now - timedelta(days=200))
        stale_sales = await board(session, tenant_id=tenant, industry="fashion", now=now)
    assert empty["state"] == "no_forecast"
    assert stale_sales["state"] == "no_sales"


async def test_search_matches_product_name_and_filters_apply(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(order(tenant, ids[0], run))
        await session.flush()
        by_name = await board(session, tenant_id=tenant, industry="fashion", search="kurta", now=now)
        by_code = await board(session, tenant_id=tenant, industry="fashion", search="brd-009", now=now)
        orders = await board(session, tenant_id=tenant, industry="fashion", filter_="order", now=now)
        needs = await board(session, tenant_id=tenant, industry="fashion", needs=True, now=now)
    assert sum(g["count"] for g in by_name["groups"].values()) == 10
    assert by_code["groups"]["low"]["count"] == 1
    assert orders["groups"]["good"]["count"] == 1 and orders["groups"]["mid"]["count"] == 0
    assert needs["groups"]["good"]["count"] == 1


async def test_cards_page_through_one_group(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
        page = await board_cards(session, tenant_id=tenant, industry="fashion", group="mid", offset=2, limit=2, now=now)
    assert page["total"] == 5
    assert [card["sku_code"] for card in page["cards"]] == ["BRD-004", "BRD-005"]


async def test_routes_are_tenant_isolated(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
    response = await client.get("/api/v1/forecasts/board", headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()["groups"]["good"]["count"] == 2
    response = await client.get("/api/v1/forecasts/board/cards?group=low", headers=headers)
    assert response.json()["total"] == 3
    _, other = await signed_in_workspace()
    assert (await client.get("/api/v1/forecasts/board", headers=other)).json()["state"] == "no_forecast"


async def test_anonymous_board_is_rejected(client):
    assert (await client.get("/api/v1/forecasts/board")).status_code == 401
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_forecast_board.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.services.forecast_board'`

- [ ] **Step 4: Write the service**

Create `backend/app/services/forecast_board.py`:

```python
"""The Good / Mid / Low board: rank every SKU, then load detail for one page of cards."""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.calendar import current_week_start, week_bucket, week_start, week_start_instant
from app.models.enums import IndustryCode
from app.models.forecast import ForecastResult, ForecastRun
from app.models.inventory import InventoryLevel
from app.models.location import Location
from app.models.product import Product, Sku
from app.models.recommendation import Recommendation
from app.models.sales import HistoricalSale
from app.models.tenant import Tenant
from app.services.coverage import coverage
from app.services.decision_builder import latest_completed_run, load_policy
from app.services.locations import display_name
from app.services.planning_inputs import is_run_fresh, run_age_days, stock_is_stale
from app.services.sales_window import first_sales, sku_sales_windows
from app.services.sku_advice import (
    ACTION_KINDS,
    Advice,
    DecisionView,
    advise,
    needs_action,
    sort_key,
    summary_bucket,
    with_cover,
)
from app.services.sku_performance import Ranking, SkuSales, rank_skus

GROUPS = ("good", "mid", "low", "new")
CARDS_PER_GROUP = 6
HISTORY_WEEKS = 12
FORECAST_WEEKS = 8


@dataclass(frozen=True, slots=True)
class SkuMeta:
    sku_id: uuid.UUID
    sku_code: str
    product_name: str
    description: str | None
    variant: str | None
    available_units: float
    units_90: float
    first_sale: datetime | None


@dataclass(frozen=True, slots=True)
class CompanyRanking:
    ranking: Ranking
    meta: dict[str, SkuMeta]
    stock: dict[uuid.UUID, Any]
    latest_stock: datetime | None


@dataclass(slots=True)
class BoardInputs:
    run: ForecastRun | None
    company: CompanyRanking
    advice: dict[str, Advice] = field(default_factory=dict)
    open_decisions: dict[str, list[DecisionView]] = field(default_factory=dict)
    page_block: str | None = None
    min_confidence: int = 60


def _variant(attributes: dict | None) -> str | None:
    attrs = attributes or {}
    parts = [str(attrs[key]) for key in ("color", "size") if attrs.get(key)]
    return " ".join(parts) or None


async def company_ranking(session: AsyncSession, *, tenant_id: uuid.UUID, industry: str, now: datetime) -> CompanyRanking:
    ind = IndustryCode(industry)
    rows = (await session.execute(
        select(Sku.id, Sku.sku_code, Sku.description, Sku.attributes, Sku.created_at, Product.name)
        .join(Product, Product.id == Sku.product_id)
        .where(Sku.tenant_id == tenant_id, Sku.industry == ind, Sku.is_active.is_(True),
               Product.tenant_id == tenant_id)
    )).all()
    windows = await sku_sales_windows(session, tenant_id, ind, now)
    firsts = await first_sales(session, tenant_id, ind, now)
    stock_rows = (await session.execute(
        select(
            InventoryLevel.sku_id,
            func.sum(func.greatest(0, InventoryLevel.on_hand_units - InventoryLevel.reserved_units)).label("available"),
            func.min(InventoryLevel.as_of).label("oldest"),
            func.max(InventoryLevel.as_of).label("newest"),
        )
        .where(InventoryLevel.tenant_id == tenant_id, InventoryLevel.industry == ind)
        .group_by(InventoryLevel.sku_id)
    )).all()
    stock = {row.sku_id: row for row in stock_rows}
    meta: dict[str, SkuMeta] = {}
    sales: list[SkuSales] = []
    for row in rows:
        window = windows.get(row.id)
        level = stock.get(row.id)
        units = float(window.units_90) if window else 0.0
        available = float(level.available or 0) if level else 0.0
        sales.append(SkuSales(str(row.id), units, firsts.get(row.id), available, row.created_at))
        meta[str(row.id)] = SkuMeta(row.id, row.sku_code, row.name, row.description, _variant(row.attributes),
                                    available, units, firsts.get(row.id))
    newest = [row.newest for row in stock_rows if row.newest is not None]
    return CompanyRanking(rank_skus(sales, now), meta, stock, max(newest) if newest else None)


async def _decisions(session: AsyncSession, tenant_id: uuid.UUID, ind: IndustryCode, run_id: uuid.UUID,
                     now: datetime) -> tuple[dict[str, list[DecisionView]], dict[str, DecisionView]]:
    rows = (await session.execute(
        select(Recommendation).where(
            Recommendation.tenant_id == tenant_id, Recommendation.industry == ind,
            Recommendation.run_id == run_id, Recommendation.status.in_(("open", "accepted", "dismissed")),
        )
    )).scalars().all()
    ids = {lid for rec in rows for lid in (rec.location_id, rec.source_location_id) if lid}
    places = (await session.execute(select(Location).where(Location.id.in_(ids)))).scalars().all() if ids else []
    names = {place.id: display_name(place.code, place.name) for place in places}
    current: dict[str, list[DecisionView]] = {}
    decided: dict[str, DecisionView] = {}
    for rec in rows:
        sku, status = str(rec.sku_id), str(rec.status)
        view = DecisionView(
            id=str(rec.id), kind=str(rec.kind), urgency=str(rec.urgency), confidence=rec.confidence,
            units=rec.recommended_units, inputs=rec.inputs or {}, economics=rec.economics or {},
            destination=names.get(rec.location_id), source=names.get(rec.source_location_id),
            status=status, decided_at=rec.decided_at,
        )
        if status == "open":
            if rec.expires_at is None or rec.expires_at > now:
                current.setdefault(sku, []).append(view)
        elif view.kind in ACTION_KINDS:
            decided[sku] = view
    return current, decided


def _page_block(run: ForecastRun, now: datetime) -> str | None:
    if not is_run_fresh(run, now):
        age = run_age_days(run, now)
        return f"The forecast is {age:.0f} days old. Refresh it to get advice." if age is not None \
            else "Refresh the forecast to get advice."
    if not (run.metrics or {}).get("decisions_refreshed_at"):
        return "Advice hasn't been worked out for this forecast yet."
    return None


def _sku_block(level: Any, has_forecast: bool, now: datetime) -> str | None:
    if not has_forecast:
        return "No forecast for this SKU yet."
    if level is None:
        return "No stock recorded for this SKU."
    if stock_is_stale(level.oldest, now):
        oldest = level.oldest if level.oldest.tzinfo else level.oldest.replace(tzinfo=UTC)
        return f"Stock was last updated {(now - oldest).days} days ago."
    return None


async def load_inputs(session: AsyncSession, *, tenant_id: uuid.UUID, industry: str, now: datetime) -> BoardInputs:
    ind = IndustryCode(industry)
    company = await company_ranking(session, tenant_id=tenant_id, industry=industry, now=now)
    run = await latest_completed_run(session, tenant_id, ind)
    if run is None:
        return BoardInputs(None, company)
    tenant = await session.get(Tenant, tenant_id)
    min_confidence = load_policy(tenant.settings if tenant else None).min_confidence_to_act
    forecast_ids = set((await session.execute(
        select(ForecastResult.sku_id).where(
            ForecastResult.tenant_id == tenant_id, ForecastResult.run_id == run.id,
            ForecastResult.forecast_date >= current_week_start(now),
        ).distinct()
    )).scalars().all())
    current, decided = await _decisions(session, tenant_id, ind, run.id, now)
    block = _page_block(run, now)
    advice: dict[str, Advice] = {}
    for sid, rank in company.ranking.ranks.items():
        meta = company.meta[sid]
        has_forecast = meta.sku_id in forecast_ids or rank.no_recent_sales
        reason = _sku_block(company.stock.get(meta.sku_id), has_forecast, now)
        if reason is None and not rank.no_recent_sales:
            reason = block
        advice[sid] = advise(rank=rank, decisions=current.get(sid, []), decided=decided.get(sid),
                             blocked_reason=reason, available_units=meta.available_units,
                             min_confidence=min_confidence)
    return BoardInputs(run, company, advice, current, block, min_confidence)


def _matches(inputs: BoardInputs, sid: str, search: str, needs: bool, filter_: str | None) -> bool:
    meta, advice = inputs.company.meta[sid], inputs.advice[sid]
    if search and search.lower() not in f"{meta.sku_code} {meta.product_name} {meta.description or ''}".lower():
        return False
    if needs and not needs_action(advice):
        return False
    return filter_ is None or summary_bucket(advice) == filter_


def ordered_ids(inputs: BoardInputs, group: str, search: str, needs: bool, filter_: str | None) -> list[str]:
    ranks = inputs.company.ranking.ranks
    ids = [sid for sid, rank in ranks.items()
           if (group == "all" or rank.group == group) and _matches(inputs, sid, search, needs, filter_)]
    ids.sort(key=lambda sid: (sort_key(inputs.advice[sid]), -ranks[sid].units_per_week,
                              inputs.company.meta[sid].sku_code))
    return ids


async def recent_weeks(session: AsyncSession, tenant_id: uuid.UUID, ind: IndustryCode, meta: list[SkuMeta],
                       now: datetime) -> dict[uuid.UUID, list[dict]]:
    """The last complete weeks. Zero is an observed zero; weeks before the first sale are left out."""
    if not meta:
        return {}
    this_week = current_week_start(now)
    start = this_week - timedelta(weeks=HISTORY_WEEKS)
    week = week_bucket(HistoricalSale.sale_time.expression).label("week")
    rows = (await session.execute(
        select(HistoricalSale.sku_id, week, func.sum(HistoricalSale.units_sold).label("units"))
        .where(HistoricalSale.tenant_id == tenant_id, HistoricalSale.industry == ind,
               HistoricalSale.sku_id.in_([m.sku_id for m in meta]),
               HistoricalSale.sale_time >= week_start_instant(start),
               HistoricalSale.sale_time < week_start_instant(this_week))
        .group_by(HistoricalSale.sku_id, week)
    )).all()
    units = {(row.sku_id, row.week.date()): float(row.units or 0) for row in rows}
    out: dict[uuid.UUID, list[dict]] = {}
    for item in meta:
        if item.first_sale is None:
            out[item.sku_id] = []
            continue
        cursor = max(start, week_start(item.first_sale))
        points = []
        while cursor < this_week:
            points.append({"week": cursor.isoformat(), "units": units.get((item.sku_id, cursor), 0.0)})
            cursor += timedelta(weeks=1)
        out[item.sku_id] = points
    return out


async def forecast_weeks(session: AsyncSession, tenant_id: uuid.UUID, run_id: uuid.UUID, ids: list[uuid.UUID],
                         now: datetime) -> dict[uuid.UUID, list[dict]]:
    if not ids:
        return {}
    rows = (await session.execute(text("""
        SELECT sku_id, forecast_date, avg(p10) p10, avg(p50) p50, avg(p90) p90
        FROM forecast_results
        WHERE tenant_id=:t AND run_id=:r AND forecast_date>=:week AND sku_id=ANY(CAST(:ids AS uuid[]))
        GROUP BY sku_id, forecast_date ORDER BY sku_id, forecast_date
    """), {"t": tenant_id, "r": run_id, "week": current_week_start(now), "ids": ids})).all()
    out: dict[uuid.UUID, list[dict]] = {}
    for row in rows:
        points = out.setdefault(row.sku_id, [])
        if len(points) < FORECAST_WEEKS:
            points.append({"week": row.forecast_date.isoformat(), "p10": float(row.p10),
                           "p50": float(row.p50), "p90": float(row.p90)})
    return out


def trend_pct(history: list[dict]) -> int | None:
    """Last 4 complete weeks against the 4 before."""
    if len(history) < 8:
        return None
    recent = sum(point["units"] for point in history[-4:])
    earlier = sum(point["units"] for point in history[-8:-4])
    return None if earlier <= 0 else round((recent - earlier) / earlier * 100)


async def _cards(session: AsyncSession, inputs: BoardInputs, ids: list[str], *, tenant_id: uuid.UUID, industry: str,
                 now: datetime) -> dict[str, dict]:
    if not ids:
        return {}
    ind = IndustryCode(industry)
    meta = [inputs.company.meta[sid] for sid in ids]
    uuids = [item.sku_id for item in meta]
    history = await recent_weeks(session, tenant_id, ind, meta, now)
    forecast = await forecast_weeks(session, tenant_id, inputs.run.id, uuids, now)
    cover = await coverage(session, tenant_id=tenant_id, industry=industry, now=now, sku_ids=uuids)
    cover_days = {item["sku_id"]: item["sku_wide"]["cover_days"] for item in cover["skus"]}
    cards: dict[str, dict] = {}
    for sid, item in zip(ids, meta, strict=True):
        rank = inputs.company.ranking.ranks[sid]
        advice = with_cover(inputs.advice[sid], cover_days.get(sid))
        cards[sid] = {
            "sku_id": sid, "sku_code": item.sku_code, "product_name": item.product_name, "variant": item.variant,
            "group": rank.group,
            "speed": {"units_per_week": round(rank.units_per_week, 1), "units_90": item.units_90,
                      "faster_than_pct": rank.faster_than_pct},
            "trend_pct": trend_pct(history.get(item.sku_id, [])),
            "history": history.get(item.sku_id, []), "forecast": forecast.get(item.sku_id, []),
            "cover_days": cover_days.get(sid),
            "advice": {"state": advice.state, "kind": advice.kind, "text": advice.text, "note": advice.note,
                       "urgency": advice.urgency, "more_actions": advice.more_actions,
                       "decision_id": advice.decision_id},
        }
    return cards


def _advice_status(inputs: BoardInputs) -> dict[str, Any]:
    updated = (inputs.run.metrics or {}).get("decisions_refreshed_at")
    current = updated is not None and inputs.page_block is None
    latest = inputs.company.latest_stock
    if current and latest is not None:
        current = datetime.fromisoformat(updated) >= (latest if latest.tzinfo else latest.replace(tzinfo=UTC))
    return {"updated_at": updated, "current": current, "blocked_reason": inputs.page_block}


def _run_block(run: ForecastRun) -> dict[str, Any]:
    metrics = run.metrics or {}
    return {"id": str(run.id), "completed_at": run.completed_at.isoformat() if run.completed_at else None,
            "horizon_weeks": run.horizon_weeks, "source": metrics.get("model") or next(iter(run.model_stack or []), None)}


def _empty(state: str, reason: str, inputs: BoardInputs) -> dict[str, Any]:
    return {"state": state, "reason": reason, "run": _run_block(inputs.run) if inputs.run else None,
            "advice": {"updated_at": None, "current": False, "blocked_reason": None},
            "summary": {"order": 0, "move": 0, "excess": 0, "needs_check": 0},
            "groups": {}, "hidden_no_stock_no_sales": inputs.company.ranking.hidden_no_stock_no_sales}


async def board(session: AsyncSession, *, tenant_id: uuid.UUID, industry: str, search: str = "", needs: bool = False,
                filter_: str | None = None, now: datetime | None = None) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    inputs = await load_inputs(session, tenant_id=tenant_id, industry=industry, now=now)
    if inputs.run is None:
        return _empty("no_forecast", "Run a forecast to see how each SKU is doing.", inputs)
    ranking = inputs.company.ranking
    if ranking.ranked_count == 0:
        return _empty("no_sales", "Import sales from the last 90 days to rank your SKUs.", inputs)
    groups = ("all",) if ranking.too_few else GROUPS
    ordered = {group: ordered_ids(inputs, group, search.strip(), needs, filter_) for group in groups}
    shown = [sid for ids in ordered.values() for sid in ids[:CARDS_PER_GROUP]]
    cards = await _cards(session, inputs, shown, tenant_id=tenant_id, industry=industry, now=now)
    summary = {"order": 0, "move": 0, "excess": 0, "needs_check": 0}
    for advice in inputs.advice.values():
        bucket = summary_bucket(advice)
        if bucket:
            summary[bucket] += 1
    return {
        "state": "few_skus" if ranking.too_few else "ready", "reason": None, "run": _run_block(inputs.run),
        "advice": _advice_status(inputs), "summary": summary,
        "groups": {group: {"count": len(ids), "cards": [cards[sid] for sid in ids[:CARDS_PER_GROUP]]}
                   for group, ids in ordered.items()},
        "hidden_no_stock_no_sales": ranking.hidden_no_stock_no_sales,
    }


async def board_cards(session: AsyncSession, *, tenant_id: uuid.UUID, industry: str, group: str, search: str = "",
                      needs: bool = False, filter_: str | None = None, offset: int = 0, limit: int = 24,
                      now: datetime | None = None) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    inputs = await load_inputs(session, tenant_id=tenant_id, industry=industry, now=now)
    if inputs.run is None:
        return {"group": group, "total": 0, "offset": offset, "limit": limit, "cards": []}
    ids = ordered_ids(inputs, group, search.strip(), needs, filter_)
    page = ids[offset:offset + limit]
    cards = await _cards(session, inputs, page, tenant_id=tenant_id, industry=industry, now=now)
    return {"group": group, "total": len(ids), "offset": offset, "limit": limit, "cards": [cards[sid] for sid in page]}
```

- [ ] **Step 5: Write the router**

Create `backend/app/routers/forecast_board.py`:

```python
"""SKU board: Good / Mid / Low cards for the active industry."""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Query, Request

from app.config import get_settings
from app.core.cache import get_response_cache
from app.models.enums import IndustryCode
from app.routers.industry_router import ActiveIndustry, TenantId
from app.services.decision_builder import latest_completed_run
from app.services.forecast_board import board, board_cards

router = APIRouter(prefix="/forecasts/board", tags=["forecast"])

BoardFilter = Literal["order", "move", "excess", "needs_check"]
BoardGroup = Literal["good", "mid", "low", "new", "all"]


async def _version(request: Request, tenant_id, industry: str) -> str:
    """Changes when a forecast or decision refresh lands, so "Update advice" shows at once."""
    async with request.app.state.db.session(str(tenant_id)) as session:
        run = await latest_completed_run(session, tenant_id, IndustryCode(industry))
    return f"{run.id}:{(run.metrics or {}).get('decisions_refreshed_at')}" if run else "none"


@router.get("")
async def get_board(
    request: Request, ctx: ActiveIndustry, tenant_id: TenantId,
    search: str = Query(default="", max_length=200),
    needs_action: bool = False,
    action: BoardFilter | None = Query(default=None, alias="filter"),
) -> dict[str, Any]:
    async def produce() -> dict[str, Any]:
        async with request.app.state.db.session(str(tenant_id)) as session:
            return await board(session, tenant_id=tenant_id, industry=ctx.code, search=search,
                               needs=needs_action, filter_=action)

    return await get_response_cache(request).get_or_set(
        tenant_id=tenant_id, name="forecast:board",
        params={"industry": ctx.code, "version": await _version(request, tenant_id, ctx.code),
                "search": search, "needs": needs_action, "filter": action},
        ttl_s=get_settings().api_cache_ttl_s, producer=produce,
    )


@router.get("/cards")
async def get_cards(
    request: Request, ctx: ActiveIndustry, tenant_id: TenantId,
    group: BoardGroup,
    search: str = Query(default="", max_length=200),
    needs_action: bool = False,
    action: BoardFilter | None = Query(default=None, alias="filter"),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=24, ge=1, le=60),
) -> dict[str, Any]:
    async with request.app.state.db.session(str(tenant_id)) as session:
        return await board_cards(session, tenant_id=tenant_id, industry=ctx.code, group=group, search=search,
                                 needs=needs_action, filter_=action, offset=offset, limit=limit)
```

In `backend/app/main.py`, add below line 416:

```python
    from app.routers.forecast_board import router as forecast_board_router
```

Add above `app.include_router(forecasts_router, prefix=api_prefix, dependencies=gated)`:

```python
    app.include_router(forecast_board_router, prefix=api_prefix, dependencies=gated)
```

- [ ] **Step 6: Run the tests**

Run: `cd backend && uv run pytest tests/test_forecast_board.py -v`
Expected: 11 passed

- [ ] **Step 7: Commit**

```bash
git add backend/app/services/forecast_board.py backend/app/routers/forecast_board.py backend/tests/board_fixtures.py backend/tests/test_forecast_board.py
git commit -m "feat(board): serve ranked SKU cards" -- backend/app/services/forecast_board.py backend/app/routers/forecast_board.py backend/tests/board_fixtures.py backend/tests/test_forecast_board.py
```

`main.py` stays uncommitted (Global Constraints).

---

### Task 7: The "Why this advice?" data

**Files:**
- Create: `backend/app/services/sku_explanation.py`
- Create: `backend/app/services/forecast_board_why.py`
- Modify: `backend/app/routers/forecast_board.py`
- Test: `backend/tests/test_sku_explanation.py`, `backend/tests/test_forecast_board_why.py`

**Interfaces:**
- Consumes: `BoardInputs`, `load_inputs`, `recent_weeks`, `forecast_weeks`, `trend_pct`, `DecisionView`, `Advice`, `describe`, `primary`.
- Produces: `order_working(inputs: dict, units: int) -> list[dict]`, `lead_sentence(advice: Advice, decision: DecisionView | None) -> str`, `speed_sentence(units_per_week, faster_than_pct, no_recent_sales) -> str`, `why(session, *, tenant_id, industry, sku_id, now=None) -> dict | None`. Route `GET /forecasts/board/skus/{sku_id}/why`.

- [ ] **Step 1: Write the failing pure test**

Create `backend/tests/test_sku_explanation.py`:

```python
from app.services.sku_advice import Advice, DecisionView
from app.services.sku_explanation import lead_sentence, order_working, speed_sentence

INPUTS = {"protection_days": 42, "demand_p50_over_window": 180.4, "safety_stock_units": 39.7,
          "on_hand_units": 70.0, "reserved_units": 10.0, "inbound_units": 20.0, "moq": 1}


def test_working_adds_up_exactly_to_the_order():
    rows = order_working(INPUTS, 140)
    assert [row["label"] for row in rows[:4]] == [
        "Expected sales in the next 42 days", "Extra buffer in case sales run high",
        "Stock you already have", "Stock already on the way"]
    assert sum(row["units"] for row in rows[:-1]) == rows[-1]["units"] == 140
    assert rows[-1] == {"label": "Order now", "units": 140, "total": True}


def test_minimum_order_rounding_gets_its_own_row():
    rows = order_working({**INPUTS, "moq": 50}, 150)
    assert rows[-2] == {"label": "Rounded up to the minimum order of 50", "units": 10}
    assert sum(row["units"] for row in rows[:-1]) == 150


def test_small_rounding_differences_still_add_up():
    rows = order_working({**INPUTS, "demand_p50_over_window": 180.5, "safety_stock_units": 39.5}, 141)
    assert sum(row["units"] for row in rows[:-1]) == 141


def test_lead_says_why_ordering_now_matters():
    decision = DecisionView(id="d", kind="purchase_order", urgency="high", confidence=80, units=140,
                            inputs={"days_of_cover": 9.1, "lead_time_days": 14})
    advice = Advice("act", "Order 140 units this week", kind="purchase_order")
    assert lead_sentence(advice, decision).startswith("You'll run out in about 9 days")


def test_lead_for_each_other_state():
    assert "nothing to do" in lead_sentence(Advice("none", "No action needed"), None)
    assert lead_sentence(Advice("blocked", "Can't advise yet", "Stock is old."), None) == "Stock is old."
    assert "sold in 90 days" in lead_sentence(Advice("act", "Clear", kind="no_sales"), None)


def test_speed_sentence():
    assert speed_sentence(28.1, 85, False) == "Sells about 28 a week, faster than 85% of your SKUs."
    assert speed_sentence(0, None, True) == "Hasn't sold in the last 90 days."
    assert speed_sentence(3.2, None, False) == "Sells about 3 a week."
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_sku_explanation.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.services.sku_explanation'`

- [ ] **Step 3: Write `sku_explanation.py`**

```python
"""The words and sums in the "Why this advice?" pop-up. Pure and deterministic: no AI model."""
from __future__ import annotations

from app.services.sku_advice import Advice, DecisionView

BUYING_SHEET_NOTE = ("The Buying Sheet can show a different number. It plans for the days you pick "
                     "and doesn't add a safety buffer.")


def order_working(inputs: dict, units: int) -> list[dict]:
    """Rows that add up exactly to the order, so the user can check the sum."""
    available = max(0.0, float(inputs.get("on_hand_units", 0)) - float(inputs.get("reserved_units", 0)))
    rows = [
        {"label": f"Expected sales in the next {inputs.get('protection_days')} days",
         "units": round(float(inputs.get("demand_p50_over_window", 0)))},
        {"label": "Extra buffer in case sales run high", "units": round(float(inputs.get("safety_stock_units", 0)))},
        {"label": "Stock you already have", "units": -round(available)},
        {"label": "Stock already on the way", "units": -round(float(inputs.get("inbound_units", 0)))},
    ]
    rounding = units - sum(row["units"] for row in rows)
    moq = int(inputs.get("moq") or 1)
    if rounding:
        label = f"Rounded up to the minimum order of {moq}" if moq > 1 else "Rounded to whole units"
        rows.append({"label": label, "units": rounding})
    rows.append({"label": "Order now", "units": units, "total": True})
    return rows


def _order_lead(decision: DecisionView) -> str:
    days, lead = decision.inputs.get("days_of_cover"), decision.inputs.get("lead_time_days")
    if days is None:
        return f"This order covers your expected sales for the next {decision.inputs.get('protection_days')} days."
    if days <= (lead or 0):
        return (f"You'll run out in about {days:.0f} days, but new stock takes {lead} days to arrive. "
                "Ordering now keeps it on the shelf.")
    return f"Stock lasts about {days:.0f} days and new stock takes {lead} days to arrive, so the next order is due."


def lead_sentence(advice: Advice, decision: DecisionView | None) -> str:
    if advice.state == "blocked":
        return advice.note
    if advice.state == "check":
        return "The numbers suggest an order, but the forecast data is weak, so check it before ordering."
    if advice.state == "decided":
        return advice.text + "."
    if advice.kind == "no_sales":
        return "None of this stock has sold in 90 days, so it's tying up money and space."
    if decision is not None and decision.kind == "purchase_order":
        return _order_lead(decision)
    if decision is not None and decision.kind in ("allocation", "transfer"):
        return (f"{decision.destination} is running low and {decision.source} can supply it, "
                "so moving stock is quicker than ordering more.")
    if decision is not None and decision.kind == "excess_stock":
        return "You hold more stock than you'll sell in the coming weeks, so ordering more would tie up money."
    return "Your stock covers expected sales, so there's nothing to do right now."


def speed_sentence(units_per_week: float, faster_than_pct: int | None, no_recent_sales: bool) -> str:
    if no_recent_sales:
        return "Hasn't sold in the last 90 days."
    base = f"Sells about {units_per_week:.0f} a week"
    return f"{base}, faster than {faster_than_pct}% of your SKUs." if faster_than_pct is not None else f"{base}."
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && uv run pytest tests/test_sku_explanation.py -v`
Expected: 6 passed

- [ ] **Step 5: Write the failing route test**

Create `backend/tests/test_forecast_board_why.py`:

```python
import uuid
from datetime import UTC, datetime

from board_fixtures import order, seed_board
from sqlalchemy import select

from app.models.product import Sku


async def test_why_explains_an_order_by_warehouse(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(order(tenant, ids[0], run))
    response = await client.get(f"/api/v1/forecasts/board/skus/{ids[0]}/why", headers=headers)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["title"] == "Why order 140 units?"
    assert data["group"] == "good"
    assert sum(row["units"] for row in data["working"][:-1]) == 140
    assert [row["name"] for row in data["warehouses"]] == ["Delhi", "Pune"]
    assert data["warehouses"][0]["available_units"] == 500
    assert "Buying Sheet" in " ".join(data["flags"])
    assert data["facts"]


async def test_why_says_so_when_nothing_is_needed(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now)
    data = (await client.get(f"/api/v1/forecasts/board/skus/{ids[1]}/why", headers=headers)).json()
    assert data["title"] == "Why no action is needed"
    assert data["working"] == []


async def test_why_flags_an_out_of_stock_sku(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now, stock=False)
    data = (await client.get(f"/api/v1/forecasts/board/skus/{ids[0]}/why", headers=headers)).json()
    assert any("out of stock" in flag for flag in data["flags"])


async def test_why_is_404_for_another_tenants_sku(client, signed_in_workspace, app_role_db):
    tenant, _ = await signed_in_workspace()
    _, other = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
        sku = await session.scalar(select(Sku.id).where(Sku.tenant_id == tenant).limit(1))
    assert (await client.get(f"/api/v1/forecasts/board/skus/{sku}/why", headers=other)).status_code == 404
    assert (await client.get(f"/api/v1/forecasts/board/skus/{uuid.uuid4()}/why", headers=other)).status_code == 404
```

- [ ] **Step 6: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_forecast_board_why.py -v`
Expected: FAIL with status 404 on the first test (the route does not exist yet)

- [ ] **Step 7: Write `forecast_board_why.py`**

```python
"""Everything the "Why this advice?" pop-up shows, loaded only when it opens."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.calendar import current_week_start
from app.models.enums import IndustryCode
from app.models.location import Location
from app.services.coverage import coverage
from app.services.decision_builder import confidence_for, weekly_history
from app.services.decision_engine import DemandBand
from app.services.forecast_board import BoardInputs, forecast_weeks, load_inputs, recent_weeks, trend_pct
from app.services.locations import display_name, normalize_code
from app.services.sku_advice import Advice, DecisionView, describe, primary, with_cover
from app.services.sku_explanation import BUYING_SHEET_NOTE, lead_sentence, order_working, speed_sentence

_TITLES = {"purchase_order": "Why order {units:,} units?", "allocation": "Why send {units:,} units?",
           "transfer": "Why move {units:,} units?", "excess_stock": "Why stop reordering?",
           "no_sales": "Why clear this stock?"}


def _title(advice: Advice, decision: DecisionView | None) -> str:
    if advice.state == "check":
        return "Why check before ordering?"
    if advice.state == "blocked":
        return "Why there's no advice yet"
    if advice.state == "none":
        return "Why no action is needed"
    if advice.state == "decided":
        return "What you decided"
    return _TITLES[advice.kind or "purchase_order"].format(units=decision.units if decision else 0)


async def _facts(session: AsyncSession, inputs: BoardInputs, sku_id: uuid.UUID, meta, ind: IndustryCode,
                 now: datetime, tenant_id: uuid.UUID) -> tuple[list[str], list[str]]:
    history = (await recent_weeks(session, tenant_id, ind, [meta], now)).get(sku_id, [])
    forecast = (await forecast_weeks(session, tenant_id, inputs.run.id, [sku_id], now)).get(sku_id, [])
    facts: list[str] = []
    trend = trend_pct(history)
    if trend:
        facts.append(f"Sales {'rose' if trend > 0 else 'fell'} {abs(trend)}% over the last 4 weeks")
    if history and forecast:
        recent = sum(point["units"] for point in history[-4:]) / len(history[-4:])
        expected = sum(point["p50"] for point in forecast[:4]) / len(forecast[:4])
        facts.append(f"You've sold about {recent:.0f} a week recently, and we expect about {expected:.0f}")
    if not forecast:
        return facts, []
    weekly = await weekly_history(session, tenant_id, ind, [sku_id])
    band = DemandBand(p10=[p["p10"] for p in forecast], p50=[p["p50"] for p in forecast],
                      p90=[p["p90"] for p in forecast])
    score, _ = confidence_for(band, weekly.get(sku_id), inputs.run)
    facts.append(f"Forecast data score is {score.score} out of 100")
    return facts, list(score.reasons)


async def _warehouses(session: AsyncSession, tenant_id: uuid.UUID, industry: str, sku_id: uuid.UUID,
                      now: datetime) -> tuple[list[dict], float | None, bool]:
    cover = await coverage(session, tenant_id=tenant_id, industry=industry, now=now, sku_ids=[sku_id])
    if not cover["skus"]:
        return [], None, False
    item = cover["skus"][0]
    places = (await session.execute(select(Location).where(Location.tenant_id == tenant_id))).scalars().all()
    names = {place.code: display_name(place.code, place.name) for place in places}
    rows = []
    for level in item["locations"]:
        code = normalize_code(level["location"]) or level["location"]
        rows.append({"name": names.get(code, display_name(code, level["location"])),
                     "available_units": level["available_units"],
                     "weekly_units": level["location_demand"]["weekly_units"],
                     "cover_days": level["cover_days"], "status": level["status"]})
    rows.sort(key=lambda row: row["name"])
    return rows, item["sku_wide"]["cover_days"], bool(item["lead_time_assumed"])


async def why(session: AsyncSession, *, tenant_id: uuid.UUID, industry: str, sku_id: uuid.UUID,
              now: datetime | None = None) -> dict[str, Any] | None:
    now = now or datetime.now(UTC)
    inputs = await load_inputs(session, tenant_id=tenant_id, industry=industry, now=now)
    sid = str(sku_id)
    rank = inputs.company.ranking.ranks.get(sid)
    if inputs.run is None or rank is None:
        return None
    meta = inputs.company.meta[sid]
    decisions = inputs.open_decisions.get(sid, [])
    decision = primary(decisions)
    warehouses, cover_days, assumed = await _warehouses(session, tenant_id, industry, sku_id, now)
    advice = with_cover(inputs.advice[sid], cover_days)
    facts, reasons = await _facts(session, inputs, sku_id, meta, IndustryCode(industry), now, tenant_id)
    flags: list[str] = []
    if meta.available_units <= 0:
        flags.append("This SKU is out of stock, so recent sales may be lower than real demand.")
    if assumed:
        flags.append("The supplier's lead time is assumed, not recorded.")
    if decision is not None and decision.kind == "purchase_order":
        flags.append(BUYING_SHEET_NOTE)
    others = [describe(item, inputs.min_confidence).text for item in decisions
              if item is not decision and item.kind != "safety_stock_update" and decision is not None]
    return {
        "title": _title(advice, decision), "sku_code": meta.sku_code, "product_name": meta.product_name,
        "variant": meta.variant, "group": rank.group, "lead": lead_sentence(advice, decision),
        "speed": speed_sentence(rank.units_per_week, rank.faster_than_pct, rank.no_recent_sales),
        "working": order_working(decision.inputs, decision.units) if decision and decision.kind == "purchase_order" else [],
        "facts": facts, "readiness_reasons": reasons, "warehouses": warehouses, "other_actions": others,
        "flags": flags, "decision_id": advice.decision_id, "run_id": str(inputs.run.id),
    }
```

- [ ] **Step 8: Add the route**

In `backend/app/routers/forecast_board.py`, add `import uuid` and change the fastapi import to `from fastapi import APIRouter, HTTPException, Query, Request`. Add `from app.services.forecast_board_why import why`, then append:

```python
@router.get("/skus/{sku_id}/why")
async def get_why(sku_id: uuid.UUID, request: Request, ctx: ActiveIndustry, tenant_id: TenantId) -> dict[str, Any]:
    async with request.app.state.db.session(str(tenant_id)) as session:
        data = await why(session, tenant_id=tenant_id, industry=ctx.code, sku_id=sku_id)
    if data is None:
        raise HTTPException(status_code=404, detail="SKU not found on the board")
    return data
```

- [ ] **Step 9: Run the tests**

Run: `cd backend && uv run pytest tests/test_sku_explanation.py tests/test_forecast_board_why.py -v`
Expected: 10 passed

- [ ] **Step 10: Commit**

```bash
git add backend/app/services/sku_explanation.py backend/app/services/forecast_board_why.py backend/app/routers/forecast_board.py backend/tests/test_sku_explanation.py backend/tests/test_forecast_board_why.py
git commit -m "feat(board): explain each SKU's advice" -- backend/app/services/sku_explanation.py backend/app/services/forecast_board_why.py backend/app/routers/forecast_board.py backend/tests/test_sku_explanation.py backend/tests/test_forecast_board_why.py
```

---

### Task 8: Excel download

**Files:**
- Create: `backend/app/services/forecast_board_export.py`
- Modify: `backend/app/routers/export.py`
- Modify: `frontend/src/api/export.ts`
- Test: `backend/tests/test_forecast_board_export.py`

**Interfaces:**
- Consumes: `load_inputs`, `ordered_ids`, `GROUPS`.
- Produces: `board_workbook(session, *, tenant_id, industry, now=None) -> bytes`, route `GET /export/forecast-board.xlsx`, `exportApi.forecastBoardXlsx(industry)`.

- [ ] **Step 1: Write the failing test**

```python
from datetime import UTC, datetime
from io import BytesIO

import openpyxl
from board_fixtures import order, seed_board


async def test_download_lists_group_advice_and_reason(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(order(tenant, ids[0], run))
    response = await client.get("/api/v1/export/forecast-board.xlsx", headers=headers)
    assert response.status_code == 200, response.text
    assert "sanket_sku_board_fashion" in response.headers["content-disposition"]
    sheet = openpyxl.load_workbook(BytesIO(response.content)).active
    rows = list(sheet.iter_rows(values_only=True))
    assert rows[0] == ("Group", "Product", "SKU", "Units per week", "Trend", "Advice", "Reason", "Days of stock")
    assert rows[1][:3] == ("Good", "Synthetic kurta, Black M0", "BRD-000")
    assert rows[1][5] == "Order 140 units this week"
    assert len(rows) == 11


async def test_download_is_empty_without_a_forecast(client, signed_in_workspace):
    _, headers = await signed_in_workspace()
    response = await client.get("/api/v1/export/forecast-board.xlsx", headers=headers)
    assert response.status_code == 200
    assert len(list(openpyxl.load_workbook(BytesIO(response.content)).active.iter_rows())) == 1
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_forecast_board_export.py -v`
Expected: FAIL with status 404

- [ ] **Step 3: Write the workbook builder**

Create `backend/app/services/forecast_board_export.py`:

```python
"""Excel copy of the SKU board. Every SKU, in the same order as the page."""
from __future__ import annotations

import io
import uuid
from datetime import UTC, datetime

import openpyxl
from openpyxl.styles import Font
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.coverage import coverage
from app.services.forecast_board import GROUPS, load_inputs, ordered_ids, recent_weeks, trend_pct
from app.models.enums import IndustryCode
from app.services.spreadsheet import _spreadsheet_cell
from app.services.sku_advice import with_cover

HEADERS = ("Group", "Product", "SKU", "Units per week", "Trend", "Advice", "Reason", "Days of stock")
_LABELS = {"good": "Good", "mid": "Mid", "low": "Low", "new": "Too new to rank"}


async def board_workbook(session: AsyncSession, *, tenant_id: uuid.UUID, industry: str,
                         now: datetime | None = None) -> bytes:
    now = now or datetime.now(UTC)
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.title = "SKU board"
    sheet.append(HEADERS)
    for cell in sheet[1]:
        cell.font = Font(bold=True)
    inputs = await load_inputs(session, tenant_id=tenant_id, industry=industry, now=now)
    if inputs.run is not None:
        ids = [(group, sid) for group in GROUPS for sid in ordered_ids(inputs, group, "", False, None)]
        meta = [inputs.company.meta[sid] for _, sid in ids]
        uuids = [item.sku_id for item in meta]
        cover = await coverage(session, tenant_id=tenant_id, industry=industry, now=now, sku_ids=uuids) if uuids else {"skus": []}
        days = {item["sku_id"]: item["sku_wide"]["cover_days"] for item in cover["skus"]}
        history = await recent_weeks(session, tenant_id, IndustryCode(industry), meta, now)
        for (group, sid), item in zip(ids, meta, strict=True):
            advice = with_cover(inputs.advice[sid], days.get(sid))
            trend = trend_pct(history.get(item.sku_id, []))
            name = f"{item.product_name}, {item.variant}" if item.variant else item.product_name
            sheet.append([_spreadsheet_cell(value) for value in (
                _LABELS[group], name, item.sku_code,
                round(inputs.company.ranking.ranks[sid].units_per_week, 1),
                None if trend is None else f"{trend:+d}%", advice.text, advice.note,
                None if days.get(sid) is None else round(days[sid]),
            )])
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()
```

- [ ] **Step 4: Add the route and client call**

In `backend/app/routers/export.py`, add above `@router.get("/signals.csv")`:

```python
@router.get("/forecast-board.xlsx")
async def export_forecast_board(request: Request, ctx: ActiveIndustry, tenant_id: TenantId) -> Response:
    """Download the Good / Mid / Low board with its advice."""
    from app.services.forecast_board_export import board_workbook

    async with request.app.state.db.session(str(tenant_id)) as session:
        content = await board_workbook(session, tenant_id=tenant_id, industry=ctx.code)
    return Response(
        content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="sanket_sku_board_{ctx.code}.xlsx"'},
    )
```

In `frontend/src/api/export.ts`, add after `forecastXlsx`:

```ts
  forecastBoardXlsx: async (industry: string) => {
    const resp = await apiClient.get("/export/forecast-board.xlsx", { responseType: "blob" });
    triggerDownload(resp.data as Blob, `sanket_sku_board_${industry}.xlsx`);
  },
```

- [ ] **Step 5: Run the tests**

Run: `cd backend && uv run pytest tests/test_forecast_board_export.py -v`
Expected: 2 passed

- [ ] **Step 6: Commit**

```bash
git add backend/app/services/forecast_board_export.py backend/tests/test_forecast_board_export.py
git commit -m "feat(board): download the board as Excel" -- backend/app/services/forecast_board_export.py backend/tests/test_forecast_board_export.py
```

`export.py` and `export.ts` stay uncommitted (Global Constraints).

---

### Task 9: Client calls, small chart and card

**Files:**
- Create: `frontend/src/api/forecastBoard.ts`
- Create: `frontend/src/components/forecast-board/SkuSparkline.tsx`
- Create: `frontend/src/components/forecast-board/SkuCard.tsx`
- Test: `frontend/src/components/forecast-board/SkuCard.test.tsx`

**Interfaces:**
- Produces: types `BoardCard`, `BoardGroup`, `BoardFilter`, `BoardResponse`, `BoardCardsResponse`, `WhyResponse`, and `forecastBoardApi.get(params)`, `.cards(params)`, `.why(skuId)`. `SkuCard({ card, onWhy })`. `SkuSparkline({ history, forecast, label })`.

- [ ] **Step 1: Write the client**

Create `frontend/src/api/forecastBoard.ts`:

```ts
import { apiClient } from "@/api/client";

export type BoardGroup = "good" | "mid" | "low" | "new" | "all";
export type BoardFilter = "order" | "move" | "excess" | "needs_check";
export type AdviceState = "act" | "check" | "blocked" | "decided" | "none";

export interface BoardCard {
  sku_id: string;
  sku_code: string;
  product_name: string;
  variant: string | null;
  group: BoardGroup;
  speed: { units_per_week: number; units_90: number; faster_than_pct: number | null };
  /** Last 4 complete weeks against the 4 before. null when there is nothing to compare. */
  trend_pct: number | null;
  /** Zero is an observed zero. Weeks before the first sale are left out. */
  history: { week: string; units: number }[];
  forecast: { week: string; p10: number; p50: number; p90: number }[];
  cover_days: number | null;
  advice: { state: AdviceState; kind: string | null; text: string; note: string; urgency: string | null;
    more_actions: number; decision_id: string | null };
}

export interface BoardResponse {
  state: "ready" | "no_forecast" | "no_sales" | "few_skus";
  reason: string | null;
  run: { id: string; completed_at: string | null; horizon_weeks: number; source: string | null } | null;
  advice: { updated_at: string | null; current: boolean; blocked_reason: string | null };
  summary: Record<BoardFilter, number>;
  groups: Partial<Record<BoardGroup, { count: number; cards: BoardCard[] }>>;
  hidden_no_stock_no_sales: number;
}

export interface BoardCardsResponse { group: BoardGroup; total: number; offset: number; limit: number; cards: BoardCard[] }

export interface WhyResponse {
  title: string;
  sku_code: string;
  product_name: string;
  variant: string | null;
  group: BoardGroup;
  lead: string;
  speed: string;
  /** Rows that add up to the last row, which has total: true. */
  working: { label: string; units: number; total?: boolean }[];
  facts: string[];
  readiness_reasons: string[];
  warehouses: { name: string; available_units: number; weekly_units: number | null; cover_days: number | null; status: string | null }[];
  other_actions: string[];
  flags: string[];
  decision_id: string | null;
  run_id: string;
}

export interface BoardParams { search?: string; needsAction?: boolean; filter?: BoardFilter | null }

const query = ({ search, needsAction, filter }: BoardParams) => ({
  ...(search ? { search } : {}), ...(needsAction ? { needs_action: true } : {}), ...(filter ? { filter } : {}),
});

export const forecastBoardApi = {
  get: (params: BoardParams = {}) =>
    apiClient.get<BoardResponse>("/forecasts/board", { params: query(params) }).then((r) => r.data),
  cards: (group: BoardGroup, offset: number, limit: number, params: BoardParams = {}) =>
    apiClient.get<BoardCardsResponse>("/forecasts/board/cards", { params: { group, offset, limit, ...query(params) } }).then((r) => r.data),
  why: (skuId: string) =>
    apiClient.get<WhyResponse>(`/forecasts/board/skus/${skuId}/why`).then((r) => r.data),
};
```

- [ ] **Step 2: Write the failing test**

Create `frontend/src/components/forecast-board/SkuCard.test.tsx`:

```tsx
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { BoardCard } from "@/api/forecastBoard";
import { SkuCard } from "./SkuCard";

const card = (over: Partial<BoardCard> = {}): BoardCard => ({
  sku_id: "s1", sku_code: "KRT-BLK-M", product_name: "Cotton kurta", variant: "Black M", group: "good",
  speed: { units_per_week: 28, units_90: 360, faster_than_pct: 85 }, trend_pct: 12,
  history: [{ week: "2026-10-19", units: 24 }, { week: "2026-10-26", units: 0 }],
  forecast: [{ week: "2026-11-02", p10: 20, p50: 30, p90: 41 }, { week: "2026-11-09", p10: 22, p50: 33, p90: 44 }],
  cover_days: 9,
  advice: { state: "act", kind: "purchase_order", text: "Order 140 units this week", note: "Stock lasts 9 days, supplier takes 14", urgency: "high", more_actions: 0, decision_id: "d" },
  ...over,
});

it("shows the name, code, trend, advice and reason", () => {
  render(<SkuCard card={card()} onWhy={() => {}} />);
  expect(screen.getByRole("article", { name: "Cotton kurta, Black M" })).toBeInTheDocument();
  expect(screen.getByText("KRT-BLK-M")).toBeInTheDocument();
  expect(screen.getByText("+12%")).toBeInTheDocument();
  expect(screen.getByText("Order 140 units this week")).toBeInTheDocument();
  expect(screen.getByText("Stock lasts 9 days, supplier takes 14")).toBeInTheDocument();
});

it("opens the explanation for this card", () => {
  const onWhy = vi.fn();
  const item = card();
  render(<SkuCard card={item} onWhy={onWhy} />);
  fireEvent.click(screen.getByRole("button", { name: "Why this advice? Cotton kurta, Black M" }));
  expect(onWhy).toHaveBeenCalledWith(item);
});

it("says when there is no trend to show and counts further actions", () => {
  render(<SkuCard card={card({ trend_pct: null, advice: { ...card().advice, more_actions: 2 } })} onWhy={() => {}} />);
  expect(screen.getByText("No trend yet")).toBeInTheDocument();
  expect(screen.getByText("+2 more actions")).toBeInTheDocument();
});

it("describes the chart in words, keeps zero weeks and shows a range", () => {
  render(<SkuCard card={card()} onWhy={() => {}} />);
  const chart = screen.getByRole("img", { name: "Sold 0 units last week. Expected about 30 units next." });
  expect(chart.querySelector('[data-series="past"]')?.getAttribute("points")?.split(" ")).toHaveLength(2);
  expect(chart.querySelector('[data-series="forecast"]')).toBeInTheDocument();
  expect(chart.querySelector('[data-series="range"]')).toBeInTheDocument();
});

it("shows a card with no chart data honestly", () => {
  render(<SkuCard card={card({ history: [], forecast: [] })} onWhy={() => {}} />);
  expect(screen.getByText("No sales or forecast yet")).toBeInTheDocument();
});

it("shows the week under the pointer", () => {
  render(<SkuCard card={card()} onWhy={() => {}} />);
  const chart = screen.getByRole("img");
  chart.getBoundingClientRect = () => ({ left: 0, width: 300 }) as DOMRect;
  fireEvent.mouseMove(chart, { clientX: 300 });
  expect(screen.getByText("Week of 9 Nov · about 33 units")).toBeInTheDocument();
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/components/forecast-board/SkuCard.test.tsx`
Expected: FAIL with `Failed to resolve import "./SkuCard"`

- [ ] **Step 4: Write the small chart**

Create `frontend/src/components/forecast-board/SkuSparkline.tsx`:

```tsx
import { useState, type MouseEvent } from "react";
import { format, parseISO } from "date-fns";
import type { BoardCard } from "@/api/forecastBoard";
import { fmtNumber } from "@/utils/format";

const W = 240;
const H = 56;
const PAD = 4;

/** Past sales solid, forecast dashed, likely range shaded. Exact weeks live in the pop-up. */
export function SkuSparkline({ history, forecast, label }: Pick<BoardCard, "history" | "forecast"> & { label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const points = [
    ...history.map((p) => ({ week: p.week, value: p.units, estimate: false })),
    ...forecast.map((p) => ({ week: p.week, value: p.p50, estimate: true })),
  ];
  if (!points.length) return <p className="grid h-14 place-items-center text-xs text-content-muted">No sales or forecast yet</p>;

  const top = Math.max(1, ...history.map((p) => p.units), ...forecast.map((p) => p.p90));
  const x = (i: number) => (points.length === 1 ? W / 2 : (i / (points.length - 1)) * W);
  const y = (value: number) => H - PAD - (value / top) * (H - PAD * 2);
  const line = (values: number[], offset: number) => values.map((value, i) => `${x(i + offset).toFixed(1)},${y(value).toFixed(1)}`).join(" ");
  const start = history.length;
  const band = [...forecast.map((p, i) => `${x(start + i).toFixed(1)},${y(p.p90).toFixed(1)}`),
    ...forecast.map((p, i) => `${x(start + i).toFixed(1)},${y(p.p10).toFixed(1)}`).reverse()].join(" ");
  const onMove = (event: MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = box.width ? (event.clientX - box.left) / box.width : 0;
    setHover(Math.min(points.length - 1, Math.max(0, Math.round(share * (points.length - 1)))));
  };
  const shown = hover == null ? null : points[hover];

  return (
    <div role="img" aria-label={label} className="relative" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" aria-hidden="true">
        {forecast.length > 1 && <polygon data-series="range" points={band} fill="var(--chart-forecast)" fillOpacity={0.14} />}
        {history.length > 1 && <polyline data-series="past" points={line(history.map((p) => p.units), 0)} fill="none" stroke="var(--chart-actual)" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
        {forecast.length > 1 && <polyline data-series="forecast" points={line(forecast.map((p) => p.p50), start)} fill="none" stroke="var(--chart-forecast)" strokeWidth={2} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
        {history.length === 1 && <circle data-series="past" cx={x(0)} cy={y(history[0].units)} r={3} fill="var(--chart-actual)" />}
        {forecast.length === 1 && <circle data-series="forecast" cx={x(start)} cy={y(forecast[0].p50)} r={3} fill="var(--chart-forecast)" />}
      </svg>
      {shown && <p aria-hidden="true" className="pointer-events-none absolute -top-2 right-0 rounded bg-surface-2 px-1.5 py-0.5 text-[11px] text-content shadow-sm">
        Week of {format(parseISO(shown.week), "d MMM")} · {shown.estimate ? "about " : ""}{fmtNumber(shown.value)} units
      </p>}
    </div>
  );
}
```

- [ ] **Step 5: Write the card**

Create `frontend/src/components/forecast-board/SkuCard.tsx`:

```tsx
import type { BoardCard } from "@/api/forecastBoard";
import { fmtNumber } from "@/utils/format";
import { SkuSparkline } from "./SkuSparkline";

export const cardTitle = (card: Pick<BoardCard, "product_name" | "variant">) =>
  card.variant ? `${card.product_name}, ${card.variant}` : card.product_name;

function chartLabel(card: BoardCard) {
  const last = card.history.at(-1);
  const next = card.forecast[0];
  const past = last ? `Sold ${fmtNumber(last.units)} units last week.` : "No sales recorded yet.";
  return `${past} ${next ? `Expected about ${fmtNumber(next.p50)} units next.` : "No forecast yet."}`;
}

const trendText = (pct: number | null) => (pct == null ? "No trend yet" : pct === 0 ? "Flat" : `${pct > 0 ? "+" : ""}${pct}%`);

export function SkuCard({ card, onWhy }: { card: BoardCard; onWhy: (card: BoardCard) => void }) {
  const title = cardTitle(card);
  const { advice } = card;
  return (
    <article aria-label={title} className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-line bg-surface p-4 shadow-sm">
      <h3 className="t-card break-words">{title}</h3>
      <p className="flex items-baseline justify-between gap-2 text-xs text-content-muted">
        <span className="min-w-0 truncate font-mono">{card.sku_code}</span>
        <span className="shrink-0 tabular-nums" title="Last 4 weeks against the 4 before">{trendText(card.trend_pct)}</span>
      </p>
      <SkuSparkline history={card.history} forecast={card.forecast} label={chartLabel(card)} />
      <p className="text-sm font-medium leading-snug text-content">{advice.text}</p>
      {advice.note && <p className="text-xs leading-relaxed text-content-muted">{advice.note}</p>}
      {advice.more_actions > 0 && <p className="text-xs text-content-muted">+{advice.more_actions} more {advice.more_actions === 1 ? "action" : "actions"}</p>}
      <button type="button" aria-label={`Why this advice? ${title}`} onClick={() => onWhy(card)}
        className="focus-ring mt-auto self-start rounded pt-1 text-left text-xs font-medium text-accent underline underline-offset-2">
        Why this advice?
      </button>
    </article>
  );
}
```

- [ ] **Step 6: Run the tests**

Run: `cd frontend && npx vitest run src/components/forecast-board/SkuCard.test.tsx`
Expected: 6 passed

- [ ] **Step 7: Commit**

```bash
git add frontend/src/api/forecastBoard.ts frontend/src/components/forecast-board/SkuSparkline.tsx frontend/src/components/forecast-board/SkuCard.tsx frontend/src/components/forecast-board/SkuCard.test.tsx
git commit -m "feat(board): add the compact SKU card" -- frontend/src/api/forecastBoard.ts frontend/src/components/forecast-board/SkuSparkline.tsx frontend/src/components/forecast-board/SkuCard.tsx frontend/src/components/forecast-board/SkuCard.test.tsx
```

---

### Task 10: The pop-up

**Files:**
- Create: `frontend/src/components/forecast-board/LocationForecastView.tsx`
- Create: `frontend/src/components/forecast-board/WhyDialog.tsx`
- Test: `frontend/src/components/forecast-board/WhyDialog.test.tsx`

**Interfaces:**
- Consumes: `forecastBoardApi.why`, `BoardCard`, `WhyResponse`, `cardTitle`.
- Produces: `WhyDialog({ card, onClose })`, `LocationForecastView({ skuId, runId })`.

- [ ] **Step 1: Move `LocationForecastView`**

Create `frontend/src/components/forecast-board/LocationForecastView.tsx` holding the function from `frontend/src/pages/Forecasts.tsx:209-234`, unchanged, with this header:

```tsx
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { locationsApi } from "@/api/locations";
import { Select } from "@/components/ui/Select";
import { Table, type Column } from "@/components/ui/Table";
import { LoadingState, QueryBoundary } from "@/components/ui/StateViews";

export function LocationForecastView({ skuId, runId }: { skuId: string; runId: string | undefined }) {
```

- [ ] **Step 2: Write the failing test**

Create `frontend/src/components/forecast-board/WhyDialog.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import type { BoardCard, WhyResponse } from "@/api/forecastBoard";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const api = vi.hoisted(() => ({ why: vi.fn(), forecast: vi.fn() }));
vi.mock("@/api/forecastBoard", () => ({ forecastBoardApi: { why: api.why } }));
vi.mock("@/api/locations", () => ({ locationsApi: { forecast: api.forecast } }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

import { WhyDialog } from "./WhyDialog";

const card: BoardCard = {
  sku_id: "s1", sku_code: "KRT-BLK-M", product_name: "Cotton kurta", variant: "Black M", group: "good",
  speed: { units_per_week: 28, units_90: 360, faster_than_pct: 85 }, trend_pct: 12,
  history: [{ week: "2026-10-26", units: 24 }], forecast: [{ week: "2026-11-02", p10: 20, p50: 30, p90: 41 }],
  cover_days: 9,
  advice: { state: "act", kind: "purchase_order", text: "Order 140 units this week", note: "", urgency: "high", more_actions: 0, decision_id: "d" },
};
const why: WhyResponse = {
  title: "Why order 140 units?", sku_code: "KRT-BLK-M", product_name: "Cotton kurta", variant: "Black M", group: "good",
  lead: "You'll run out in about 9 days, but new stock takes 14 days to arrive.",
  speed: "Sells about 28 a week, faster than 85% of your SKUs.",
  working: [{ label: "Expected sales in the next 42 days", units: 180 }, { label: "Stock you already have", units: -40 }, { label: "Order now", units: 140, total: true }],
  facts: ["Sales rose 12% over the last 4 weeks"], readiness_reasons: ["Only 40 weeks of sales"],
  warehouses: [{ name: "Delhi", available_units: 42, weekly_units: 16, cover_days: 18, status: "healthy" },
    { name: "Pune", available_units: 12, weekly_units: null, cover_days: null, status: null }],
  other_actions: ["Move 30 units to Pune"], flags: ["The supplier's lead time is assumed, not recorded."],
  decision_id: "d", run_id: "run-1",
};
const renderDialog = (value: BoardCard | null = card, onClose = () => {}) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><WhyDialog card={value} onClose={onClose} /></MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => { api.why.mockReset(); api.why.mockResolvedValue(why); });

it("shows the answer, the working, what shaped the forecast and each warehouse", async () => {
  renderDialog();
  const dialog = await screen.findByRole("dialog", { name: "Why order 140 units?" });
  expect(within(dialog).getByText(/You'll run out in about 9 days/)).toBeInTheDocument();
  expect(within(dialog).getByText("Sells about 28 a week, faster than 85% of your SKUs.")).toBeInTheDocument();
  expect(within(dialog).getByText("Expected sales in the next 42 days")).toBeInTheDocument();
  expect(within(dialog).getByText("− 40")).toBeInTheDocument();
  expect(within(dialog).getByText("140 units")).toBeInTheDocument();
  expect(within(dialog).getByText("Sales rose 12% over the last 4 weeks")).toBeInTheDocument();
  expect(within(dialog).getByRole("row", { name: /Delhi 42 16 18 days/ })).toBeInTheDocument();
  expect(within(dialog).getByRole("row", { name: /Pune 12 No data Unknown/ })).toBeInTheDocument();
  expect(within(dialog).getByText("Move 30 units to Pune")).toBeInTheDocument();
  expect(within(dialog).getByText(/lead time is assumed/)).toBeInTheDocument();
  expect(api.why).toHaveBeenCalledWith("s1");
});

it("does not load until a card is chosen", () => {
  renderDialog(null);
  expect(api.why).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("offers a retry when the explanation fails", async () => {
  api.why.mockRejectedValue(new Error("offline"));
  renderDialog();
  expect(await screen.findByRole("button", { name: "Retry explanation" })).toBeInTheDocument();
});

it("links to Decisions when there is a decision and closes", async () => {
  const onClose = vi.fn();
  renderDialog(card, onClose);
  await screen.findByText(/You'll run out/);
  expect(screen.getByRole("link", { name: "Open in Decisions" })).toHaveAttribute("href", "/workspace/decisions");
  await userEvent.setup().click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalled();
});

it("hides the working when no order is involved", async () => {
  api.why.mockResolvedValue({ ...why, working: [], decision_id: null });
  renderDialog();
  await screen.findByText(/You'll run out/);
  expect(screen.queryByText("How we got to this number")).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Open in Decisions" })).not.toBeInTheDocument();
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/components/forecast-board/WhyDialog.test.tsx`
Expected: FAIL with `Failed to resolve import "./WhyDialog"`

- [ ] **Step 4: Write the dialog**

Create `frontend/src/components/forecast-board/WhyDialog.tsx`:

```tsx
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { forecastBoardApi, type BoardCard, type WhyResponse } from "@/api/forecastBoard";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { LoadingState, QueryBoundary } from "@/components/ui/StateViews";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useAuthStore } from "@/stores/auth";
import { fmtNumber } from "@/utils/format";
import { LocationForecastView } from "./LocationForecastView";
import { cardTitle } from "./SkuCard";

const signed = (units: number) => (units < 0 ? `− ${fmtNumber(-units)}` : fmtNumber(units));
const Label = ({ children }: { children: string }) => <h3 className="mb-1 mt-4 text-xs font-medium text-content">{children}</h3>;

function Working({ rows }: { rows: WhyResponse["working"] }) {
  return <dl className="text-sm">
    {rows.map((row) => <div key={row.label} className={row.total ? "mt-1 flex justify-between gap-4 border-t border-line-strong pt-1.5 font-medium text-content" : "flex justify-between gap-4 py-0.5"}>
      <dt>{row.label}</dt>
      <dd className="tabular-nums text-content">{row.total ? `${fmtNumber(row.units)} units` : signed(row.units)}</dd>
    </div>)}
  </dl>;
}

function Warehouses({ rows }: { rows: WhyResponse["warehouses"] }) {
  return <table className="w-full text-left text-sm tabular-nums">
    <caption className="sr-only">Stock and sales by warehouse</caption>
    <thead className="text-xs text-content-muted"><tr>
      <th scope="col" className="py-1 font-medium">Warehouse</th>
      <th scope="col" className="py-1 text-right font-medium">In stock</th>
      <th scope="col" className="py-1 text-right font-medium">Sold per week</th>
      <th scope="col" className="py-1 text-right font-medium">Lasts</th>
    </tr></thead>
    <tbody>{rows.map((row) => <tr key={row.name} className="border-t border-line text-content">
      <th scope="row" className="py-1 font-normal">{row.name}</th>
      <td className="py-1 text-right">{fmtNumber(row.available_units)}</td>
      <td className="py-1 text-right">{row.weekly_units == null ? "No data" : fmtNumber(row.weekly_units)}</td>
      <td className="py-1 text-right">{row.cover_days == null ? "Unknown" : `${fmtNumber(row.cover_days)} days`}</td>
    </tr>)}</tbody>
  </table>;
}

function Body({ card, data }: { card: BoardCard; data: WhyResponse }) {
  return <>
    <p className="text-xs text-content-muted">{cardTitle(data)} · {data.sku_code}</p>
    <p className="mt-3 rounded-lg bg-surface-2 p-3 text-sm leading-relaxed text-content">{data.lead}</p>
    <p className="mt-2 text-sm">{data.speed}</p>
    {data.working.length > 0 && <><Label>How we got to this number</Label><Working rows={data.working} /></>}
    {data.other_actions.length > 0 && <><Label>Also suggested</Label><ul className="list-disc space-y-0.5 pl-5">{data.other_actions.map((text) => <li key={text}>{text}</li>)}</ul></>}
    {data.facts.length > 0 && <><Label>What shaped this forecast</Label><ul className="list-disc space-y-0.5 pl-5">{data.facts.map((text) => <li key={text}>{text}</li>)}{data.readiness_reasons.map((text) => <li key={text}>{text}</li>)}</ul></>}
    {data.warehouses.length > 0 && <><Label>By warehouse</Label><Warehouses rows={data.warehouses} /></>}
    {data.flags.length > 0 && <ul className="mt-3 space-y-1 text-xs">{data.flags.map((text) => <li key={text}>{text}</li>)}</ul>}
    <details className="mt-4 border-t border-line pt-3">
      <summary className="focus-ring cursor-pointer rounded py-1 text-sm font-medium text-content">See the full chart</summary>
      <div className="mt-3"><ForecastChart compact height={220} unitLabel="units / week"
        rows={card.forecast.map((p) => ({ sku_id: card.sku_id, forecast_date: p.week, p10: p.p10, p50: p.p50, p90: p.p90 }))}
        history={card.history.map((p) => ({ date: p.week, actual: p.units }))} /></div>
    </details>
    <details className="mt-2 border-t border-line pt-3">
      <summary className="focus-ring cursor-pointer rounded py-1 text-sm font-medium text-content">Forecast by warehouse</summary>
      <div className="mt-3"><LocationForecastView skuId={card.sku_id} runId={data.run_id} /></div>
    </details>
  </>;
}

export function WhyDialog({ card, onClose }: { card: BoardCard | null; onClose: () => void }) {
  const tenant = useAuthStore((state) => state.tenantId);
  const industry = useWorkspaceIndustry();
  const query = useQuery({
    queryKey: ["forecast-board-why", tenant, industry, card?.sku_id],
    queryFn: () => forecastBoardApi.why(card!.sku_id),
    enabled: card != null, retry: false,
  });
  return <Modal open={card != null} onClose={onClose} size="lg" title={query.data?.title ?? "Why this advice?"}
    footer={<>
      <Button variant="secondary" onClick={onClose}>Close</Button>
      {query.data?.decision_id && <Link to="/workspace/decisions" className="btn-secondary">Open in Decisions</Link>}
    </>}>
    {card && <QueryBoundary query={query} loading={<LoadingState variant="lines" rows={5} label="Loading explanation" />}
      errorTitle="This explanation could not be loaded" retryLabel="Retry explanation">
      {(data) => <Body card={card} data={data} />}
    </QueryBoundary>}
  </Modal>;
}
```

- [ ] **Step 5: Run the tests**

Run: `cd frontend && npx vitest run src/components/forecast-board/WhyDialog.test.tsx`
Expected: 5 passed

- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/forecast-board/LocationForecastView.tsx frontend/src/components/forecast-board/WhyDialog.tsx frontend/src/components/forecast-board/WhyDialog.test.tsx
git commit -m "feat(board): add the why-this-advice pop-up" -- frontend/src/components/forecast-board/LocationForecastView.tsx frontend/src/components/forecast-board/WhyDialog.tsx frontend/src/components/forecast-board/WhyDialog.test.tsx
```

---

### Task 11: The board

**Files:**
- Create: `frontend/src/components/forecast-board/ForecastBoard.tsx`
- Test: `frontend/src/components/forecast-board/ForecastBoard.test.tsx`

**Interfaces:**
- Consumes: `forecastBoardApi`, `SkuCard`, `WhyDialog`, `decisionsApi.refresh`, `exportApi.forecastBoardXlsx`.
- Produces: `ForecastBoard()`, which Plan 2 extends with a `source` prop.

- [ ] **Step 1: Write the failing test**

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import type { BoardCard, BoardResponse } from "@/api/forecastBoard";

const api = vi.hoisted(() => ({ get: vi.fn(), cards: vi.fn(), why: vi.fn(), refresh: vi.fn(), xlsx: vi.fn() }));
vi.mock("@/api/forecastBoard", () => ({ forecastBoardApi: { get: api.get, cards: api.cards, why: api.why } }));
vi.mock("@/api/decisions", () => ({ decisionsApi: { refresh: api.refresh } }));
vi.mock("@/api/export", () => ({ exportApi: { forecastBoardXlsx: api.xlsx } }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

import { ForecastBoard } from "./ForecastBoard";

const card = (code: string): BoardCard => ({
  sku_id: code, sku_code: code, product_name: `Product ${code}`, variant: null, group: "good",
  speed: { units_per_week: 10, units_90: 120, faster_than_pct: 50 }, trend_pct: 0,
  history: [{ week: "2026-10-26", units: 10 }], forecast: [{ week: "2026-11-02", p10: 8, p50: 10, p90: 12 }], cover_days: 20,
  advice: { state: "none", kind: null, text: "No action needed", note: "Stock lasts 20 days", urgency: null, more_actions: 0, decision_id: null },
});
const response = (over: Partial<BoardResponse> = {}): BoardResponse => ({
  state: "ready", reason: null, run: { id: "run-1", completed_at: "2026-11-02T00:00:00Z", horizon_weeks: 12, source: "chronos" },
  advice: { updated_at: "2026-11-02T00:00:00Z", current: true, blocked_reason: null },
  summary: { order: 14, move: 3, excess: 22, needs_check: 5 },
  groups: { good: { count: 120, cards: [card("A1")] }, mid: { count: 300, cards: [card("B1")] }, low: { count: 180, cards: [card("C1")] }, new: { count: 0, cards: [] } },
  hidden_no_stock_no_sales: 0, ...over,
});
const renderBoard = (route = "/") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[route]}><ForecastBoard /></MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => { vi.clearAllMocks(); api.get.mockResolvedValue(response()); });

it("shows the summary and three sections with counts", async () => {
  renderBoard();
  expect(await screen.findByRole("button", { name: "Order now 14" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Move between warehouses 3" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Too much stock 22" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Needs checking 5" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Good" })).toBeInTheDocument();
  expect(screen.getByText("120 SKUs, your fastest sellers")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Mid" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Low" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Too new to rank" })).not.toBeInTheDocument();
  expect(screen.getByText("Past sales")).toBeInTheDocument();
});

it("filters when a summary tile is pressed and clears when pressed again", async () => {
  renderBoard();
  const tile = await screen.findByRole("button", { name: "Order now 14" });
  await userEvent.setup().click(tile);
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(expect.objectContaining({ filter: "order" })));
  expect(tile).toHaveAttribute("aria-pressed", "true");
  await userEvent.setup().click(tile);
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(expect.objectContaining({ filter: null })));
});

it("searches and narrows to SKUs that need action", async () => {
  renderBoard();
  await screen.findByRole("heading", { name: "Good" });
  fireEvent.change(screen.getByRole("searchbox", { name: "Search SKUs" }), { target: { value: "kurta" } });
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(expect.objectContaining({ search: "kurta" })));
  await userEvent.setup().click(screen.getByRole("checkbox", { name: "Only SKUs that need action" }));
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(expect.objectContaining({ needsAction: true })));
});

it("opens one group with paging and goes back", async () => {
  api.cards.mockResolvedValue({ group: "good", total: 120, offset: 0, limit: 24, cards: [card("A1"), card("A2")] });
  renderBoard();
  const section = (await screen.findByRole("heading", { name: "Good" })).closest("section") as HTMLElement;
  await userEvent.setup().click(within(section).getByRole("link", { name: "See all 120" }));
  expect(await screen.findByText("Product A2")).toBeInTheDocument();
  expect(api.cards).toHaveBeenCalledWith("good", 0, 24, expect.any(Object));
  expect(screen.getByText("1–24 of 120 SKUs")).toBeInTheDocument();
  await userEvent.setup().click(screen.getByRole("button", { name: "Next page" }));
  await waitFor(() => expect(api.cards).toHaveBeenLastCalledWith("good", 24, 24, expect.any(Object)));
  await userEvent.setup().click(screen.getByRole("link", { name: "Back to all groups" }));
  expect(await screen.findByRole("heading", { name: "Mid" })).toBeInTheDocument();
});

it("offers to update stale advice and reloads", async () => {
  api.get.mockResolvedValue(response({ advice: { updated_at: null, current: false, blocked_reason: "Advice hasn't been worked out for this forecast yet." } }));
  api.refresh.mockResolvedValue({ generated: 3 });
  renderBoard();
  expect(await screen.findByText("Advice hasn't been worked out for this forecast yet.")).toBeInTheDocument();
  await userEvent.setup().click(screen.getByRole("button", { name: "Update advice" }));
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  expect(api.refresh).toHaveBeenCalled();
});

it("says stock changed when advice is out of date without a blocker", async () => {
  api.get.mockResolvedValue(response({ advice: { updated_at: "2026-11-01T00:00:00Z", current: false, blocked_reason: null } }));
  renderBoard();
  expect(await screen.findByText("Stock has changed since this advice was made.")).toBeInTheDocument();
});

it("shows one list when there are too few SKUs to compare", async () => {
  api.get.mockResolvedValue(response({ state: "few_skus", groups: { all: { count: 3, cards: [card("A1")] } } }));
  renderBoard();
  expect(await screen.findByRole("heading", { name: "Not enough SKUs to compare yet" })).toBeInTheDocument();
});

it("explains an empty board and a failed load", async () => {
  api.get.mockResolvedValue(response({ state: "no_sales", reason: "Import sales from the last 90 days to rank your SKUs.", groups: {} }));
  renderBoard();
  expect(await screen.findByText("Import sales from the last 90 days to rank your SKUs.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Go to Integrations" })).toHaveAttribute("href", "/workspace/integrations");
});

it("offers a retry when the board fails", async () => {
  api.get.mockRejectedValue(new Error("offline"));
  renderBoard();
  expect(await screen.findByRole("button", { name: "Retry SKU board" })).toBeInTheDocument();
});

it("counts SKUs left off the board", async () => {
  api.get.mockResolvedValue(response({ hidden_no_stock_no_sales: 40 }));
  renderBoard();
  expect(await screen.findByText("40 SKUs have no stock and no recent sales, so they aren't shown.")).toBeInTheDocument();
});

it("downloads the list", async () => {
  renderBoard();
  await userEvent.setup().click(await screen.findByRole("button", { name: "Download list" }));
  expect(api.xlsx).toHaveBeenCalledWith("fashion");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/components/forecast-board/ForecastBoard.test.tsx`
Expected: FAIL with `Failed to resolve import "./ForecastBoard"`

- [ ] **Step 3: Write the board**

Create `frontend/src/components/forecast-board/ForecastBoard.tsx`:

```tsx
import { useDeferredValue, useState, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { decisionsApi } from "@/api/decisions";
import { exportApi } from "@/api/export";
import { forecastBoardApi, type BoardCard, type BoardFilter, type BoardGroup, type BoardParams, type BoardResponse } from "@/api/forecastBoard";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Clock, Download, Minus, Search, TrendingDown, TrendingUp } from "@/components/ui/icons";
import { ErrorState, LoadingState, QueryBoundary, UnavailableState } from "@/components/ui/StateViews";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useAuthStore } from "@/stores/auth";
import { getErrorMessage } from "@/utils/errors";
import { fmtDateTime, fmtNumber } from "@/utils/format";
import { SkuCard } from "./SkuCard";
import { WhyDialog } from "./WhyDialog";

const PAGE = 24;
const TILES: { key: BoardFilter; label: string }[] = [
  { key: "order", label: "Order now" }, { key: "move", label: "Move between warehouses" },
  { key: "excess", label: "Too much stock" }, { key: "needs_check", label: "Needs checking" },
];
const GROUPS: Record<Exclude<BoardGroup, "all">, { title: string; hint: string; icon: ReactNode }> = {
  good: { title: "Good", hint: "your fastest sellers", icon: <TrendingUp size={18} aria-hidden="true" className="text-emerald-600 dark:text-emerald-300" /> },
  mid: { title: "Mid", hint: "steady sellers", icon: <Minus size={18} aria-hidden="true" className="text-amber-600 dark:text-amber-300" /> },
  low: { title: "Low", hint: "your slowest sellers", icon: <TrendingDown size={18} aria-hidden="true" className="text-rose-600 dark:text-rose-300" /> },
  new: { title: "Too new to rank", hint: "under 4 weeks of sales", icon: <Clock size={18} aria-hidden="true" className="text-content-muted" /> },
};
const skus = (count: number) => `${fmtNumber(count)} ${count === 1 ? "SKU" : "SKUs"}`;

function Legend() {
  return <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-content-muted">
    <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="h-0.5 w-6 bg-[var(--chart-actual)]" />Past sales</span>
    <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="w-6 border-t-2 border-dashed border-[var(--chart-forecast)]" />Forecast</span>
    <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="h-3 w-6 rounded-sm bg-[var(--chart-forecast)] opacity-20" />Likely range</span>
  </div>;
}

function Grid({ cards, onWhy }: { cards: BoardCard[]; onWhy: (card: BoardCard) => void }) {
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{cards.map((card) => <SkuCard key={card.sku_id} card={card} onWhy={onWhy} />)}</div>;
}

function GroupSection({ group, count, cards, onWhy }: { group: Exclude<BoardGroup, "all">; count: number; cards: BoardCard[]; onWhy: (card: BoardCard) => void }) {
  const meta = GROUPS[group];
  return <section aria-labelledby={`board-${group}`} className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      {meta.icon}
      <h2 id={`board-${group}`} className="t-section">{meta.title}</h2>
      <span className="text-sm text-content-muted">{skus(count)}, {meta.hint}</span>
      {count > cards.length && <Link to={`?group=${group}`} className="focus-ring ml-auto rounded text-sm font-medium text-accent underline underline-offset-2">See all {fmtNumber(count)}</Link>}
    </div>
    {cards.length ? <Grid cards={cards} onWhy={onWhy} /> : <p className="t-body">No SKUs match.</p>}
  </section>;
}

function GroupPage({ group, params, onWhy }: { group: BoardGroup; params: BoardParams; onWhy: (card: BoardCard) => void }) {
  const tenant = useAuthStore((state) => state.tenantId);
  const industry = useWorkspaceIndustry();
  const [search, setSearch] = useSearchParams();
  const page = Math.max(0, Number(search.get("page") ?? 1) - 1);
  const query = useQuery({
    queryKey: ["forecast-board", "cards", tenant, industry, group, page, params],
    queryFn: () => forecastBoardApi.cards(group, page * PAGE, PAGE, params),
    retry: false, placeholderData: keepPreviousData,
  });
  const go = (next: number) => setSearch((current) => { const out = new URLSearchParams(current); out.set("page", String(next + 1)); return out; });
  const title = group === "all" ? "All SKUs" : GROUPS[group].title;
  return <section aria-label={title} className="space-y-3">
    <Link to="?" className="focus-ring rounded text-sm font-medium text-accent underline underline-offset-2">Back to all groups</Link>
    <h2 className="t-section">{title}</h2>
    <QueryBoundary query={query} loading={<LoadingState variant="card" label="Loading SKUs" />} errorTitle="These SKUs could not be loaded" retryLabel="Retry SKUs">
      {(data) => <>
        <Grid cards={data.cards} onWhy={onWhy} />
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-content-muted">
          <span>{data.total ? `${fmtNumber(data.offset + 1)}–${fmtNumber(data.offset + PAGE > data.total ? data.total : data.offset + PAGE)} of ${skus(data.total)}` : "No SKUs match."}</span>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={page === 0} onClick={() => go(page - 1)}>Previous page</Button>
            <Button variant="secondary" size="sm" disabled={data.offset + PAGE >= data.total} onClick={() => go(page + 1)}>Next page</Button>
          </div>
        </div>
      </>}
    </QueryBoundary>
  </section>;
}

function AdviceBanner({ board, onUpdate, updating }: { board: BoardResponse; onUpdate: () => void; updating: boolean }) {
  if (board.advice.current) return board.advice.updated_at ? <p className="text-xs text-content-muted">Advice updated {fmtDateTime(board.advice.updated_at)}</p> : null;
  return <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-content">
    <span>{board.advice.blocked_reason ?? "Stock has changed since this advice was made."}</span>
    <Button size="sm" variant="secondary" loading={updating} onClick={onUpdate}>Update advice</Button>
  </div>;
}

export function ForecastBoard() {
  const tenant = useAuthStore((state) => state.tenantId);
  const industry = useWorkspaceIndustry();
  const client = useQueryClient();
  const [params] = useSearchParams();
  const [search, setSearch] = useState("");
  const [needsAction, setNeedsAction] = useState(false);
  const [filter, setFilter] = useState<BoardFilter | null>(null);
  const [selected, setSelected] = useState<BoardCard | null>(null);
  const term = useDeferredValue(search.trim());
  const request: BoardParams = { search: term, needsAction, filter };
  const query = useQuery({
    queryKey: ["forecast-board", "summary", tenant, industry, request],
    queryFn: () => forecastBoardApi.get(request),
    retry: false, placeholderData: keepPreviousData,
  });
  const update = useMutation({
    mutationFn: () => decisionsApi.refresh(),
    onSuccess: () => client.invalidateQueries({ queryKey: ["forecast-board"] }),
    onError: (error: unknown) => { toast.error(getErrorMessage(error, "Advice could not be updated")); },
  });
  const group = params.get("group") as BoardGroup | null;

  if (query.isError) return <ErrorState title="SKU board could not be loaded" retryLabel="Retry SKU board" onRetry={() => void query.refetch()} />;
  if (query.isLoading || !query.data) return <LoadingState variant="card" label="Loading SKU board" />;
  const board = query.data;
  if (board.state === "no_forecast") return null;
  if (board.state === "no_sales") return <UnavailableState title="No recent sales to rank" reason={board.reason ?? ""}
    action={<Link to="/workspace/integrations" className="focus-ring rounded text-sm font-medium text-accent underline">Go to Integrations</Link>} />;

  return <div className="space-y-5">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {TILES.map(({ key, label }) => <button key={key} type="button" aria-pressed={filter === key} aria-label={`${label} ${board.summary[key]}`}
        onClick={() => setFilter(filter === key ? null : key)}
        className={`focus-ring rounded-xl border p-3 text-left transition-colors duration-fast ease-standard ${filter === key ? "border-accent bg-accent-soft" : "border-line bg-surface hover:border-line-strong"}`}>
        <span className="block text-xs text-content-muted">{label}</span>
        <span className="mt-0.5 block font-heading text-2xl font-semibold tabular-nums text-content">{fmtNumber(board.summary[key])}</span>
      </button>)}
    </div>
    <AdviceBanner board={board} onUpdate={() => update.mutate()} updating={update.isPending} />
    <div className="flex flex-wrap items-end gap-4">
      <div className="w-72 max-w-full"><Input type="search" label="Search SKUs" icon={<Search size={15} aria-hidden="true" />} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Product name or SKU" /></div>
      <label className="flex min-h-10 items-center gap-2 text-sm text-content"><input type="checkbox" checked={needsAction} onChange={(event) => setNeedsAction(event.target.checked)} />Only SKUs that need action</label>
      <Button className="ml-auto" variant="secondary" size="sm" icon={<Download size={14} aria-hidden="true" />} onClick={() => void exportApi.forecastBoardXlsx(industry).catch(() => toast.error("Export failed"))}>Download list</Button>
    </div>
    <Legend />
    {group ? <GroupPage group={group} params={request} onWhy={setSelected} />
      : board.state === "few_skus" ? <section aria-labelledby="board-all" className="space-y-2">
          <h2 id="board-all" className="t-section">Not enough SKUs to compare yet</h2>
          <Grid cards={board.groups.all?.cards ?? []} onWhy={setSelected} />
        </section>
      : (["good", "mid", "low", "new"] as const).map((key) => {
          const block = board.groups[key];
          if (!block || (key === "new" && !block.count)) return null;
          return <GroupSection key={key} group={key} count={block.count} cards={block.cards} onWhy={setSelected} />;
        })}
    {board.hidden_no_stock_no_sales > 0 && <p className="text-xs text-content-muted">{skus(board.hidden_no_stock_no_sales)} have no stock and no recent sales, so they aren't shown.</p>}
    <WhyDialog card={selected} onClose={() => setSelected(null)} />
  </div>;
}
```

Check that `Clock`, `Search`, `Minus`, `TrendingDown`, `TrendingUp` and `Download` are exported from `icons.tsx` (they are, used on existing pages), that `Button` accepts `className`, and that `Input` accepts `icon`.

In `frontend/src/api/planningKeys.ts`, add `["forecast-board"],` to `PLANNING_KEYS` after `["forecast-confidence"],`, so an import or stock refresh reloads the board.

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/components/forecast-board/ForecastBoard.test.tsx`
Expected: 11 passed

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/forecast-board/ForecastBoard.tsx frontend/src/components/forecast-board/ForecastBoard.test.tsx frontend/src/api/planningKeys.ts
git commit -m "feat(board): add the good, mid and low board" -- frontend/src/components/forecast-board/ForecastBoard.tsx frontend/src/components/forecast-board/ForecastBoard.test.tsx frontend/src/api/planningKeys.ts
```

---

### Task 12: Put the board on the Forecast page

**Files:**
- Modify: `frontend/src/pages/Forecasts.tsx`
- Modify: `frontend/src/pages/Forecasts.test.tsx`
- Modify: `frontend/src/utils/forecastPresentation.ts` (only if `skuChange` becomes unused)

**Interfaces:**
- Consumes: `ForecastBoard()`.

- [ ] **Step 1: Update the page test first**

In `frontend/src/pages/Forecasts.test.tsx`:

1. Add after the other `vi.mock` lines:

```tsx
vi.mock("@/components/forecast-board/ForecastBoard", () => ({ ForecastBoard: () => <div>Forecast board</div> }));
```

2. Delete these tests, whose behaviour now lives in the board tests: `shows a selected SKU's location forecast and degraded warning`, `pages through more SKUs than fit on one screen`, `filters the forecast table by SKU without changing the saved forecast page`, `returns to the latest run's first page after a refresh completes during pagination`, `keeps pagination usable when the saved run is newer than an old completed refresh`, `names each SKU chart's size toggle`.

3. In `shows the model actually used and every SKU, without invented claims`, rename it `shows the model actually used, without invented claims` and replace its first two `expect` lines with:

```tsx
    expect(await screen.findByText("Forecast board")).toBeInTheDocument();
```

4. In `never substitutes a decision-derived plan when the service is down`, change the last line to:

```tsx
    expect(screen.queryByText("Forecast board")).not.toBeInTheDocument();
```

5. In `shows persisted age and actual horizon while a different horizon refreshes`, change `expect(screen.getByText("Kurti 1")).toBeInTheDocument();` to:

```tsx
  expect(screen.getByText("Forecast board")).toBeInTheDocument();
```

6. Add `it("shows the board instead of the old SKU grid", ...)`:

```tsx
it("shows the board instead of the old SKU grid", async () => {
  setForecast(response(2));
  renderPage();
  expect(await screen.findByText("Forecast board")).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Expected demand by SKU" })).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "By location" })).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run the page test to verify it fails**

Run: `cd frontend && npx vitest run src/pages/Forecasts.test.tsx`
Expected: FAIL. The new test finds no "Forecast board" text.

- [ ] **Step 3: Change the page**

In `frontend/src/pages/Forecasts.tsx`:

1. Delete `getForecastSummary` (lines 131-173), `SkuForecastChart` (lines 175-204) and `LocationForecastView` (lines 209-234).

2. In `ChronosForecastPage`, delete the state and logic for `page`, `search`, `locationSku`, `locationSearch`, `pageRun`, `locationCatalog`, `locationSkuLookup`, `completedRun`, `refreshId`, `refreshState`, `observedActiveRefresh`, the `useEffect` at lines 295-309, `grouped`, `pageCount`, `pageStart`, `visible`, `handleHorizonChange`. Replace the `usePersistedForecast` call with:

```tsx
  const run = usePersistedForecast({ horizon });
```

Keep `skuLookup`; the omitted-SKU table still uses it.

3. Change the horizon control to `onChange={(v) => setHorizon(Number(v))}`, and the refresh button to `onClick={() => run.requestRefresh()}`.

4. Replace everything from `{/* Per-SKU Charts */}` (line 424) up to, but not including, `{omitted.length > 0 &&` (line 469) with:

```tsx
          <ForecastBoard />

```

5. Update the imports. Add `import { ForecastBoard } from "@/components/forecast-board/ForecastBoard";`. Remove `useEffect`, `useRef`, `useQuery` only if the file no longer uses it (`ForecastMethods` does, so keep it), `format`, `parseISO`, `forecastsApi`, `locationsApi`, `ForecastChart`, `ChartLegend`, `clsx`, `Input`, `ChevronUp`, `SKUS_PER_PAGE`, `skuChange`, `ForecastRow`, and `Column` if unused. Run the linter to confirm.

- [ ] **Step 4: Remove `skuChange` if nothing else uses it**

Run: `grep -rn "skuChange\|SKUS_PER_PAGE" frontend/src --include=*.ts --include=*.tsx`

If only `forecastPresentation.ts` and tests mention them, delete both exports and the test `computes change only against a positive first week`, plus any matching test in `forecastPresentation.test.ts`. Otherwise leave them.

- [ ] **Step 5: Run the checks**

Run: `cd frontend && npx vitest run src/pages/Forecasts.test.tsx src/components/forecast-board && npm run typecheck && npm run lint`
Expected: all pass with no type or lint errors.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/pages/Forecasts.tsx frontend/src/pages/Forecasts.test.tsx frontend/src/utils/forecastPresentation.ts frontend/src/utils/forecastPresentation.test.ts
git commit -m "feat(forecasts): replace the SKU grid with the board" -- frontend/src/pages/Forecasts.tsx frontend/src/pages/Forecasts.test.tsx frontend/src/utils/forecastPresentation.ts frontend/src/utils/forecastPresentation.test.ts
```

---

### Task 13: Verify on real data and at scale

**Files:**
- Modify: `frontend/e2e/planning-fixture.ts`
- Create: `backend/benchmarks/bench_forecast_board.py`

- [ ] **Step 1: Add the board to the review fixture**

In `frontend/e2e/planning-fixture.ts`, add this line before the `/forecasts/latest` branch at line 78, so `/e2e/review.html?screen=Forecasts&fixture=planning` keeps rendering. The order of branches matters, and `/forecasts/board` does not contain `/forecasts/latest`:

```ts
    else if (url.includes("/forecasts/board")) data = { state: "ready", reason: null, run: { id: "synthetic-review", completed_at: now, horizon_weeks: 12, source: "chronos_zero_shot" }, advice: { updated_at: now, current: true, blocked_reason: null }, summary: { order: 1, move: 0, excess: 1, needs_check: 1 }, groups: { good: { count: 1, cards: [boardCard(0)] }, mid: { count: 1, cards: [boardCard(1)] }, low: { count: 1, cards: [boardCard(2)] }, new: { count: 0, cards: [] } }, hidden_no_stock_no_sales: 0 };
```

Add this helper near the other constants, after `const now = ...`:

```ts
const boardCard = (i: number) => ({ sku_id: codes[i], sku_code: codes[i], product_name: `Review SKU ${i + 1}`, variant: null, group: ["good", "mid", "low"][i], speed: { units_per_week: 50 - i * 10, units_90: 600, faster_than_pct: 90 - i * 40 }, trend_pct: [12, 0, -18][i], history: weekly.slice(0, 8).map((units, w) => ({ week: date(w), units: Math.round(units / 30) })), forecast: Array.from({ length: 8 }, (_, w) => ({ week: date(8 + w), p10: 30, p50: 45, p90: 62 })), cover_days: 20, advice: { state: i === 0 ? "act" : "none", kind: i === 0 ? "purchase_order" : null, text: i === 0 ? "Order 140 units this week" : "No action needed", note: "Stock lasts 20 days", urgency: i === 0 ? "high" : null, more_actions: 0, decision_id: null } });
```

- [ ] **Step 2: Write the benchmark**

Create `backend/benchmarks/bench_forecast_board.py`:

```python
"""Benchmark: the SKU board at catalogue scale.

Seeds one throwaway tenant inside a transaction, times board(), then rolls back,
so nothing is left behind. Run against a local database as a superuser:

    cd backend
    BENCH_DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/sanket_recovered_20261026 \\
        python -m benchmarks.bench_forecast_board --skus 30000 --repeat 5

The target is a median under 3 seconds with no response cache.
"""
from __future__ import annotations

import argparse
import asyncio
import os
import statistics
import time
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

import app.models  # noqa: F401  (registers models on Base.metadata)
from app.core.calendar import current_week_start
from app.models.forecast import ForecastRun
from app.services.forecast_board import board


async def seed(session: AsyncSession, tenant: uuid.UUID, skus: int, now: datetime) -> None:
    await session.execute(text(
        "INSERT INTO tenants (id, slug, display_name, tier, status, industry) "
        "VALUES (:t, :slug, 'Benchmark', 'growth', 'active', 'fashion')"
    ), {"t": tenant, "slug": f"bench-{tenant.hex[:10]}"})
    product = uuid.uuid4()
    await session.execute(text(
        "INSERT INTO products (id, tenant_id, industry, name, category) "
        "VALUES (:p, :t, 'fashion', 'Benchmark product', 'Bench')"
    ), {"p": product, "t": tenant})
    await session.execute(text(
        "INSERT INTO skus (id, tenant_id, product_id, industry, sku_code) "
        "SELECT gen_random_uuid(), :t, :p, 'fashion', 'BENCH-' || g FROM generate_series(1, :n) g"
    ), {"t": tenant, "p": product, "n": skus})
    await session.execute(text(
        "INSERT INTO inventory_levels (tenant_id, sku_id, industry, location, on_hand_units, reserved_units, inbound_units) "
        "SELECT :t, id, 'fashion', 'Main', 50, 0, 0 FROM skus WHERE tenant_id = :t"
    ), {"t": tenant})
    await session.execute(text(
        "INSERT INTO historical_sales (id, tenant_id, sku_id, industry, sale_time, channel, units_sold, returns, promo_flag, metadata) "
        "SELECT gen_random_uuid(), :t, s.id, 'fashion', CAST(:now AS timestamptz) - (w || ' weeks')::interval - interval '1 day', "
        "'unknown', 1 + (s.ctid::text::point)[1]::int % 50, 0, false, '{}'::jsonb "
        "FROM skus s CROSS JOIN generate_series(0, 11) w WHERE s.tenant_id = :t"
    ), {"t": tenant, "now": now})
    run = uuid.uuid4()
    session.add(ForecastRun(id=run, tenant_id=tenant, industry="fashion", horizon_weeks=8, status="completed",
                            completed_at=now, model_stack=["benchmark"],
                            metrics={"decisions_refreshed_at": now.isoformat()}))
    await session.flush()
    await session.execute(text(
        "INSERT INTO forecast_results (id, tenant_id, run_id, sku_id, forecast_date, p10, p50, p90, model_name) "
        "SELECT gen_random_uuid(), :t, :r, s.id, CAST(:week AS date) + (w * 7), 8, 10, 12, 'benchmark' "
        "FROM skus s CROSS JOIN generate_series(0, 7) w WHERE s.tenant_id = :t"
    ), {"t": tenant, "r": run, "week": current_week_start(now)})


async def main(skus: int, repeat: int) -> None:
    url = os.environ.get("BENCH_DATABASE_URL")
    if not url:
        print("Set BENCH_DATABASE_URL to run this benchmark.")
        return
    engine = create_async_engine(url)
    tenant, now = uuid.uuid4(), datetime.now(UTC)
    async with AsyncSession(engine) as session:
        await seed(session, tenant, skus, now)
        times = []
        for _ in range(repeat):
            started = time.perf_counter()
            data = await board(session, tenant_id=tenant, industry="fashion", now=now)
            times.append(time.perf_counter() - started)
        await session.rollback()
    await engine.dispose()
    assert data["state"] == "ready"
    print(f"{skus} SKUs: median {statistics.median(times):.2f}s, worst {max(times):.2f}s")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--skus", type=int, default=30000)
    parser.add_argument("--repeat", type=int, default=5)
    args = parser.parse_args()
    asyncio.run(main(args.skus, args.repeat))
```

Run it with Docker up. The target is a median under 3 seconds. If it misses, record the numbers in the task report and stop for a decision. Do not add caching or indexes unasked. The `timedelta` import is unused if ruff says so; remove it.

- [ ] **Step 3: Run the full test suites**

Run: `cd backend && uv run pytest`
Run: `cd frontend && npm run typecheck && npm run lint && npm test`
Expected: all pass. Under parallel load `SmartImport` and `test_allocation` can fail spuriously, so rerun those alone before treating them as real. Report any other failure with its output.

- [ ] **Step 4: Start the stack and open the page**

Use the Browser pane per `AGENTS.md`. Check `.claude/launch.json` and the "Dev stack port collisions" and "Preview launcher env isolation" notes first: the API runs on :8010, ML on :8001, and confirm who owns each port. Sign in to `swecha-demo`, using credentials the user provides. If its forecast is older than 14 days, run a forecast refresh first.

Confirm at `/workspace/forecasts`:

- Good, Mid and Low show real SKUs and counts that add up to the SKU total.
- A card's advice matches the Decisions page for that SKU.
- "Why this advice?" opens, and its working adds up.
- The warehouse rows show `Delhi Saket`, `Mumbai Andheri` and `Bengaluru Indiranagar`, not raw codes.
- Hovering a small chart shows the week and units.
- No errors in the console.

- [ ] **Step 5: Check responsive and dark mode**

Use `resize_window` at 390, 768, 1280 and 1536px in light and dark. Confirm no horizontal page scroll and that cards wrap. Take one screenshot at 1280px as proof, and reset with preset `desktop`.

- [ ] **Step 6: Commit**

```bash
git add backend/benchmarks/bench_forecast_board.py
git commit -m "test(board): benchmark the board at 30,000 SKUs" -- backend/benchmarks/bench_forecast_board.py
```

`planning-fixture.ts` stays uncommitted (Global Constraints).
