# Replenishment Matrix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Buying Sheet into a variant replenishment matrix with a 30/40/45-day horizon, Broken Size flags, production locks, a flat procurement export and a seeded sample workspace.

**Architecture:** `build_sheet` stays pure and gains the horizon, Net and tab logic. A new RLS table holds locks. The JSON API, Excel/CSV export and daily email all read one `BuyingSheet`, so they cannot disagree.

**Tech Stack:** FastAPI, SQLAlchemy async, Alembic, openpyxl, React, TanStack Query, Tailwind, Vitest, pytest with testcontainers.

**Spec:** `docs/superpowers/specs/2026-10-30-replenishment-matrix-design.md`

## Global Constraints

- Tenant isolation is PostgreSQL RLS. Never use a superuser connection in application code.
- Unknown is `null`, never 0.
- `HORIZONS = (30, 40, 45)`, default 45. Anything else is a 422.
- `BROKEN_COVER_DAYS = 7`.
- Net: `max(0, forecast − in_stock − on_order)`, rounded up per size.
- Icons only from `frontend/src/components/ui/icons.tsx`.
- Commit with `git add -- <paths>` then `git commit -- <paths>`. The user keeps staged changes; never commit the whole index.
- The Buying Sheet baseline is uncommitted and its tracked edits are mixed with other work. Commit only files this plan creates, or files that are wholly Buying Sheet. Leave mixed files (`main.py`, `export.py`, `export.ts`, `Notifications*`, `App.tsx`, `Sidebar.tsx`) uncommitted and list them in the final report.
- Backend tests need Docker. Run from `backend/` with `uv run pytest`; frontend from `frontend/` with `npx vitest run`.
- Migrations need `MIGRATION_DATABASE_URL`.

---

## File map

| File | Responsibility |
|---|---|
| `backend/alembic/versions/0042_production_locks.py` | Table, index, RLS |
| `backend/app/models/production_lock.py` | ORM model |
| `backend/app/services/buying_sheet.py` | Pure horizon, Net, Broken, tabs |
| `backend/app/services/buying_sheet_loader.py` | Weekly forecast, locks, sample flag |
| `backend/app/services/buying_sheet_locks.py` | Create and release locks |
| `backend/app/services/buying_sheet_xlsx.py` | Procurement rows, xlsx, csv |
| `backend/app/routers/buying_sheet.py` | Horizon, lock routes |
| `backend/app/routers/export.py` | xlsx and csv routes |
| `backend/app/workers/buying_sheet_send.py` | Attach procurement file; 403 fix |
| `backend/app/scripts/seed_sample_workspace.py` | Fictional workspace |
| `frontend/src/api/buyingSheet.ts`, `api/export.ts` | Types and calls |
| `frontend/src/components/buying/*` | `MatrixTable`, `InProductionTable`, `LockDialog`, `HorizonToggle` |
| `frontend/src/pages/BuyingSheet.tsx` | Page |

---

### Task 1: Report render failures honestly on test send

**Files:** Modify `backend/app/workers/buying_sheet_send.py`, `backend/app/routers/buying_sheet.py`. Test: `backend/tests/test_buying_sheet_send.py` (the existing `test_test_send_reports_render_failure_honestly` is the failing test).

**Interfaces:** Produces `class SendForbidden(Exception)` in the worker module.

- [ ] Confirm the test fails with `403 == 503`.
- [ ] In the worker, add `class SendForbidden(Exception)`. In `send_test`, wrap only the permission check:

```python
try:
    recipient = await _admin(db, tenant_id, user_id)
except ValueError as error:
    raise SendForbidden from error
```

- [ ] In the router, import `SendForbidden` with `send_test` and catch it where `ValueError` was caught today. Keep the 403 message.
- [ ] Run `uv run pytest tests/test_buying_sheet_send.py -q`. Expected: all pass.
- [ ] No commit: the router and worker are uncommitted baseline files; they land with the baseline.

### Task 2: Horizon, Net to Produce and Broken Size (pure)

**Files:** Modify `buying_sheet.py`, `buying_sheet_loader.py`. Test: `tests/test_buying_sheet.py`, `tests/test_buying_sheet_loader.py`.

**Interfaces — produces:**

