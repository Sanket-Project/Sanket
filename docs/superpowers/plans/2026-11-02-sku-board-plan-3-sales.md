# SKU board plan 3: warehouses on Sales Analytics

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show which warehouse sold how much, of which SKU and product, and what it earned, with a selector that filters the whole Sales Analytics page.

**Architecture:** `summary`, `timeseries` and `top-products` gain an optional `location` code. `/branches` groups on the normalised code and adds share and change. A new `/branch-skus` route lists one warehouse's SKUs with their Good/Mid/Low group. The live ingest route starts recording a warehouse.

**Tech Stack:** FastAPI, SQLAlchemy async, PostgreSQL, React 18, TanStack Query, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-02-sku-performance-board-and-warehouse-views-design.md`, section 8.

**Depends on:** `2026-11-02-sku-board-plan-1-forecast.md` for `company_ranking`, `display_name` and `location_noun`.

## Global Constraints

- Show warehouse views only when the source data names two or more warehouses (AGENTS.md section 6).
- Sales with no warehouse name are counted in a visible note and never guessed.
- `UNASSIGNED_CODES` (`""`, `default`) mean "no warehouse".
- Never add rupees to dollars: mixed currencies stay separate, and an amount the source lacks shows as unavailable.
- Keep the 8 windowed queries in `/summary`. The single-FILTER rewrite is a measured regression.
- `BranchSales` stays where it is. Its chart was redesigned on 1 November. The new table sits below it.
- Share and change use items sold, which every record has. Money can be mixed or missing.
- **Commits:** always `git commit -m "..." -- <paths>`. Never `git add -A`, `git commit -a`, stash or reset. `backups/backend.env.before-timeout` stays out of every commit.
- **Files that stay uncommitted:** `backend/app/routers/sales_analytics.py`, `frontend/src/pages/SalesAnalytics.tsx`, `frontend/src/pages/SalesAnalytics.test.tsx`, `frontend/e2e/planning-fixture.ts`. They already held other uncommitted work. Edit them, leave them out of commits, and list them in your task report.

---

### Task 1: Filter by warehouse

**Files:**
- Modify: `backend/app/routers/sales_analytics.py`
- Test: `backend/tests/test_sales_location_filter.py`

**Interfaces:**
- Produces: `_LOCATION_CODE`, `_at_location(location: str | None) -> list`, and an optional `location` query parameter on `GET /analytics/sales/summary`, `/timeseries` and `/top-products`.

- [ ] **Step 1: Write the failing test**

```python
"""One warehouse's sales, across every spelling of its name."""
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from app.models.enums import IndustryCode
from app.models.sales import HistoricalSale
from tests.test_sales_currency import _sku


async def seed(db_session, tenant, sku, now):
    for location, units in ((" Delhi ", 2), ("delhi", 3), ("Pune", 7), (None, 11)):
        db_session.add(HistoricalSale(tenant_id=tenant, sku_id=sku, industry=IndustryCode.fashion, sale_time=now,
                                      channel="pos", location=location, units_sold=units,
                                      gross_revenue=Decimal(units * 100), net_revenue=Decimal(units * 100), returns=0))
    await db_session.commit()