```python
HORIZONS = (30, 40, 45); DEFAULT_HORIZON = 45; BROKEN_COVER_DAYS = 7
def forecast_for_days(weekly: Sequence[float], days: int) -> float | None
def net_to_produce(forecast: float, in_stock: float, on_order: float) -> int
def broken_state(sold: float, in_stock: float | None) -> str | None  # "red" | "amber" | None
# SkuInput.forecast becomes SkuInput.weekly_forecast: tuple[float, ...] | None
# SizeCell gains broken: str | None; status adds "short_forecast"
# BuyingSheet gains horizon: int
# build_sheet(..., horizon: int = DEFAULT_HORIZON)
```

- [ ] Write failing tests, updating the `sku()` helper to `weekly_forecast=(5.0,) * 8`:

```python
@pytest.mark.parametrize(("days", "expected"), [(30, 21.43), (40, 28.57), (45, 32.14)])
def test_forecast_is_day_weighted(days, expected):
    assert forecast_for_days((5.0,) * 8, days) == pytest.approx(expected, abs=0.01)

def test_forecast_shorter_than_horizon_is_unknown():
    assert forecast_for_days((5.0,) * 6, 45) is None
    assert forecast_for_days((5.0,) * 7, 45) is not None

@pytest.mark.parametrize(("forecast", "stock", "inbound", "net"), [
    (32.14, 2, 3, 28), (10, 10, 0, 0), (10, 20, 5, 0), (10.0000001, 10, 0, 0)])
def test_net_to_produce(forecast, stock, inbound, net):
    assert net_to_produce(forecast, stock, inbound) == net

@pytest.mark.parametrize(("sold", "stock", "state"), [
    (30, 0, "red"), (0, 0, None), (30, 6.9, "amber"), (30, 7, None), (30, None, None), (0, 3, None)])
def test_broken_state(sold, stock, state):
    assert broken_state(sold, stock) == state

def test_net_uses_on_order_and_ignores_decisions():
    sheet = build([sku(i) for i in range(12)], decisions=(decision(units=999),))
    cell = sheet.winning[0].colours[0].cells["M"]
    assert cell.to_order == 28  # 32.14 - 2 - 3 rounded up

def test_short_forecast_is_unknown_not_zero():
    rows = [sku(i, weekly_forecast=(5.0,) * 3) for i in range(12)]
    cell = build(rows).winning[0].colours[0].cells["M"]
    assert (cell.forecast, cell.to_order, cell.status) == (None, None, "short_forecast")
```

- [ ] Run; expected ImportError.
- [ ] Implement:

```python
def forecast_for_days(weekly, days):
    if len(weekly) < ceil(days / 7):
        return None
    return sum(value * min(7, days - 7 * i) / 7 for i, value in enumerate(weekly[: ceil(days / 7)]))

def net_to_produce(forecast, in_stock, on_order):
    return ceil(round(max(0.0, forecast - in_stock - on_order), 6))

def broken_state(sold, in_stock):
    if in_stock is None or sold <= 0:
        return None
    if in_stock == 0:
        return "red"
    return "amber" if in_stock < sold / 30 * BROKEN_COVER_DAYS else None
```

- [ ] In `build_sheet`, per SKU: `forecast = forecast_for_days(s.weekly_forecast, horizon)` when weekly is not None. Status: `no_forecast` as today; `short_forecast` when weekly exists but `forecast is None`; then `stock_stale`; then `ok`. `to_order = net_to_produce(...)` only when `ok`, else None. Remove `orders`; keep `check` from low-confidence `purchase_order` decisions and `excess`. `_combine` keeps priority `no_forecast`, `short_forecast`, `stock_stale`, and takes the worst of `broken` (red over amber). A combined cell's `broken` is recomputed from summed `sold`/`in_stock`.
- [ ] `forecast_skus` counts `status not in {"no_forecast", "short_forecast"}`.
- [ ] Loader: `load_sheet(..., horizon=DEFAULT_HORIZON)`, `weekly_forecast=tuple(bands[sku.id].p50) if sku.id in eligible else None`, pass `horizon`. Seed fixture: `range(-1, 8)`. Update `test_loader_real_aggregates_and_read_only`: `forecast` total = `10 * 45 / 7 * 12` approx; delete the decision-sum assert and assert Net per cell.
- [ ] Update any other assertions the old `to_order` broke in `test_buying_sheet.py`. Expected: `uv run pytest tests/test_buying_sheet.py tests/test_buying_sheet_loader.py -q` passes.
- [ ] Commit `backend/app/services/buying_sheet.py`, `backend/app/services/buying_sheet_loader.py`, `backend/tests/test_buying_sheet.py`, `backend/tests/test_buying_sheet_loader.py`.

### Task 3: Tabs and locks in the pure sheet

**Files:** Modify `buying_sheet.py`. Test: `tests/test_buying_sheet.py`.

**Interfaces — produces:**

```python
@dataclass(frozen=True, slots=True)
class LockInput:
    lock_id: str; product_id: str; colour: str
    quantities: dict[str, int]; skipped_sizes: tuple[str, ...]
    horizon_days: int; expected_on: date
    locked_by: str; locked_at: datetime

@dataclass(frozen=True, slots=True)
class LockedColour:
    lock_id: str; product_id: str; name: str; style_code: str | None; colour: str
    quantities: dict[str, int]; skipped_sizes: tuple[str, ...]
    horizon_days: int; expected_on: date
    locked_by: str; locked_at: datetime; overdue: bool

# SheetInputs gains locks: tuple[LockInput, ...] = (), sample_data: bool = False
# BuyingSheet gains in_production: tuple[LockedColour, ...], slow_moving: tuple[StyleBlock, ...], sample_data: bool
```

- [ ] Write failing tests:

```python
def lock(pid="0", colour="Black", expected=date(2026, 11, 20)):
    return LockInput("l", pid, colour, {"M": 28}, (), 45, expected, "Asha", NOW)

def test_locked_colour_leaves_tier_and_keeps_rank():
    rows = [sku(0, units_90=90)] + [sku(i) for i in range(1, 12)]
    sheet = build(rows, locks=(lock("0"),))
    assert [s.rank for s in sheet.moderate][0] == 2
    assert not sheet.winning
    assert sheet.in_production[0].name == "Style 00"
    assert sheet.in_production[0].overdue is False

def test_partly_locked_style_keeps_its_other_colour():
    rows = [sku(0), sku(100, product_id="0", colour="White")] + [sku(i) for i in range(1, 12)]
    style = next(s for s in (*build(rows, locks=(lock("0"),)).winning, *build(rows, locks=(lock("0"),)).moderate) if s.product_id == "0")
    assert [c.colour for c in style.colours] == ["White"]
    assert style.totals.to_order == style.colours[0].totals.to_order

def test_overdue_lock():
    assert build(locks=(lock(expected=date(2026, 10, 1)),)).in_production[0].overdue is True

def test_slow_moving_is_below_cutoff_or_unsold_with_stock():
    rows = [sku(i) for i in range(12)] + [sku(50, units_90=0, sold=0, first_sale=None), sku(51, units_90=0, sold=0, first_sale=None, in_stock=0)]
    sheet = build_sheet(inputs(rows), winning_count=1, moderate_count=2, now=NOW)
    ids = {s.product_id for s in sheet.slow_moving}
    assert "50" in ids and "51" not in ids
    assert len(ids) == 10  # 9 below the cut-off plus the unsold style with stock
```

- [ ] Run; expected failure.
- [ ] Refactor the loop body into `_style_block(rows, *, rank, score, name, pid, excess, check, horizon, skip_colours) -> tuple[StyleBlock, list[SizeCell]]`. `skip_colours` is a set of locked colours for that product; those colours are not added. Totals use only the kept cells. Return None for a style with no colours left.
- [ ] `build_sheet`: `locked = {(l.product_id, l.colour): l}`. Winning and Moderate come from `ranked[:w+m]`, positioned by rank, minus empty styles. Slow-Moving: the rest of `ranked` plus unranked products whose summed known stock is above 0, excluding locked colours, sorted by name, with continuing ranks. `in_production` is built from `grouped[pid]` for name and `style_code`, ordered by `expected_on`; `overdue = l.expected_on < now.date()`. A lock whose product has no active SKUs uses name "Unavailable article".
- [ ] `coverage` counts only Winning and Moderate cells. Pass `sample_data` through, including on early returns.
- [ ] Run `uv run pytest tests/test_buying_sheet.py -q`. Commit `buying_sheet.py`, `test_buying_sheet.py`.

### Task 4: Locks table, service and API