async def test_summary_timeseries_and_top_products_follow_the_warehouse(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    sku = await _sku(db_session, tenant, "LOC-1", "INR")
    await seed(db_session, tenant, sku, datetime.now(UTC) - timedelta(minutes=5))

    everywhere = (await client.get("/api/v1/analytics/sales/summary", headers=headers)).json()
    assert everywhere["today"]["units_sold"] == 23
    delhi = (await client.get("/api/v1/analytics/sales/summary?location=delhi", headers=headers)).json()
    assert delhi["today"]["units_sold"] == 5
    assert delhi["today"]["gross_revenue"] == 500

    series = (await client.get("/api/v1/analytics/sales/timeseries?location=pune", headers=headers)).json()
    assert sum(point["units_sold"] or 0 for point in series["series"]) == 7

    top = (await client.get("/api/v1/analytics/sales/top-products?period=all&location=delhi", headers=headers)).json()
    assert top["products"][0]["units_sold"] == 5


async def test_an_unknown_warehouse_is_empty_not_everything(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    sku = await _sku(db_session, tenant, "LOC-2", "INR")
    await seed(db_session, tenant, sku, datetime.now(UTC) - timedelta(minutes=5))
    top = (await client.get("/api/v1/analytics/sales/top-products?period=all&location=nowhere", headers=headers)).json()
    assert top["products"] == []
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_sales_location_filter.py -v`
Expected: FAIL. The Delhi summary reports 23 units, because the parameter is ignored.

- [ ] **Step 3: Add the filter**

In `backend/app/routers/sales_analytics.py`, change `from fastapi import APIRouter, Request` to `from fastapi import APIRouter, Query, Request`. Add below `_TRANSACTIONS`:

```python
#: ``lower(trim(raw))``, the code ``locations`` stores, so every spelling is one warehouse.
_LOCATION_CODE = func.lower(func.btrim(HistoricalSale.location))
LocationParam = Annotated[str | None, Query(max_length=200)]


def _at_location(location: str | None) -> list[Any]:
    return [_LOCATION_CODE == location.strip().lower()] if location else []
```

Then:

- `sales_summary`: add `location: LocationParam = None` after `tenant_id`. In `_aggregate`, add `*_at_location(location),` to the `.where(...)`. Change the cache params to `{"industry": ctx.code, "location": location}`.
- `sales_timeseries`: add `location: LocationParam = None` after `lookback_days`. Add `*_at_location(location),` to all three `select` `.where(...)` clauses and to the `first_sale` scalar. Add `"location": location` to the cache params.
- `top_products`: add `location: LocationParam = None` after `limit`. Add `filters.extend(_at_location(location))` after the `if period != "all":` block. Add `"location": location` to the cache params.

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_sales_location_filter.py tests/test_sales_timeseries_comparison.py tests/test_sales_timeseries_gaps.py tests/test_sales_currency.py tests/test_sales_before_returns.py -v`
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add backend/tests/test_sales_location_filter.py
git commit -m "test(sales): cover sales filtered by warehouse" -- backend/tests/test_sales_location_filter.py
```

`sales_analytics.py` stays uncommitted (Global Constraints).

---

### Task 2: Compare warehouses

**Files:**
- Modify: `backend/app/routers/sales_analytics.py:453-526`
- Modify: `backend/tests/test_sales_branches.py`

**Interfaces:**
- Consumes: `load_locations`, `display_name`, `location_noun`, `UNASSIGNED_CODES` from `app.services.locations`.
- Produces: each `/branches` row gains `code: str`, `share: int | None`, `change_pct: int | None`. The response gains `noun: "warehouse" | "store" | "location"`.

- [ ] **Step 1: Add the failing tests**

Append to `backend/tests/test_sales_branches.py`:

```python
async def test_spellings_merge_and_default_counts_as_unassigned(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    sku = await _sku(db_session, tenant, "BR-MERGE", "INR")
    now = datetime.now(UTC) - timedelta(minutes=5)
    for location, units in (("Delhi", 2), ("delhi ", 3), ("default", 4), ("delhi-saket", 5)):
        db_session.add(HistoricalSale(tenant_id=tenant, sku_id=sku, industry=IndustryCode.fashion, sale_time=now,
                                      channel="pos", location=location, units_sold=units,
                                      gross_revenue=Decimal(100), net_revenue=Decimal(100), returns=0))
    await db_session.commit()
    data = (await client.get("/api/v1/analytics/sales/branches?lookback_days=30", headers=headers)).json()
    rows = {row["code"]: row for row in data["branches"]}
    assert set(rows) == {"delhi", "delhi-saket"}
    assert rows["delhi"]["units_sold"] == 5
    assert rows["delhi-saket"]["name"] == "Delhi Saket"
    assert data["unassigned_records"] == 1
    assert data["noun"] == "warehouse"
    assert rows["delhi"]["share"] == 50


async def test_change_needs_history_back_to_the_earlier_window(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    sku = await _sku(db_session, tenant, "BR-CHANGE", "INR")
    now = datetime.now(UTC) - timedelta(minutes=5)
    for when, units in ((now, 12), (now - timedelta(days=40), 10), (now - timedelta(days=120), 1)):
        db_session.add(HistoricalSale(tenant_id=tenant, sku_id=sku, industry=IndustryCode.fashion, sale_time=when,
                                      channel="pos", location="Delhi", units_sold=units,
                                      gross_revenue=Decimal(100), net_revenue=Decimal(100), returns=0))
    await db_session.commit()
    data = (await client.get("/api/v1/analytics/sales/branches?lookback_days=30", headers=headers)).json()
    assert data["branches"][0]["change_pct"] == 20


async def test_change_is_unknown_for_a_new_workspace(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    sku = await _sku(db_session, tenant, "BR-NEW", "INR")
    db_session.add(HistoricalSale(tenant_id=tenant, sku_id=sku, industry=IndustryCode.fashion,
                                  sale_time=datetime.now(UTC) - timedelta(minutes=5), channel="pos", location="Delhi",
                                  units_sold=3, gross_revenue=Decimal(100), net_revenue=Decimal(100), returns=0))
    await db_session.commit()
    data = (await client.get("/api/v1/analytics/sales/branches?lookback_days=30", headers=headers)).json()
    assert data["branches"][0]["change_pct"] is None
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && uv run pytest tests/test_sales_branches.py -v`
Expected: the three new tests FAIL with `KeyError: 'code'` or similar.

- [ ] **Step 3: Rewrite `branch_sales`**

Add to the imports in `sales_analytics.py`:

```python
from app.services.locations import UNASSIGNED_CODES, display_name, load_locations, location_noun
```

Replace the whole `branch_sales` function with:

```python
@router.get("/branches")
async def branch_sales(
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    lookback_days: int = 365,
    granularity: Literal["day", "week", "month"] = "day",
) -> dict[str, Any]:
    """Compare explicit sale locations; never infer branches from regions."""
    lookback_days = max(1, min(lookback_days, 730))
    now = datetime.now(UTC)
    start = _trunc_start(now - timedelta(days=lookback_days), granularity)
    previous_start = start - (now - start)
    code = func.nullif(_LOCATION_CODE, "").label("code")
    industry = IndustryCode(ctx.code)
    scope = (HistoricalSale.tenant_id == tenant_id, HistoricalSale.industry == industry)

    async def _compute() -> dict[str, Any]:
        async with request.app.state.db.session(str(tenant_id)) as session:
            rows = (await session.execute(
                select(
                    code, func.min(func.btrim(HistoricalSale.location)).label("raw"), _SKU_CURRENCY,
                    func.sum(HistoricalSale.units_sold).label("units"),
                    func.sum(_GROSS_BEFORE_RETURNS).label("gross"),
                    func.sum(HistoricalSale.net_revenue).label("net"),
                    func.count(_GROSS_BEFORE_RETURNS).label("gross_count"),
                    func.count().label("records"),
                )
                .select_from(HistoricalSale)
                .outerjoin(Sku, (Sku.id == HistoricalSale.sku_id) & (Sku.tenant_id == tenant_id))
                .where(*scope, HistoricalSale.sale_time >= start, HistoricalSale.sale_time < now)
                .group_by(code, _SKU_CURRENCY)
            )).all()
            first_sale = await session.scalar(select(func.min(HistoricalSale.sale_time)).where(*scope))
            # A partly empty earlier window would read "not trading yet" as growth.
            previous: dict[str, float] = {}
            if first_sale is not None and first_sale <= previous_start:
                previous = {row.code: float(row.units or 0) for row in (await session.execute(
                    select(code, func.sum(HistoricalSale.units_sold).label("units"))
                    .where(*scope, HistoricalSale.sale_time >= previous_start, HistoricalSale.sale_time < start)
                    .group_by(code)
                )).all()}
            places = await load_locations(session, tenant_id)
        stored = {place.code: place.name for place in places}
        grouped: dict[str, list[Any]] = {}
        unassigned = 0
        for row in rows:
            if row.code is None or row.code in UNASSIGNED_CODES:
                unassigned += row.records
            else:
                grouped.setdefault(row.code, []).append(row)
        total_units = sum(int(row.units or 0) for group in grouped.values() for row in group)

        def _branch(location: str, group: list[Any]) -> dict[str, Any]:
            # NULL amounts are unavailable, not zero. Do not present a partial
            # currency total as the full branch revenue either.
            gross = {row.currency: float(row.gross) for row in group if row.gross_count == row.records}
            currencies = {row.currency for row in group}
            complete = all(row.gross_count == row.records for row in group)
            if not complete:
                gross = {}
            units = int(sum(row.units or 0 for row in group))
            earlier = previous.get(location)
            return {
                "code": location,
                "name": display_name(location, stored.get(location) or group[0].raw),
                "units_sold": units,
                "currency": next(iter(currencies)) if len(currencies) == 1 else None,
                "gross_revenue": sum(gross.values()) if complete and len(currencies) == 1 else None,
                "revenue_by_currency": gross,
                "share": round(units / total_units * 100) if total_units > 0 else None,
                "change_pct": round((units - earlier) / earlier * 100) if earlier else None,
            }

        return {
            "industry": ctx.code,
            "period_start": start.isoformat(),
            "as_of": now.isoformat(),
            "lookback_days": lookback_days,
            "unassigned_records": unassigned,
            "noun": location_noun(places),
            "branches": [_branch(location, group) for location, group in sorted(grouped.items())],
        }

    return await get_response_cache(request).get_or_set(
        tenant_id=tenant_id, name="sales:branches:v2",
        params={"industry": ctx.code, "lookback_days": lookback_days, "granularity": granularity},
        ttl_s=get_settings().api_cache_ttl_s, producer=_compute,
    )
```

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_sales_branches.py tests/test_sales_before_returns.py -v`
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add backend/tests/test_sales_branches.py
git commit -m "test(sales): cover merged warehouses, share and change" -- backend/tests/test_sales_branches.py
```

---

### Task 3: What each warehouse sold

**Files:**
- Modify: `backend/app/routers/sales_analytics.py`
- Test: `backend/tests/test_sales_branch_skus.py`

**Interfaces:**
- Consumes: `company_ranking(session, *, tenant_id, industry, now)`.
- Produces: `GET /analytics/sales/branch-skus?location=&lookback_days=&offset=&limit=` returning `{"location", "total", "offset", "limit", "skus": [{sku_id, sku_code, product_name, variant, units_sold, gross_revenue, currency, returns, group}]}`.

- [ ] **Step 1: Write the failing test**

```python
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from board_fixtures import seed_board

from app.models.enums import IndustryCode
from app.models.sales import HistoricalSale


async def test_lists_one_warehouses_skus_highest_first_with_their_group(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now, locations=("Delhi", "Pune"))
    response = await client.get("/api/v1/analytics/sales/branch-skus?location=delhi&lookback_days=90&limit=3", headers=headers)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["total"] == 10
    assert [row["sku_code"] for row in data["skus"]] == ["BRD-000", "BRD-001", "BRD-002"]
    first = data["skus"][0]
    assert first["units_sold"] == 600  # 100 a week, in 6 of the 12 weeks.
    assert first["product_name"] == "Synthetic kurta"
    assert first["variant"] == "Black M0"
    assert first["group"] == "good"
    assert data["skus"][2]["group"] == "mid"


async def test_pages_and_is_scoped_to_the_tenant(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    _, other = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
    page = (await client.get("/api/v1/analytics/sales/branch-skus?location=delhi&offset=9&limit=5", headers=headers)).json()
    assert [row["sku_code"] for row in page["skus"]] == ["BRD-009"]
    empty = (await client.get("/api/v1/analytics/sales/branch-skus?location=delhi", headers=other)).json()
    assert empty == {"location": "delhi", "total": 0, "offset": 0, "limit": 25, "skus": []}


async def test_a_missing_amount_is_unavailable_not_zero(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now, speeds=(5,))
        session.add(HistoricalSale(tenant_id=tenant, sku_id=ids[0], industry=IndustryCode.fashion, channel="pos",
                                   sale_time=now - timedelta(days=1), location="Delhi", units_sold=1,
                                   gross_revenue=Decimal(50), net_revenue=Decimal(50), returns=2))
    data = (await client.get("/api/v1/analytics/sales/branch-skus?location=delhi", headers=headers)).json()
    assert data["skus"][0]["gross_revenue"] is None
    assert data["skus"][0]["returns"] == 2
```

`seed_board` writes sales without amounts, so the last test mixes one priced row with unpriced rows.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_sales_branch_skus.py -v`
Expected: FAIL with status 404

- [ ] **Step 3: Add the route**

In `sales_analytics.py`, insert below `branch_sales`:

```python
@router.get("/branch-skus")
async def branch_skus(
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    location: Annotated[str, Query(min_length=1, max_length=200)],
    lookback_days: int = 365,
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
) -> dict[str, Any]:
    """Which SKUs one warehouse sold, what they earned, and how each ranks company-wide."""
    from app.services.forecast_board import company_ranking

    lookback_days = max(1, min(lookback_days, 730))
    now = datetime.now(UTC)
    start = now - timedelta(days=lookback_days)
    where = (HistoricalSale.tenant_id == tenant_id, HistoricalSale.industry == IndustryCode(ctx.code),
             HistoricalSale.sale_time >= start, HistoricalSale.sale_time < now, *_at_location(location))
    units = func.sum(HistoricalSale.units_sold)

    async def _compute() -> dict[str, Any]:
        async with request.app.state.db.session(str(tenant_id)) as session:
            total = await session.scalar(select(func.count(func.distinct(HistoricalSale.sku_id))).where(*where))
            rows = (await session.execute(
                select(
                    HistoricalSale.sku_id, units.label("units"), func.sum(_GROSS_BEFORE_RETURNS).label("gross"),
                    func.count(_GROSS_BEFORE_RETURNS).label("gross_count"), func.count().label("records"),
                    func.sum(HistoricalSale.returns).label("returns"),
                )
                .where(*where)
                .group_by(HistoricalSale.sku_id)
                .order_by(units.desc(), HistoricalSale.sku_id)
                .offset(offset).limit(limit)
            )).all()
            company = await company_ranking(session, tenant_id=tenant_id, industry=ctx.code, now=now)
            ids = [row.sku_id for row in rows]
            currencies = dict((await session.execute(
                select(Sku.id, Sku.currency).where(Sku.tenant_id == tenant_id, Sku.id.in_(ids))
            )).all()) if ids else {}

        def _row(row: Any) -> dict[str, Any]:
            meta = company.meta.get(str(row.sku_id))
            rank = company.ranking.ranks.get(str(row.sku_id))
            return {
                "sku_id": str(row.sku_id),
                "sku_code": meta.sku_code if meta else "—",
                "product_name": meta.product_name if meta else "Unknown SKU",
                "variant": meta.variant if meta else None,
                "units_sold": int(row.units or 0),
                # A record without an amount makes the total unavailable, not smaller.
                "gross_revenue": float(row.gross) if row.gross_count == row.records else None,
                "currency": currencies.get(row.sku_id),
                "returns": int(row.returns or 0),
                "group": rank.group if rank else None,
            }

        return {"location": location, "total": int(total or 0), "offset": offset, "limit": limit,
                "skus": [_row(row) for row in rows]}

    return await get_response_cache(request).get_or_set(
        tenant_id=tenant_id, name="sales:branch-skus",
        params={"industry": ctx.code, "location": location, "lookback_days": lookback_days,
                "offset": offset, "limit": limit},
        ttl_s=get_settings().api_cache_ttl_s, producer=_compute,
    )
```

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_sales_branch_skus.py -v`
Expected: 3 passed

- [ ] **Step 5: Commit**

```bash
git add backend/tests/test_sales_branch_skus.py
git commit -m "test(sales): cover each warehouse's SKU sales" -- backend/tests/test_sales_branch_skus.py
```

---

### Task 4: Live sales record the warehouse

**Files:**
- Modify: `backend/app/routers/sales_analytics.py:608-685`
- Test: `backend/tests/test_sales_ingest_location.py`

- [ ] **Step 1: Write the failing test**

```python
from sqlalchemy import select

from app.models.sales import HistoricalSale
from tests.test_sales_currency import _sku


async def test_a_live_sale_keeps_its_warehouse(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    sku = await _sku(db_session, tenant, "LIVE-1", "INR")
    response = await client.post("/api/v1/analytics/sales/ingest", headers=headers,
                                 json={"sku_id": str(sku), "units_sold": 2, "gross_revenue": 100, "location": " Delhi "})
    assert response.status_code == 201, response.text
    sale = await db_session.scalar(select(HistoricalSale).where(HistoricalSale.tenant_id == tenant))
    assert sale.location == "Delhi"


async def test_a_blank_warehouse_stays_unassigned(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    sku = await _sku(db_session, tenant, "LIVE-2", "INR")
    await client.post("/api/v1/analytics/sales/ingest", headers=headers,
                      json={"sku_id": str(sku), "units_sold": 1, "location": "  "})
    sale = await db_session.scalar(select(HistoricalSale).where(HistoricalSale.tenant_id == tenant))
    assert sale.location is None
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_sales_ingest_location.py -v`
Expected: FAIL. `sale.location` is `None` in the first test.

- [ ] **Step 3: Accept the field**

In `SaleIngest`, add after `region`:

```python
    location: str | None = Field(default=None, max_length=200)
```

In `ingest_sale`, add `location=(body.location or "").strip() or None,` to the `HistoricalSale(...)` call, and `"location": (body.location or "").strip() or None,` to the realtime event `data`.

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_sales_ingest_location.py -v`
Expected: 2 passed

- [ ] **Step 5: Commit**

```bash
git add backend/tests/test_sales_ingest_location.py
git commit -m "test(sales): cover live sales with a warehouse" -- backend/tests/test_sales_ingest_location.py
```

---

### Task 5: Warehouse selector and table

**Files:**
- Modify: `frontend/src/api/salesAnalytics.ts`
- Create: `frontend/src/components/sales/WarehouseSelector.tsx`
- Create: `frontend/src/components/sales/WarehouseSalesTable.tsx`
- Test: `frontend/src/components/sales/WarehouseSales.test.tsx`

**Interfaces:**
- Produces: `salesAnalyticsApi.summary(location?)`, `.timeseries(granularity, lookback, location?)`, `.topProducts(period, limit, location?)`, `.branchSkus(location, lookbackDays, offset, limit)`. Types `BranchRow`, `BranchSkusResponse`, `LocationNoun`. `WarehouseSelector({ rows, value, onChange, noun })`. `WarehouseSalesTable({ rows, lookbackDays, period, unassigned, noun })`.

- [ ] **Step 1: Update the client**

In `frontend/src/api/salesAnalytics.ts`, replace `BranchSalesResponse` with:

```ts
export type LocationNoun = "warehouse" | "store" | "location";

export interface BranchRow {
  code: string;
  name: string;
  units_sold: number;
  gross_revenue: number | null;
  currency: string | null;
  revenue_by_currency: Record<string, number>;
  /** Share of items sold across named warehouses. */
  share: number | null;
  /** Items sold against the earlier window. Null unless history reaches back to it. */
  change_pct: number | null;
}

export interface BranchSalesResponse {
  industry: string;
  period_start: string;
  as_of: string;
  unassigned_records: number;
  noun: LocationNoun;
  branches: BranchRow[];
}

export interface BranchSkuRow {
  sku_id: string;
  sku_code: string;
  product_name: string;
  variant: string | null;
  units_sold: number;
  /** Null when any record lacks an amount: unavailable, not zero. */
  gross_revenue: number | null;
  currency: string | null;
  returns: number;
  group: "good" | "mid" | "low" | "new" | null;
}

export interface BranchSkusResponse { location: string; total: number; offset: number; limit: number; skus: BranchSkuRow[] }
```

Change the calls:

```ts
  branchSkus: (location: string, lookbackDays: number, offset: number, limit: number): Promise<BranchSkusResponse> =>
    apiClient.get("/analytics/sales/branch-skus", { params: { location, lookback_days: lookbackDays, offset, limit } }).then(r => r.data),
  summary: (location?: string): Promise<SalesSummaryResponse> =>
    apiClient.get("/analytics/sales/summary", { params: location ? { location } : {} }).then((r) => r.data),

  timeseries: (
    granularity: "day" | "week" | "month" = "day",
    lookbackDays = 30,
    location?: string,
  ): Promise<SalesTimeseriesResponse> =>
    apiClient
      .get("/analytics/sales/timeseries", {
        params: { granularity, lookback_days: lookbackDays, ...(location ? { location } : {}) },
      })
      .then((r) => r.data),

  topProducts: (period: TopProductPeriod = "month", limit = 10, location?: string): Promise<TopProductsResponse> =>
    apiClient
      .get("/analytics/sales/top-products", { params: { period, limit, ...(location ? { location } : {}) } })
      .then((r) => r.data),
```

- [ ] **Step 2: Write the failing test**

Create `frontend/src/components/sales/WarehouseSales.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type { BranchRow } from "@/api/salesAnalytics";

const api = vi.hoisted(() => ({ branchSkus: vi.fn() }));
vi.mock("@/api/salesAnalytics", () => ({ salesAnalyticsApi: api }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

import { WarehouseSalesTable } from "./WarehouseSalesTable";
import { WarehouseSelector } from "./WarehouseSelector";

const row = (code: string, name: string, units: number, over: Partial<BranchRow> = {}): BranchRow => ({
  code, name, units_sold: units, gross_revenue: units * 300, currency: "INR", revenue_by_currency: { INR: units * 300 },
  share: 50, change_pct: 8, ...over,
});
const rows = [row("delhi", "Delhi", 2140), row("pune", "Pune", 1230, { change_pct: -4 }), row("chennai", "Chennai", 610, { change_pct: null })];
const renderTable = (unassigned = 0, noun: "warehouse" | "store" = "warehouse") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <WarehouseSalesTable rows={rows} lookbackDays={90} period="1 Aug – 2 Nov 2026" unassigned={unassigned} noun={noun} />
  </QueryClientProvider>,
);

beforeEach(() => { api.branchSkus.mockReset(); });

it("offers every warehouse plus all of them", () => {
  const onChange = vi.fn();
  render(<WarehouseSelector rows={rows} value="" onChange={onChange} noun="warehouse" />);
  const group = screen.getByRole("radiogroup", { name: "Show sales for" });
  expect(within(group).getByRole("radio", { name: "All warehouses" })).toHaveAttribute("aria-checked", "true");
  fireEvent.click(within(group).getByRole("radio", { name: "Pune" }));
  expect(onChange).toHaveBeenCalledWith("pune");
});

it("switches to a dropdown when there are many warehouses", () => {
  const many = Array.from({ length: 6 }, (_, i) => row(`w${i}`, `Place ${i}`, 10));
  render(<WarehouseSelector rows={many} value="" onChange={() => {}} noun="store" />);
  expect(screen.getByRole("combobox", { name: "Show sales for" })).toBeInTheDocument();
  expect(screen.getByRole("option", { name: "All stores" })).toBeInTheDocument();
});

it("compares warehouses and shows an unknown change honestly", () => {
  renderTable();
  const table = screen.getByRole("table", { name: "Sales by warehouse" });
  expect(within(table).getByRole("row", { name: /Delhi 2,140 .*50% \+8%/ })).toBeInTheDocument();
  expect(within(table).getByRole("row", { name: /Pune 1,230 .*50% −4%/ })).toBeInTheDocument();
  expect(within(table).getByRole("row", { name: /Chennai 610 .*50% Not enough history/ })).toBeInTheDocument();
});

it("opens a warehouse to show what it sold and earned", async () => {
  api.branchSkus.mockResolvedValue({ location: "delhi", total: 30, offset: 0, limit: 25, skus: [
    { sku_id: "s1", sku_code: "KRT-BLK-M", product_name: "Cotton kurta", variant: "Black M", units_sold: 208, gross_revenue: 62400, currency: "INR", returns: 4, group: "good" },
    { sku_id: "s2", sku_code: "DUP-RED", product_name: "Silk dupatta", variant: null, units_sold: 164, gross_revenue: null, currency: "INR", returns: 0, group: "new" },
  ] });
  renderTable();
  fireEvent.click(screen.getByRole("button", { name: "Show SKUs sold at Delhi" }));
  const detail = await screen.findByRole("table", { name: "SKUs sold at Delhi" });
  expect(api.branchSkus).toHaveBeenCalledWith("delhi", 90, 0, 25);
  expect(within(detail).getByText("Cotton kurta, Black M")).toBeInTheDocument();
  expect(within(detail).getByText("Good")).toBeInTheDocument();
  expect(within(detail).getByText("4 returned")).toBeInTheDocument();
  expect(within(detail).getByText("Amount unavailable")).toBeInTheDocument();
  expect(screen.getByText("1–25 of 30 SKUs")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  await waitFor(() => expect(api.branchSkus).toHaveBeenLastCalledWith("delhi", 90, 25, 25));
});

it("counts sales with no warehouse name", () => {
  renderTable(84);
  expect(screen.getByText("84 sales records have no warehouse name, so they aren't in this comparison.")).toBeInTheDocument();
});

it("uses the workspace's word for a location", () => {
  renderTable(0, "store");
  expect(screen.getByRole("table", { name: "Sales by store" })).toBeInTheDocument();
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/components/sales/WarehouseSales.test.tsx`
Expected: FAIL with `Failed to resolve import "./WarehouseSalesTable"`

- [ ] **Step 4: Write the selector**

Create `frontend/src/components/sales/WarehouseSelector.tsx`:

```tsx
import type { BranchRow, LocationNoun } from "@/api/salesAnalytics";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";

const CHIP_LIMIT = 5;
export const pluralNoun = (noun: LocationNoun) => (noun === "warehouse" ? "warehouses" : noun === "store" ? "stores" : "locations");

/** Filters the whole page. Chips while they fit, then a dropdown. */
export function WarehouseSelector({ rows, value, onChange, noun }: { rows: BranchRow[]; value: string; onChange: (code: string) => void; noun: LocationNoun }) {
  const options = [{ value: "", label: `All ${pluralNoun(noun)}` }, ...rows.map((row) => ({ value: row.code, label: row.name }))];
  if (rows.length > CHIP_LIMIT) return <Select size="sm" className="w-64 max-w-full" aria-label="Show sales for" value={value} onChange={(event) => onChange(event.target.value)} options={options} />;
  return <SegmentedControl label="Show sales for" size="sm" value={value} onChange={onChange} options={options} />;
}
```

- [ ] **Step 5: Write the table**

Create `frontend/src/components/sales/WarehouseSalesTable.tsx`:

```tsx
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { salesAnalyticsApi, type BranchRow, type BranchSkuRow, type LocationNoun } from "@/api/salesAnalytics";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ChevronDown, ChevronRight } from "@/components/ui/icons";
import { QueryBoundary, LoadingState } from "@/components/ui/StateViews";
import { Table, type Column } from "@/components/ui/Table";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useAuthStore } from "@/stores/auth";
import { fmtNumber } from "@/utils/format";

const PAGE = 25;
const GROUP_LABEL = { good: "Good", mid: "Mid", low: "Low", new: "Too new" } as const;
const change = (pct: number | null) => (pct == null ? "Not enough history" : pct < 0 ? `−${-pct}%` : `+${pct}%`);

function WarehouseSkus({ row, lookbackDays }: { row: BranchRow; lookbackDays: number }) {
  const tenant = useAuthStore((state) => state.tenantId);
  const industry = useWorkspaceIndustry();
  const { formatPrice } = useFormattedCurrency();
  const [offset, setOffset] = useState(0);
  const query = useQuery({
    queryKey: ["sales-branch-skus", industry, tenant, row.code, lookbackDays, offset],
    queryFn: () => salesAnalyticsApi.branchSkus(row.code, lookbackDays, offset, PAGE),
    retry: false, placeholderData: keepPreviousData,
  });
  const columns: Column<BranchSkuRow>[] = [
    { key: "sku", header: "Product / SKU", rowHeader: true, render: (sku) => <><span className="block font-medium text-content">{sku.variant ? `${sku.product_name}, ${sku.variant}` : sku.product_name}</span><span className="font-mono text-xs text-content-muted">{sku.sku_code}</span></> },
    { key: "units", header: "Items sold", align: "right", render: (sku) => fmtNumber(sku.units_sold) },
    { key: "earned", header: "Earned", align: "right", render: (sku) => <>{sku.gross_revenue == null ? "Amount unavailable" : formatPrice(sku.gross_revenue, sku.currency)}{sku.returns > 0 && <span className="block text-xs text-content-muted">{fmtNumber(sku.returns)} returned</span>}</> },
    { key: "group", header: "Group", align: "right", render: (sku) => (sku.group ? GROUP_LABEL[sku.group] : "Not ranked") },
  ];
  return <div className="bg-surface-2 p-3">
    <QueryBoundary query={query} loading={<LoadingState variant="table" rows={3} label={`Loading SKUs sold at ${row.name}`} />} errorTitle="These SKUs could not be loaded" retryLabel="Retry SKUs">
      {(data) => <>
        <Table data={data.skus} rowKey={(sku) => sku.sku_id} columns={columns} caption={`SKUs sold at ${row.name}`} density="compact" empty="No SKU sales in this period." />
        {data.total > PAGE && <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-content-muted">
          <span>{fmtNumber(data.offset + 1)}–{fmtNumber(Math.min(data.offset + PAGE, data.total))} of {fmtNumber(data.total)} SKUs</span>
          <span className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous page</Button>
            <Button size="sm" variant="secondary" disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)}>Next page</Button>
          </span>
        </div>}
      </>}
    </QueryBoundary>
  </div>;
}

export function WarehouseSalesTable({ rows, lookbackDays, period, unassigned, noun }: { rows: BranchRow[]; lookbackDays: number; period: string; unassigned: number; noun: LocationNoun }) {
  const { formatPrice } = useFormattedCurrency();
  const [open, setOpen] = useState<string | null>(null);
  const title = noun.charAt(0).toUpperCase() + noun.slice(1);
  const money = (row: BranchRow) => row.gross_revenue != null ? formatPrice(row.gross_revenue, row.currency)
    : Object.entries(row.revenue_by_currency).map(([code, amount]) => formatPrice(amount, code)).join(" · ") || "Amount unavailable";
  const columns: Column<BranchRow>[] = [
    { key: "name", header: title, rowHeader: true, render: (row) => {
      const shown = open === row.code;
      return <button type="button" aria-expanded={shown} aria-label={`${shown ? "Hide" : "Show"} SKUs sold at ${row.name}`} onClick={() => setOpen(shown ? null : row.code)} className="focus-ring flex items-center gap-2 rounded text-left">
        {shown ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}{row.name}
      </button>;
    } },
    { key: "units", header: "Items sold", align: "right", render: (row) => fmtNumber(row.units_sold) },
    { key: "earned", header: "Earned", align: "right", render: money },
    { key: "share", header: "Share of items", align: "right", render: (row) => (row.share == null ? "—" : `${row.share}%`) },
    { key: "change", header: `Items vs previous ${lookbackDays} days`, align: "right", render: (row) => change(row.change_pct) },
  ];
  return <section aria-label={`${title} sales detail`}>
    <Card title={`Sales by ${noun}`} description={`What each ${noun} sold and earned · ${period}`}>
      <Table data={rows} rowKey={(row) => row.code} columns={columns} caption={`Sales by ${noun}`} density="compact"
        expandedRow={(row) => (open === row.code ? <WarehouseSkus row={row} lookbackDays={lookbackDays} /> : null)} />
      {unassigned > 0 && <p className="mt-3 text-sm text-content-muted">{fmtNumber(unassigned)} sales records have no {noun} name, so they aren't in this comparison.</p>}
    </Card>
  </section>;
}
```

- [ ] **Step 6: Run the tests**

Run: `cd frontend && npx vitest run src/components/sales/WarehouseSales.test.tsx`
Expected: 6 passed

- [ ] **Step 7: Commit**

```bash
git add frontend/src/api/salesAnalytics.ts frontend/src/components/sales/WarehouseSelector.tsx frontend/src/components/sales/WarehouseSalesTable.tsx frontend/src/components/sales/WarehouseSales.test.tsx
git commit -m "feat(sales): add the warehouse selector and table" -- frontend/src/api/salesAnalytics.ts frontend/src/components/sales/WarehouseSelector.tsx frontend/src/components/sales/WarehouseSalesTable.tsx frontend/src/components/sales/WarehouseSales.test.tsx
```

---

### Task 6: Put them on the Sales page

**Files:**
- Modify: `frontend/src/pages/SalesAnalytics.tsx`
- Modify: `frontend/src/pages/SalesAnalytics.test.tsx`

**Interfaces:**
- Consumes: `WarehouseSelector`, `WarehouseSalesTable`, the client calls from Task 5.

- [ ] **Step 1: Write the failing tests**

In `frontend/src/pages/SalesAnalytics.test.tsx`, add `branchSkus: vi.fn(),` to the hoisted `api` object. Change line 161 to:

```tsx
    expect(api.timeseries).toHaveBeenLastCalledWith("day", 365, undefined);
```

Add inside the main `describe`:

```tsx
  const place = (code: string, name: string, units: number) => ({ code, name, gross_revenue: units * 100, units_sold: units, currency: "INR", revenue_by_currency: { INR: units * 100 }, share: 50, change_pct: 5 });

  it("filters the whole page when a warehouse is chosen", async () => {
    api.summary.mockResolvedValue(summary(bucket({}), "INR", ["INR"]));
    api.topProducts.mockResolvedValue({ products: [] });
    api.timeseries.mockResolvedValue(trend());
    api.branches.mockResolvedValue({ noun: "warehouse", unassigned_records: 0, branches: [place("delhi", "Delhi", 40), place("pune", "Pune", 30)] });
    renderPage();
    const group = await screen.findByRole("radiogroup", { name: "Show sales for" });
    fireEvent.click(within(group).getByRole("radio", { name: "Delhi" }));
    await waitFor(() => expect(api.summary).toHaveBeenLastCalledWith("delhi"));
    expect(api.timeseries).toHaveBeenLastCalledWith("month", 365, "delhi");
    expect(api.topProducts).toHaveBeenLastCalledWith("year", 10, "delhi");
  });

  it("shows the warehouse table below the existing location chart", async () => {
    api.summary.mockResolvedValue(summary(bucket({}), "INR", ["INR"]));
    api.topProducts.mockResolvedValue({ products: [] });
    api.timeseries.mockResolvedValue(trend());
    api.branches.mockResolvedValue({ noun: "warehouse", unassigned_records: 0, branches: [place("delhi", "Delhi", 40), place("pune", "Pune", 30)] });
    renderPage();
    expect(await screen.findByRole("region", { name: "Sales by location" })).toBeInTheDocument();
    expect(await screen.findByRole("table", { name: "Sales by warehouse" })).toBeInTheDocument();
  });

  it("keeps today's page when fewer than two warehouses are named", async () => {
    api.summary.mockResolvedValue(summary(bucket({}), "INR", ["INR"]));
    api.topProducts.mockResolvedValue({ products: [] });
    api.timeseries.mockResolvedValue(trend());
    api.branches.mockResolvedValue({ noun: "warehouse", unassigned_records: 0, branches: [place("delhi", "Delhi", 40)] });
    renderPage();
    await screen.findByRole("region", { name: "Sales by location" });
    expect(screen.queryByRole("radiogroup", { name: "Show sales for" })).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Sales by warehouse" })).not.toBeInTheDocument();
  });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd frontend && npx vitest run src/pages/SalesAnalytics.test.tsx`
Expected: the three new tests FAIL.

- [ ] **Step 3: Change the page**

In `frontend/src/pages/SalesAnalytics.tsx`:

Add the imports:

```tsx
import { WarehouseSalesTable } from "@/components/sales/WarehouseSalesTable";
import { WarehouseSelector } from "@/components/sales/WarehouseSelector";
```

Add with the other state:

```tsx
  const [warehouse, setWarehouse] = useState("");
```

Add `keepPreviousData` to the `@tanstack/react-query` import. Without it, the page drops to its full loading state on every warehouse change and the selector disappears.

Replace the three queries that follow `transactionsEnabled`:

```tsx
  const location = warehouse || undefined;
  const summaryQuery = useQuery({ queryKey: ["sales-summary", industry, warehouse], queryFn: () => salesAnalyticsApi.summary(location), enabled: transactionsEnabled, refetchInterval: 60_000, placeholderData: keepPreviousData });
  const seriesQuery = useQuery({ queryKey: ["sales-timeseries", industry, granularity, dateRange, warehouse], queryFn: () => salesAnalyticsApi.timeseries(granularity, Number(dateRange), location), enabled: transactionsEnabled, refetchInterval: 60_000 });
  const topQuery = useQuery({ queryKey: ["sales-top-products", industry, topPeriod, warehouse], queryFn: () => salesAnalyticsApi.topProducts(topPeriod, 10, location), enabled: transactionsEnabled, refetchInterval: 60_000 });
```

Change `hasLocations` and add below it:

```tsx
  const namedBranches = (branchesQuery.data?.branches ?? []).filter(row => row.name.trim());
  const hasLocations = namedBranches.length > 0;
  const noun = branchesQuery.data?.noun ?? "warehouse";
  const branchPeriod = branchesQuery.data?.period_start ? `${dateLabel(branchesQuery.data.period_start)} – ${dateLabel(branchesQuery.data.as_of)}` : period;
```

At the start of the `return page(<>` body, above the KPI grid, add:

```tsx
    {namedBranches.length > 1 && <WarehouseSelector rows={namedBranches} value={warehouse} onChange={setWarehouse} noun={noun} />}
```

Use `branchPeriod` in the existing `BranchSales` `period` prop. Directly after the closing `</div>` of the grid that holds `BranchSales` and "Top selling products", add:

```tsx
    {namedBranches.length > 1 && <WarehouseSalesTable rows={namedBranches} lookbackDays={Number(dateRange)} period={branchPeriod} unassigned={branchesQuery.data?.unassigned_records ?? 0} noun={noun} />}
```

- [ ] **Step 4: Run the checks**

Run: `cd frontend && npx vitest run src/pages/SalesAnalytics.test.tsx src/components/sales && npm run typecheck && npm run lint`
Expected: all pass. `lists the top locations with their share` still passes because its queries are scoped to the `Sales by location` region.

- [ ] **Step 5: Commit**

Nothing to commit here: both files stay uncommitted (Global Constraints). List them in the task report.

---

### Task 7: Verify in the browser

**Files:**
- Modify: `frontend/e2e/planning-fixture.ts` (stays uncommitted)

- [ ] **Step 1: Update the review fixture**

In `frontend/e2e/planning-fixture.ts`, replace the `/analytics/sales/branches` branch with this, and add the `/branch-skus` branch above it, because `url.includes` matches in order:

```ts
    else if (url.includes("/analytics/sales/branch-skus")) data = { location: "review-north", total: 1, offset: 0, limit: 25, skus: [{ sku_id: "REVIEW-001", sku_code: "REVIEW-001", product_name: "Review linen shirt", variant: null, units_sold: 40, gross_revenue: 24000, currency: "INR", returns: 1, group: "good" }] };
    else if (url.includes("/analytics/sales/branches")) data = { noun: "warehouse", branches: [
      { code: "review-north", name: "Review North", gross_revenue: 24000, units_sold: 40, currency: "INR", revenue_by_currency: { INR: 24000 }, share: 50, change_pct: 8 },
      { code: "review-south", name: "Review South", gross_revenue: 14400, units_sold: 24, currency: "INR", revenue_by_currency: { INR: 14400 }, share: 30, change_pct: -4 },
      { code: "review-west", name: "Review West", gross_revenue: 9600, units_sold: 16, currency: "INR", revenue_by_currency: { INR: 9600 }, share: 20, change_pct: null },
    ], unassigned_records: 0 };
```

- [ ] **Step 2: Check totals on real data**

In the Browser pane on `swecha-demo`, open `/workspace/sales-analytics` and confirm:

- The selector lists the three warehouses with tidy names.
- Choosing one changes the KPI cards, chart and top products.
- A warehouse row opens to its SKUs. Sorting is highest first.
- The items sold in the warehouse rows add up to the page's total for "All warehouses".
- A warehouse's "Earned" equals the sum of its SKU rows, checked on one warehouse by paging through or by SQL against `sanket_recovered_20261026`.

- [ ] **Step 3: Check layout**

Use `resize_window` at 390, 768, 1280 and 1536px, in light and dark. Confirm the table scrolls in its own region and the page has no horizontal scroll. Reset with preset `desktop`.

- [ ] **Step 4: Run the full suites**

Run: `cd backend && uv run pytest`
Run: `cd frontend && npm run typecheck && npm run lint && npm test`
Expected: all pass. Report any failure with its output.