**Files:** Create `alembic/versions/0042_production_locks.py`, `app/models/production_lock.py`, `app/services/buying_sheet_locks.py`, `tests/test_buying_sheet_locks.py`. Modify `app/models/__init__.py`, `app/routers/buying_sheet.py`, `buying_sheet_loader.py`.

**Spec addition:** a `skipped_sizes` JSONB column records sizes left out of `quantities` because Net was unknown, so the In Production row can say so.

**Interfaces — produces:**

```python
class LockConflict(Exception): ...          # 409
class LockTargetMissing(Exception): ...     # 404
async def create_locks(session, *, tenant_id, industry, sheet, items, expected_on, user_id, now) -> list[ProductionLock]
async def release_lock(session, *, lock_id, reason, user_id, now) -> ProductionLock
def valid_horizon(horizon: int = Query(DEFAULT_HORIZON)) -> int   # in the router; raises HTTPException(422)
# current_sheet(db, tenant_id, industry, horizon=DEFAULT_HORIZON)
```

- [ ] Write failing tests in `test_buying_sheet_locks.py`, using `seed` and `signed_in_workspace`:

```python
async def ready(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    async with app_role_db.session(str(tenant)) as session:
        await seed(session, tenant, now=datetime.now(UTC))
    sheet = (await client.get("/api/v1/buying-sheet", headers=headers)).json()
    style = sheet["winning"][0]
    return tenant, headers, style["product_id"], style["colours"][0]["colour"]

def body(pid, colour, **extra):
    return {"items": [{"product_id": pid, "colour": colour}], "horizon": 45,
            "expected_on": (date.today() + timedelta(days=20)).isoformat(), **extra}

async def test_lock_moves_colour_and_server_computes_quantities(client, signed_in_workspace, app_role_db):
    _, headers, pid, colour = await ready(client, signed_in_workspace, app_role_db)
    response = await client.post("/api/v1/buying-sheet/locks", headers=headers, json=body(pid, colour, quantities={"M": 1}))
    assert response.status_code == 422  # clients cannot supply quantities
    response = await client.post("/api/v1/buying-sheet/locks", headers=headers, json=body(pid, colour))
    assert response.status_code == 201, response.text
    sheet = (await client.get("/api/v1/buying-sheet", headers=headers)).json()
    assert sheet["in_production"][0]["colour"] == colour
    assert colour not in [c["colour"] for s in sheet["winning"] + sheet["moderate"] for c in s["colours"]]

async def test_double_lock_is_all_or_nothing(client, signed_in_workspace, app_role_db):
    _, headers, pid, colour = await ready(client, signed_in_workspace, app_role_db)
    await client.post("/api/v1/buying-sheet/locks", headers=headers, json=body(pid, colour))
    sheet = (await client.get("/api/v1/buying-sheet", headers=headers)).json()
    other = next(c["colour"] for s in sheet["winning"] + sheet["moderate"] for c in s["colours"])
    payload = body(pid, other)
    payload["items"].append({"product_id": pid, "colour": colour})
    assert (await client.post("/api/v1/buying-sheet/locks", headers=headers, json=payload)).status_code == 409
    assert len((await client.get("/api/v1/buying-sheet", headers=headers)).json()["in_production"]) == 1

async def test_release_then_second_release_409(client, signed_in_workspace, app_role_db):
    _, headers, pid, colour = await ready(client, signed_in_workspace, app_role_db)
    created = (await client.post("/api/v1/buying-sheet/locks", headers=headers, json=body(pid, colour))).json()
    url = f"/api/v1/buying-sheet/locks/{created[0]['id']}/release"
    assert (await client.post(url, headers=headers, json={"reason": "received"})).status_code == 200
    assert (await client.post(url, headers=headers, json={"reason": "unlocked"})).status_code == 409
    assert not (await client.get("/api/v1/buying-sheet", headers=headers)).json()["in_production"]

async def test_other_tenant_cannot_see_or_release(client, signed_in_workspace, app_role_db):
    _, headers, pid, colour = await ready(client, signed_in_workspace, app_role_db)
    created = (await client.post("/api/v1/buying-sheet/locks", headers=headers, json=body(pid, colour))).json()
    _, other = await signed_in_workspace()
    response = await client.post(f"/api/v1/buying-sheet/locks/{created[0]['id']}/release", headers=other, json={"reason": "unlocked"})
    assert response.status_code == 404

async def test_past_date_bad_horizon_and_viewer_rejected(client, signed_in_workspace, app_role_db, db_session):
    tenant, headers, pid, colour = await ready(client, signed_in_workspace, app_role_db)
    bad = body(pid, colour, expected_on="2020-01-01")
    assert (await client.post("/api/v1/buying-sheet/locks", headers=headers, json=bad)).status_code == 422
    assert (await client.get("/api/v1/buying-sheet?horizon=50", headers=headers)).status_code == 422
```

  Add a viewer case following `test_settings_reject_non_admin` in `test_buying_sheet_api.py`.
- [ ] Run; expected 404/405.
- [ ] Migration, following `0036`:

```python
revision = "0042"; down_revision = "0041"
def upgrade():
    op.execute("""CREATE TABLE production_locks (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        industry industry_code NOT NULL,
        product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        colour text NOT NULL,
        quantities jsonb NOT NULL DEFAULT '{}',
        skipped_sizes jsonb NOT NULL DEFAULT '[]',
        horizon_days integer NOT NULL CHECK (horizon_days IN (30, 40, 45)),
        expected_on date NOT NULL,
        locked_by uuid NOT NULL REFERENCES users(id),
        locked_at timestamptz NOT NULL DEFAULT now(),
        released_by uuid REFERENCES users(id),
        released_at timestamptz,
        release_reason text CHECK (release_reason IN ('unlocked', 'received')),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now())""")
    op.execute("""CREATE UNIQUE INDEX uq_production_locks_active
        ON production_locks (tenant_id, industry, product_id, colour) WHERE released_at IS NULL""")
    op.execute("ALTER TABLE production_locks ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE production_locks FORCE ROW LEVEL SECURITY")
    op.execute("""CREATE POLICY production_locks_isolation ON production_locks
        USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())""")
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON production_locks TO sanket_app")

def downgrade():
    op.execute("DROP TABLE production_locks")
```

- [ ] Model `ProductionLock(UUIDPrimaryKey, TimestampMixin, Base)` mirroring those columns, and register it in `models/__init__.py`.
- [ ] Service:

```python
async def create_locks(session, *, tenant_id, industry, sheet, items, expected_on, user_id, now):
    blocks = {(s.product_id, c.colour): (s, c) for s in (*sheet.winning, *sheet.moderate) for c in s.colours}
    held = {(l.product_id, l.colour) for l in sheet.in_production}
    if clash := [i for i in items if (i.product_id, i.colour) in held]:
        raise LockConflict(", ".join(i.colour for i in clash))
    rows = []
    for item in items:
        target = blocks.get((item.product_id, item.colour))
        if target is None:
            raise LockTargetMissing(item.colour)
        cells = target[1].cells
        rows.append(ProductionLock(tenant_id=tenant_id, industry=IndustryCode(industry),
            product_id=UUID(item.product_id), colour=item.colour,
            quantities={k: int(c.to_order) for k, c in cells.items() if c.to_order},
            skipped_sizes=[k for k, c in cells.items() if c.to_order is None],
            horizon_days=sheet.horizon, expected_on=expected_on, locked_by=user_id, locked_at=now))
    session.add_all(rows)
    try:
        await session.flush()
    except IntegrityError as error:  # Two people locking the same colour at once.
        raise LockConflict("already locked") from error
    return rows

async def release_lock(session, *, lock_id, reason, user_id, now):
    row = await session.scalar(select(ProductionLock).where(ProductionLock.id == lock_id).with_for_update())
    if row is None:
        raise LockTargetMissing(str(lock_id))
    if row.released_at is not None:
        raise LockConflict("already released")
    row.released_at, row.released_by, row.release_reason = now, user_id, reason
    return row
```

- [ ] Loader: select active locks joined to `User.full_name` for this tenant and industry, build `LockInput`s, and pass `sample_data=bool((tenant.settings or {}).get("sample_data"))`.
- [ ] Router: `current_sheet` gains `horizon`; `get_sheet` uses `Depends(valid_horizon)`; add the two POST routes with `_rbac: None = require_role(["owner", "admin", "analyst"])`. Request models use `extra="forbid"`; `expected_on` rejected with 422 if before today; `reason: Literal["unlocked", "received"]`; `items` min length 1. Create returns 201 with `[{id, product_id, colour, quantities, expected_on}]`. Both run in one `db.session` so a failed bulk commits nothing.
- [ ] Run `uv run pytest tests/test_buying_sheet_locks.py tests/test_buying_sheet_api.py tests/test_buying_sheet_loader.py -q`. If a migration-head test exists, run it too.
- [ ] Commit the four new files and the loader (the router is baseline).

### Task 5: Procurement export and daily email

**Files:** Modify `buying_sheet_xlsx.py`, `routers/export.py`, `workers/buying_sheet_send.py`. Tests: `tests/test_buying_sheet_xlsx.py` (rewrite), `test_buying_sheet_api.py`, `test_buying_sheet_send.py`.

**Interfaces — produces:**

```python
def procurement_rows(sheet) -> tuple[list[str], list[list], list[list[str]]]  # sizes, rows, skipped
def render_procurement_xlsx(sheet: BuyingSheet) -> bytes
def render_procurement_csv(sheet: BuyingSheet) -> bytes
```

- [ ] Rewrite `test_buying_sheet_xlsx.py`:

```python
def workbook(sheet):
    return openpyxl.load_workbook(BytesIO(render_procurement_xlsx(sheet)))

def test_flat_structure_numbers_and_size_union():
    rows = [sku(0), sku(100, product_id="0", size="XS", sku_code="STY-0-XS")] + [sku(i) for i in range(1, 12)]
    ws = workbook(build(rows))["Procurement"]
    assert [c.value for c in ws[1]][:5] == ["SKU", "Article Name", "Color", "XS", "M"]
    assert ws[1][-1].value == "Total Qty to Produce"
    assert ws["D2"].value == 28 and ws["D2"].data_type == "n"
    assert ws.freeze_panes == "A2"

def test_zero_net_and_locked_are_left_out():
    sheet = build([sku(i, in_stock=999) for i in range(12)])
    assert workbook(sheet)["Procurement"].max_row == 1

def test_unknown_goes_to_notes_never_silently_missing():
    rows = [sku(i) for i in range(12)]
    rows[0] = replace(rows[0], stock_stale=True, evaluated=False)
    wb = workbook(build(rows))
    assert any("Stock out of date" in str(c.value) for row in wb["Notes"] for c in row)

def test_csv_matches_xlsx_rows():
    sheet = build()
    rows = list(csv.reader(StringIO(render_procurement_csv(sheet).decode("utf-8-sig"))))
    ws = workbook(sheet)["Procurement"]
    assert len(rows) == ws.max_row
    assert rows[0] == [c.value for c in ws[1]]
```

  Keep `test_every_string_stays_literal` and `test_more_than_ten_thousand_rows_are_not_truncated`, pointed at the new renderer.
- [ ] Implement. `procurement_rows`: iterate `(*sheet.winning, *sheet.moderate)`, then colours; `code = style.style_code or first cell's sku_codes[0]`; `needed = {size: cell.to_order for ... if cell.to_order}`; add a row when `needed`; add to skipped each cell with `status != "ok"` with reason text `{"no_forecast": "No forecast", "short_forecast": "Forecast too short", "stock_stale": "Stock out of date"}`. Size columns: `sorted(union, key=size_rank)`. Row: `[code, name, colour, *[needed.get(s) for s in sizes], sum(needed.values())]`. Header fill `#22C55E`, dark text, `ws.auto_filter.ref = ws.dimensions`, `freeze_panes = "A2"`. Notes rows per spec section 7. Reuse the existing `append` guard for Excel limits. Strings through `_spreadsheet_cell`. Delete `render_xlsx`.
- [ ] Routes in `export.py`: `/buying-sheet.xlsx` and `/buying-sheet.csv` with `horizon: int = Depends(valid_horizon)`. If `sheet.state != "ready"`, raise `HTTPException(409, sheet.reason)`. File name `sanket_procurement_{code}_{date}_{horizon}d.{ext}`.
- [ ] Worker: import and call `render_procurement_xlsx`; attachment name `sanket_procurement_{industry}_{today}_45d.xlsx`; update the `monkeypatch` name in `test_buying_sheet_send.py`. Add a test that a locked colour is absent from the attachment by rendering a sheet built with `locks=(lock("0"),)` through `render_procurement_xlsx`.
- [ ] Update `test_sheet_and_excel_endpoints` for the new name and `["Procurement", "Notes"]`, add `?horizon=30` and a `.csv` request.
- [ ] Run `uv run pytest tests/test_buying_sheet_xlsx.py tests/test_buying_sheet_api.py tests/test_buying_sheet_send.py tests/test_buying_sheet_scheduler.py -q`.
- [ ] Commit `buying_sheet_xlsx.py`, `test_buying_sheet_xlsx.py`.

### Task 6: Frontend API and matrix components

**Files:** Modify `frontend/src/api/buyingSheet.ts`, `api/buyingSheet.test.ts`, `api/export.ts`. Create `components/buying/MatrixTable.tsx`, `HorizonToggle.tsx`, `LockDialog.tsx`, `InProductionTable.tsx`, `MatrixTable.test.tsx`. Delete `components/buying/StyleGrid.tsx` once Task 7 has removed its import.

**Interfaces — produces:**

```ts
export type Horizon = 30 | 40 | 45;
// SizeCell.status adds 'short_forecast'; SizeCell.broken: 'red' | 'amber' | null
export interface LockedColour { lock_id: string; product_id: string; name: string; style_code: string | null; colour: string;
  quantities: Record<string, number>; skipped_sizes: string[]; horizon_days: number; expected_on: string;
  locked_by: string; locked_at: string; overdue: boolean }
// BuyingSheet gains horizon, in_production, slow_moving, sample_data
buyingSheetApi.get(horizon: Horizon)
buyingSheetApi.lock({ items, expected_on, horizon })
buyingSheetApi.release(id, reason: 'unlocked' | 'received')
exportApi.procurementXlsx(industry, horizon); exportApi.procurementCsv(industry, horizon)
<MatrixTable styles={StyleBlock[]} mode="plan" | "slow" selected={Set<string>} onToggle={(key: string) => void} onLock={(style, colour) => void} />
<HorizonToggle value={Horizon} onChange={(h: Horizon) => void} />
<LockDialog open targets={{ product_id: string; colour: string; label: string }[]} horizon={Horizon} onClose={() => void} onLocked={() => void} />
<InProductionTable locks={LockedColour[]} onReleased={() => void} />
export const lockKey = (productId: string, colour: string) => `${productId}::${colour}`;
```

- [ ] Write `MatrixTable.test.tsx`: renders `SKU | Article`, the four row labels with the horizon in the label (`45-Day Forecast`), bold Net with accessible text, a red "Broken" marker on M, an amber marker, "Forecast too short", "No forecast" and "Stock out of date", an empty cell for a missing size, XS–XXL always present, 3XL only when present, and `mode="slow"` showing only Sold and Stock rows.
- [ ] Run; expected failure.
- [ ] Implement `MatrixTable` as one semantic `<table>` with `<tbody>` per style. The style header row spans all columns. Each colour has `rowSpan={4}` on the colour cell, which holds the checkbox and a Lock button. Sticky header and first column, `tabular-nums`, 32px rows. Size columns: `['XS','S','M','L','XL','XXL', ...extras]`, extras in `size_rank` order from the styles shown. Labels: `Sold / month`, `Current stock`, `${horizon}-Day Forecast`, `Net to Produce`.
- [ ] Styling tokens go in `index.css` under `.replenish`, light values only: `--rp-bg:#fff; --rp-band:#F8FAFC; --rp-line:#E2E8F0; --rp-accent:#22C55E; --rp-on-accent:#052E16; --rp-red-bg:#FEF2F2; --rp-red:#B91C1C; --rp-amber-bg:#FFFBEB; --rp-amber:#B45309`. Under `.dark .replenish` (match the app's dark selector, found in `index.css`), map them back to existing app tokens.
- [ ] Implement `HorizonToggle` as a radio group, `LockDialog` with a required date input (`min` today), and `InProductionTable` with Overdue badge, skipped-size note, Unlock and Mark Received. Mark Received's confirmation reads "Import the new stock first, or this article can return at its old quantity."
- [ ] Run `npx vitest run src/components/buying`. Commit the new component files and `api/buyingSheet.ts`, `api/buyingSheet.test.ts`.

### Task 7: Page

**Files:** Modify `frontend/src/pages/BuyingSheet.tsx`, `pages/BuyingSheet.test.tsx`. Delete `components/buying/StyleGrid.tsx`.

- [ ] Rewrite tests to cover: four tabs with counts; URL `tab` including `production` and `slow`; horizon change calls `buyingSheetApi.get(30)` and keeps old rows while loading; the primary button is named `Export Daily Procurement Sheet (.xlsx)` and calls `procurementXlsx('fashion', 45)`; export disabled when not ready; CSV button; "Broken sizes only" filter; selecting two colours shows the bulk bar and opens `LockDialog`; `Sample data` banner only when `sample_data`; every existing not-ready and error test kept. Drop the `Accepting or dismissing` assertion.
- [ ] Run; expected failure.
- [ ] Implement: `horizon` state default 45; `useQuery({ queryKey: ['buying-sheet', industry, horizon], queryFn: () => buyingSheetApi.get(horizon), placeholderData: keepPreviousData })`. Move the header inside `SheetContent` so it survives state changes. `useQueryClient().invalidateQueries({ queryKey: ['buying-sheet'] })` after lock or release. Key lines: "Net to Produce = Forecast − Current stock − On order. Stock on order counts against it; it does not clear a Broken Size." and "Sample data: fictional articles for demonstration." Wrap in `.replenish`. Clear the selection when the tab changes.
- [ ] Delete `StyleGrid.tsx`. Run `npx vitest run src/pages/BuyingSheet.test.tsx src/components/buying src/api/buyingSheet.test.ts`, then `npm run typecheck`.
- [ ] Commit `BuyingSheet.tsx`, its test and the deletion path.

### Task 8: Sample workspace

**Files:** Create `backend/app/scripts/seed_sample_workspace.py`, `backend/tests/test_seed_sample_workspace.py`.

**Interfaces — produces:** `SLUG = "sample-ethnicwear"`; `catalogue() -> list[Article]` (pure); `async def seed(session, tenant_id, now, rng) -> None`; CLI `python -m app.scripts.seed_sample_workspace --apply`.

- [ ] Write failing tests: `catalogue()` has 48 articles with no duplicate SKU codes, contains `Ruhani Muslin Thread Embroidery Kurti` with code `SKU-1042`, Black and White, sizes S to XXL; `seed` run twice leaves one set of rows; stock for Ruhani Black M is 2; rows for another tenant are unchanged; `main(slug="other")` raises `SystemExit`.
- [ ] Run; expected failure.
- [ ] Implement. `create_tenant` for the slug if absent, in the normal app session; set `settings` to `{"sample_data": True, "buying_sheet": {"winning_count": 30, "moderate_count": 12}}`, keeping `onboarding` marked complete. Upsert one owner user with email `owner@sample-ethnicwear.test` and a password read from the env var `SAMPLE_WORKSPACE_PASSWORD` (required, hashed with the existing dev-login hasher; never printed). Delete the tenant's sales, stock, SKUs and products, then rebuild. Sales are 20 weekly-spread rows per SKU with a seeded `random.Random(1042)`, size curve S 15 / M 35 / L 30 / XL 15 / XXL 5, and velocity by tier. Stock dated `now`.
- [ ] Forecast: log in to the running API as the owner, `POST /api/v1/forecasts/refresh` with `{"horizon": 26, "force": true, "force_zero_shot": true}`, then poll until a completed run covers 45 days. Exit non-zero with the reason if it fails. Write no forecast rows.
- [ ] Run the tests. Commit both files.

### Task 9: End-to-end verification and review

- [ ] `alembic upgrade head` on `sanket_recovered_20261026` with `MIGRATION_DATABASE_URL`.
- [ ] Run the seed script against the local stack; confirm the Ruhani forecast reaches 45 days.
- [ ] In the Browser pane: sign in as the sample owner, confirm Black M shows red Broken with a Net number, switch to 30 and back, lock it, confirm it moves to In Production, export, confirm it is absent, reconcile one row by hand against `historical_sales` and `inventory_levels`, Mark Received, confirm it returns. Take a screenshot.
- [ ] `cd frontend && npm run typecheck && npm run lint && npm test`.
- [ ] `cd backend && uv run pytest`.
- [ ] Update the Buying Sheet benchmark for `horizon`; confirm p95 under 3 seconds.
- [ ] Invoke `superpowers:requesting-code-review` and `superpowers:verification-before-completion`.
- [ ] Update memory with the sample workspace and lock table.
