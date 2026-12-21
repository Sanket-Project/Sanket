# SKU board plan 4: warehouses on Inventory, sample data and final checks

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show each warehouse's stock at a glance on Inventory, give the sample workspace three warehouses, and finish the whole redesign with documentation and an end-to-end check.

**Architecture:** A new cached route summarises every warehouse, because it needs coverage across the catalogue and `inventory_overview` is deliberately page-only. The Inventory table gains one column per warehouse. The location word comes from the overview response, so it never flashes.

**Tech Stack:** FastAPI, SQLAlchemy async, React 18, TanStack Query, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-02-sku-performance-board-and-warehouse-views-design.md`, sections 9, 10, 11 and 15.

**Depends on:** Plans 1 to 3. `display_name` and `location_noun` come from Plan 1. `WarehouseSelector`'s `pluralNoun` comes from Plan 3.

## Global Constraints

- Warehouse views appear only with two or more named warehouses. Single-warehouse companies keep today's layout.
- `default` and blank mean "no warehouse".
- The overview stays page-only. Catalogue-wide work lives in the separate route, and the table never waits for it.
- More than 6 warehouses: show the 5 largest by available units, an "Other" column and the total.
- **Never run the sample reseed without the user's go-ahead.** It clears production locks and shifts forecast figures.
- Icons come from `frontend/src/components/ui/icons.tsx` only.
- **Commits:** always `git commit -m "..." -- <paths>`. Never `git add -A`, `git commit -a`, stash or reset. `backups/backend.env.before-timeout` stays out of every commit.
- **Files that stay uncommitted:** `backend/app/services/inventory_overview.py`, `frontend/DESIGN.md`, `frontend/e2e/planning-fixture.ts`. They already held other uncommitted work. Edit them, leave them out of commits, and list them in your task report.

---

### Task 1: Warehouse summary route

**Files:**
- Create: `backend/app/services/warehouse_summary.py`
- Modify: `backend/app/routers/inventory.py`
- Test: `backend/tests/test_warehouse_summary.py`

**Interfaces:**
- Consumes: `coverage`, `load_locations`, `normalize_code`, `display_name`.
- Produces: `warehouse_summary(session, *, tenant_id, industry, now=None) -> dict`, route `GET /inventory/warehouses` returning `{"warehouses": [{code, name, raw_names, kind, available_units, inbound_units, sku_count, needs_stock, overstocked, unknown, as_of}]}`, largest first.

- [ ] **Step 1: Write the failing test**

```python
from datetime import UTC, datetime

from board_fixtures import seed_board
from sqlalchemy import select

from app.models.inventory import InventoryLevel
from app.services.warehouse_summary import warehouse_summary


async def test_each_warehouse_gets_totals_and_attention_counts(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now, speeds=(30, 20, 10), locations=("Delhi-Saket", "Pune"))
        data = await warehouse_summary(session, tenant_id=tenant, industry="fashion", now=now)
    rows = {row["code"]: row for row in data["warehouses"]}
    assert set(rows) == {"delhi-saket", "pune"}
    assert rows["delhi-saket"]["name"] == "Delhi-Saket"
    assert rows["pune"]["available_units"] == 1500
    assert rows["pune"]["sku_count"] == 3
    assert rows["pune"]["raw_names"] == ["Pune"]
    assert rows["pune"]["needs_stock"] + rows["pune"]["overstocked"] + rows["pune"]["unknown"] <= 3
    assert rows["pune"]["as_of"] is not None


async def test_spellings_merge_and_default_is_left_out(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now, speeds=(5,), locations=("Delhi",))
        session.add(InventoryLevel(tenant_id=tenant, industry="fashion", sku_id=ids[0], location=" delhi ",
                                   on_hand_units=7, reserved_units=2, inbound_units=1, as_of=now))
        session.add(InventoryLevel(tenant_id=tenant, industry="fashion", sku_id=ids[0], location="default",
                                   on_hand_units=9, reserved_units=0, inbound_units=0, as_of=now))
        await session.flush()
        data = await warehouse_summary(session, tenant_id=tenant, industry="fashion", now=now)
        assert await session.scalar(select(InventoryLevel.id).where(InventoryLevel.location == "default")) is not None
    assert len(data["warehouses"]) == 1
    row = data["warehouses"][0]
    assert row["available_units"] == 505
    assert row["sku_count"] == 1
    assert sorted(row["raw_names"]) == [" delhi ", "Delhi"]


async def test_largest_warehouse_comes_first(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now, speeds=(5,), locations=("Alpha",))
        session.add(InventoryLevel(tenant_id=tenant, industry="fashion", sku_id=ids[0], location="Zeta",
                                   on_hand_units=9000, reserved_units=0, inbound_units=0, as_of=now))
        await session.flush()
        data = await warehouse_summary(session, tenant_id=tenant, industry="fashion", now=now)
    assert [row["name"] for row in data["warehouses"]] == ["Zeta", "Alpha"]


async def test_route_is_tenant_scoped(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    _, other = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
    response = await client.get("/api/v1/inventory/warehouses", headers=headers)
    assert response.status_code == 200, response.text
    assert len(response.json()["warehouses"]) == 2
    assert (await client.get("/api/v1/inventory/warehouses", headers=other)).json() == {"warehouses": []}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_warehouse_summary.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.services.warehouse_summary'`

- [ ] **Step 3: Write the service**

```python
"""One row per warehouse. Needs coverage for every SKU, so it stays out of the page-only overview."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import IndustryCode
from app.models.inventory import InventoryLevel
from app.services.coverage import coverage
from app.services.locations import display_name, load_locations, normalize_code


async def warehouse_summary(session: AsyncSession, *, tenant_id: uuid.UUID, industry: str,
                            now: datetime | None = None) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    rows = (await session.execute(
        select(
            InventoryLevel.location,
            func.sum(func.greatest(0, InventoryLevel.on_hand_units - InventoryLevel.reserved_units)).label("available"),
            func.sum(InventoryLevel.inbound_units).label("inbound"),
            func.max(InventoryLevel.as_of).label("as_of"),
        )
        .where(InventoryLevel.tenant_id == tenant_id, InventoryLevel.industry == IndustryCode(industry))
        .group_by(InventoryLevel.location)
    )).all()
    places = {place.code: place for place in await load_locations(session, tenant_id)}
    merged: dict[str, dict[str, Any]] = {}
    for row in rows:
        code = normalize_code(row.location)
        if code is None:
            continue
        item = merged.setdefault(code, {"code": code, "raw_names": [], "available_units": 0.0, "inbound_units": 0.0,
                                        "needs_stock": 0, "overstocked": 0, "unknown": 0, "as_of": None, "skus": set()})
        item["raw_names"].append(row.location)
        item["available_units"] += float(row.available or 0)
        item["inbound_units"] += float(row.inbound or 0)
        if row.as_of is not None and (item["as_of"] is None or row.as_of > item["as_of"]):
            item["as_of"] = row.as_of

    cover = await coverage(session, tenant_id=tenant_id, industry=industry, now=now)
    for sku in cover["skus"]:
        for level in sku["locations"]:
            item = merged.get(normalize_code(level["location"]) or "")
            if item is None or sku["sku_id"] in item["skus"]:
                continue
            item["skus"].add(sku["sku_id"])
            status = level["status"]
            if status in ("critical", "low"):
                item["needs_stock"] += 1
            elif status == "excess":
                item["overstocked"] += 1
            elif status in (None, "unknown"):
                item["unknown"] += 1

    out = []
    for code, item in merged.items():
        place = places.get(code)
        skus = item.pop("skus")
        as_of = item.pop("as_of")
        out.append({**item, "name": display_name(code, place.name if place else item["raw_names"][0]),
                    "kind": str(place.kind) if place else "unconfirmed", "sku_count": len(skus),
                    "as_of": as_of.isoformat() if as_of else None})
    out.sort(key=lambda row: (-row["available_units"], row["name"]))
    return {"warehouses": out}
```

- [ ] **Step 4: Add the route**

In `backend/app/routers/inventory.py`, add below `stock_overview`, and add `from app.config import get_settings` and `from app.core.cache import get_response_cache` to the imports if they are not there already:

```python
@router.get("/warehouses")
async def stock_by_warehouse(request: Request, ctx: ActiveIndustry, tenant_id: TenantId) -> dict[str, Any]:
    """Totals and attention counts for every warehouse."""
    from app.services.warehouse_summary import warehouse_summary

    async def produce() -> dict[str, Any]:
        async with request.app.state.db.session(str(tenant_id)) as session:
            return await warehouse_summary(session, tenant_id=tenant_id, industry=ctx.code)

    return await get_response_cache(request).get_or_set(
        tenant_id=tenant_id, name="inventory:warehouses", params={"industry": ctx.code},
        ttl_s=get_settings().api_cache_ttl_s, producer=produce,
    )
```

- [ ] **Step 5: Run the tests**

Run: `cd backend && uv run pytest tests/test_warehouse_summary.py tests/test_inventory_coverage.py -v`
Expected: all pass

- [ ] **Step 6: Commit**

```bash
git add backend/app/services/warehouse_summary.py backend/app/routers/inventory.py backend/tests/test_warehouse_summary.py
git commit -m "feat(inventory): summarise stock by warehouse" -- backend/app/services/warehouse_summary.py backend/app/routers/inventory.py backend/tests/test_warehouse_summary.py
```

---

### Task 2: One warehouse, every spelling

**Files:**
- Modify: `backend/app/services/inventory_overview.py`
- Modify: `backend/tests/test_inventory_overview.py`

**Interfaces:**
- Produces: `inventory_overview` matches `location` on the normalised code, and its response gains `location_noun: "warehouse" | "store" | "location"`.

- [ ] **Step 1: Add the failing test**

Append to `backend/tests/test_inventory_overview.py`:

```python
async def test_location_filter_finds_every_spelling_and_reports_the_noun(db_session, app_role_db, make_tenant):
    tenant = await make_tenant()
    ids = await seed_stock(db_session, tenant, 1)
    await db_session.execute(text(
        "INSERT INTO inventory_levels (tenant_id,sku_id,industry,location,on_hand_units,reserved_units,inbound_units) "
        "VALUES (:t,:s,'fashion',' hyderabad ',1,0,0)"
    ), {"t": tenant, "s": ids[0]})
    await db_session.commit()
    async with app_role_db.session(str(tenant)) as session:
        page = await inventory_overview(session, tenant_id=tenant, industry="fashion", location="Hyderabad")
    assert sorted(level["location"] for level in page["levels"]) == [" hyderabad ", "Hyderabad"]
    assert page["location_noun"] == "warehouse"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_inventory_overview.py -v`
Expected: the new test FAILS.

- [ ] **Step 3: Change the overview**

In `backend/app/services/inventory_overview.py`, add `from app.services.locations import load_locations, location_noun`. Replace:

```python
    if location:
        predicates.append(InventoryLevel.location == location)
```

with:

```python
    if location:
        predicates.append(func.lower(func.btrim(InventoryLevel.location)) == location.strip().lower())
```

Add to the returned dict, after `"locations": locations,`:

```python
        "location_noun": location_noun(await load_locations(session, tenant_id)),
```

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_inventory_overview.py -v`
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add backend/tests/test_inventory_overview.py
git commit -m "test(inventory): cover the normalised location filter" -- backend/tests/test_inventory_overview.py
```

---

### Task 3: Warehouse cards and table cells

**Files:**
- Modify: `frontend/src/api/inventory.ts`
- Create: `frontend/src/components/inventory/warehouseColumns.ts`
- Create: `frontend/src/components/inventory/WarehouseCards.tsx`
- Test: `frontend/src/components/inventory/WarehouseCards.test.tsx`

**Interfaces:**
- Produces: `inventoryApi.warehouses()`, types `WarehouseRow`, `pickColumns(rows) -> { shown, other }`, `stockCell(levels, coverage, codes) -> { units, label, tone }`, `WarehouseCards({ rows, selected, onSelect })`.

- [ ] **Step 1: Update the client**

In `frontend/src/api/inventory.ts`, add `location_noun: "warehouse" | "store" | "location";` to `InventoryOverview`, and add:

```ts
export interface WarehouseRow {
  code: string;
  name: string;
  /** Every spelling of this warehouse in the stock data. */
  raw_names: string[];
  kind: string;
  available_units: number;
  inbound_units: number;
  sku_count: number;
  needs_stock: number;
  overstocked: number;
  unknown: number;
  as_of: string | null;
}
```

Add to `inventoryApi`:

```ts
  /** Totals for every warehouse. Slower than the overview, so it loads on its own. */
  warehouses: (): Promise<{ warehouses: WarehouseRow[] }> =>
    apiClient.get("/inventory/warehouses").then((r) => r.data),
```

- [ ] **Step 2: Write the failing test**

Create `frontend/src/components/inventory/WarehouseCards.test.tsx`:

```tsx
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { LocationCoverage, WarehouseRow } from "@/api/inventory";
import { WarehouseCards } from "./WarehouseCards";
import { pickColumns, stockCell } from "./warehouseColumns";

const place = (name: string, units: number, over: Partial<WarehouseRow> = {}): WarehouseRow => ({
  code: name.toLowerCase(), name, raw_names: [name], kind: "unconfirmed", available_units: units, inbound_units: 0,
  sku_count: 10, needs_stock: 6, overstocked: 2, unknown: 0, as_of: "2026-10-28T00:00:00Z", ...over,
});
const level = (location: string, available_units: number) => ({ location, available_units, inbound_units: 0 });
const cover = (location: string, cover_days: number | null, status: LocationCoverage["status"]) => ({ location, cover_days, status }) as LocationCoverage;

it("shows units, what needs attention and when stock was updated", () => {
  render(<WarehouseCards rows={[place("Delhi", 4210), place("Pune", 1870, { as_of: null })]} selected="" onSelect={() => {}} />);
  const card = screen.getByRole("button", { name: /Delhi/ });
  expect(card).toHaveTextContent("4,210");
  expect(card).toHaveTextContent("6 SKUs need stock");
  expect(card).toHaveTextContent("2 overstocked");
  expect(card).toHaveTextContent("Updated 28 Oct");
  expect(screen.getByRole("button", { name: /Pune/ })).toHaveTextContent("No update date");
});

it("filters by a warehouse and clears on a second press", () => {
  const onSelect = vi.fn();
  const rows = [place("Delhi", 10), place("Pune", 5)];
  const { rerender } = render(<WarehouseCards rows={rows} selected="" onSelect={onSelect} />);
  fireEvent.click(screen.getByRole("button", { name: /Delhi/ }));
  expect(onSelect).toHaveBeenCalledWith("Delhi");
  rerender(<WarehouseCards rows={rows} selected="Delhi" onSelect={onSelect} />);
  expect(screen.getByRole("button", { name: /Delhi/ })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: /Delhi/ }));
  expect(onSelect).toHaveBeenLastCalledWith("");
});

it("keeps six warehouses as columns and folds the rest into Other", () => {
  const six = Array.from({ length: 6 }, (_, i) => place(`W${i}`, 100 - i));
  expect(pickColumns(six)).toEqual({ shown: six, other: [] });
  const seven = [...six, place("W6", 1)];
  const picked = pickColumns(seven);
  expect(picked.shown.map((row) => row.name)).toEqual(["W0", "W1", "W2", "W3", "W4"]);
  expect(picked.other.map((row) => row.name)).toEqual(["W5", "W6"]);
});

it("labels each stock cell in plain words", () => {
  const levels = [level("Delhi", 12), level(" delhi", 3), level("Pune", 88), level("Goa", 30), level("Agra", 5)];
  const coverage = [cover("Delhi", 2.8, "critical"), cover("Pune", 90, "excess"), cover("Goa", 35, "healthy"), cover("Agra", null, null)];
  expect(stockCell(levels, coverage, ["delhi"])).toEqual({ units: 15, label: "3 days, low", tone: "low" });
  expect(stockCell(levels, coverage, ["pune"])).toEqual({ units: 88, label: "Overstock", tone: "excess" });
  expect(stockCell(levels, coverage, ["goa"])).toEqual({ units: 30, label: "35 days", tone: "normal" });
  expect(stockCell(levels, coverage, ["agra"])).toEqual({ units: 5, label: "Cover unknown", tone: "muted" });
  expect(stockCell(levels, coverage, ["kochi"])).toEqual({ units: null, label: "Not stocked", tone: "muted" });
  expect(stockCell(levels, coverage, ["goa", "agra"])).toEqual({ units: 35, label: "", tone: "normal" });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/components/inventory/WarehouseCards.test.tsx`
Expected: FAIL with `Failed to resolve import "./WarehouseCards"`

- [ ] **Step 4: Write `warehouseColumns.ts`**

```ts
import type { InventoryLevel, LocationCoverage, WarehouseRow } from "@/api/inventory";

const MAX_COLUMNS = 6;
const code = (raw: string) => raw.trim().toLowerCase();

export interface StockCell { units: number | null; label: string; tone: "low" | "excess" | "normal" | "muted" }

/** Rows arrive largest first, so the fold keeps the warehouses that matter most. */
export function pickColumns(rows: WarehouseRow[]) {
  if (rows.length <= MAX_COLUMNS) return { shown: rows, other: [] as WarehouseRow[] };
  return { shown: rows.slice(0, MAX_COLUMNS - 1), other: rows.slice(MAX_COLUMNS - 1) };
}

export function stockCell(levels: Pick<InventoryLevel, "location" | "available_units">[], coverage: LocationCoverage[], codes: string[]): StockCell {
  const here = levels.filter((level) => codes.includes(code(level.location)));
  if (!here.length) return { units: null, label: "Not stocked", tone: "muted" };
  const units = here.reduce((sum, level) => sum + level.available_units, 0);
  if (codes.length > 1) return { units, label: "", tone: "normal" };
  const cover = coverage.find((item) => code(item.location) === codes[0]);
  if (cover?.status === "excess") return { units, label: "Overstock", tone: "excess" };
  if (cover?.cover_days == null) return { units, label: "Cover unknown", tone: "muted" };
  const days = `${Math.round(cover.cover_days)} days`;
  return cover.status === "critical" || cover.status === "low"
    ? { units, label: `${days}, low`, tone: "low" } : { units, label: days, tone: "normal" };
}
```

- [ ] **Step 5: Write `WarehouseCards.tsx`**

```tsx
import { format, parseISO } from "date-fns";
import clsx from "clsx";
import type { WarehouseRow } from "@/api/inventory";

const units = (value: number) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(value);
const skus = (count: number) => `${count} ${count === 1 ? "SKU needs" : "SKUs need"} stock`;

/** A card per warehouse. Pressing one uses the page's existing location filter. */
export function WarehouseCards({ rows, selected, onSelect }: { rows: WarehouseRow[]; selected: string; onSelect: (location: string) => void }) {
  return <section aria-label="Stock by warehouse" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
    {rows.map((row) => {
      const active = row.raw_names.includes(selected);
      return <button key={row.code} type="button" aria-pressed={active} onClick={() => onSelect(active ? "" : row.raw_names[0])}
        className={clsx("focus-ring rounded-xl border p-4 text-left transition-colors duration-fast ease-standard", active ? "border-accent bg-accent-soft" : "border-line bg-surface hover:border-line-strong")}>
        <span className="block text-sm font-medium text-content">{row.name}</span>
        <span className="mt-1 block font-heading text-2xl font-semibold tabular-nums text-content">{units(row.available_units)}</span>
        <span className="block text-xs text-content-muted">units available</span>
        <span className="mt-2 block text-xs text-content-muted">{skus(row.needs_stock)} · {row.overstocked} overstocked</span>
        <span className="block text-xs text-content-muted">{row.as_of ? `Updated ${format(parseISO(row.as_of), "d MMM")}` : "No update date"}</span>
      </button>;
    })}
  </section>;
}
```

- [ ] **Step 6: Run the tests**

Run: `cd frontend && npx vitest run src/components/inventory/WarehouseCards.test.tsx`
Expected: 4 passed

- [ ] **Step 7: Commit**

```bash
git add frontend/src/api/inventory.ts frontend/src/components/inventory/warehouseColumns.ts frontend/src/components/inventory/WarehouseCards.tsx frontend/src/components/inventory/WarehouseCards.test.tsx
git commit -m "feat(inventory): add warehouse cards and stock cells" -- frontend/src/api/inventory.ts frontend/src/components/inventory/warehouseColumns.ts frontend/src/components/inventory/WarehouseCards.tsx frontend/src/components/inventory/WarehouseCards.test.tsx
```

---

### Task 4: Put them on the Inventory page

**Files:**
- Modify: `frontend/src/pages/Inventory.tsx`
- Modify: `frontend/src/pages/Inventory.test.tsx`

**Interfaces:**
- Consumes: `inventoryApi.warehouses`, `WarehouseCards`, `pickColumns`, `stockCell`, `pluralNoun` from `@/components/sales/WarehouseSelector`.

- [ ] **Step 1: Write the failing tests**

In `frontend/src/pages/Inventory.test.tsx`, add `warehouses: vi.fn()` to the hoisted `api`. In `beforeEach`, add:

```tsx
api.warehouses.mockReset(); api.warehouses.mockResolvedValue({ warehouses: [] });
```

Append:

```tsx
const place = (name: string, units: number) => ({ code: name.toLowerCase(), name, raw_names: [name], kind: "unconfirmed", available_units: units,
  inbound_units: 0, sku_count: 1, needs_stock: 1, overstocked: 0, unknown: 0, as_of: "2026-10-26T00:00:00Z" });

it("shows a column per warehouse without expanding a row", async () => {
  api.warehouses.mockResolvedValue({ warehouses: [place("Warangal", 40), place("Hyderabad", 4)] });
  renderPage();
  expect(await screen.findByRole("region", { name: "Stock by warehouse" })).toBeInTheDocument();
  const table = await screen.findByRole("table", { name: "Stock by SKU" });
  expect(within(table).getByRole("columnheader", { name: "Warangal" })).toBeInTheDocument();
  expect(within(table).getByRole("columnheader", { name: "Hyderabad" })).toBeInTheDocument();
  expect(within(table).getByRole("columnheader", { name: "Total" })).toBeInTheDocument();
  expect(within(table).getByText("3 days, low")).toBeInTheDocument();
  expect(within(table).getByText("Cover unknown")).toBeInTheDocument();
  expect(within(table).getByText("44")).toBeInTheDocument();
});

it("filters when a warehouse card is pressed", async () => {
  api.warehouses.mockResolvedValue({ warehouses: [place("Warangal", 40), place("Hyderabad", 4)] });
  renderPage();
  const cards = await screen.findByRole("region", { name: "Stock by warehouse" });
  fireEvent.click(within(cards).getByRole("button", { name: /Hyderabad/ }));
  await waitFor(() => expect(api.overview).toHaveBeenLastCalledWith(expect.objectContaining({ location: "Hyderabad", offset: 0 })));
});

it("keeps today's table below two warehouses", async () => {
  api.warehouses.mockResolvedValue({ warehouses: [place("Hyderabad", 4)] });
  renderPage();
  await screen.findByText("Linen shirt");
  await waitFor(() => expect(api.warehouses).toHaveBeenCalled());
  expect(screen.queryByRole("region", { name: "Stock by warehouse" })).not.toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: "Arriving" })).toBeInTheDocument();
});

it("keeps stock usable when the warehouse summary fails", async () => {
  api.warehouses.mockRejectedValue(new Error("offline"));
  renderPage();
  expect(await screen.findByText("Linen shirt")).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Retry warehouses" })).toBeInTheDocument();
});

it("uses the workspace's word for a location", async () => {
  api.overview.mockResolvedValue({ ...payload(), location_noun: "warehouse" });
  renderPage();
  expect(await screen.findByText("1 warehouse needs stock")).toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: "Warehouse attention" })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd frontend && npx vitest run src/pages/Inventory.test.tsx`
Expected: the five new tests FAIL.

- [ ] **Step 3: Add the query and word helpers**

In `frontend/src/pages/Inventory.tsx`:

Add the imports:

```tsx
import { WarehouseCards } from "@/components/inventory/WarehouseCards";
import { pickColumns, stockCell } from "@/components/inventory/warehouseColumns";
import { pluralNoun } from "@/components/sales/WarehouseSelector";
```

Add above `storeStatus`:

```tsx
type Noun = "warehouse" | "store" | "location";
const words = (noun: Noun) => ({ one: noun, many: pluralNoun(noun), One: noun.charAt(0).toUpperCase() + noun.slice(1) });
const CELL_TONE = { low: "text-rose-700 dark:text-rose-300", excess: "text-sky-700 dark:text-sky-300", normal: "text-content-muted", muted: "text-content-muted" };
```

In `InventoryWorkspace`, add below the overview `useQuery`:

```tsx
  const warehouses = useQuery({
    queryKey: ["inventory-levels", "warehouses", tenantId, industry],
    queryFn: () => inventoryApi.warehouses(), staleTime: 60_000, retry: false,
  });
  const places = warehouses.data?.warehouses ?? [];
  const word = words(data?.location_noun ?? "store");
```

- [ ] **Step 4: Follow the word through the page**

Add `word: ReturnType<typeof words>` to `StoreDetail`'s props and pass `word={word}` at its use. Make these replacements:

| Old text | New text |
|---|---|
| `"Store cover unknown"` | `` `${word.One} cover unknown` `` |
| `"Add sales tagged to this store to calculate its cover."` | `` `Add sales tagged to this ${word.one} to calculate its cover.` `` |
| `"Based on this store’s forecast."` | `` `Based on this ${word.one}’s forecast.` `` |
| `"Based on this store’s uploaded sales."` | `` `Based on this ${word.one}’s uploaded sales.` `` |
| `"Based on this store’s reported period average. Assumes an unchanged daily selling rate; confirm stock date and lead time before ordering."` | `` `Based on this ${word.one}’s reported period average. Assumes an unchanged daily selling rate; confirm stock date and lead time before ordering.` `` |
| `"A store demand estimate is not available."` | `` `A ${word.one} demand estimate is not available.` `` |
| `All-store pooled cover: {sku.sku_wide.cover_days} days. This does not describe this store’s cover.` | `All-{word.one} pooled cover: {sku.sku_wide.cover_days} days. This does not describe this {word.one}’s cover.` |
| `` `${open ? "Hide" : "Show"} stores for ${row.sku_code}` `` | `` `${open ? "Hide" : "Show"} ${word.many} for ${row.sku_code}` `` |
| `header: "Store attention"` | `` header: `${word.One} attention` `` |
| `{row.needs} {row.needs === 1 ? "store needs" : "stores need"} stock` | `{row.needs} {row.needs === 1 ? `${word.one} needs` : `${word.many} need`} stock` |
| `{row.excess} {row.excess === 1 ? "store has" : "stores have"} overstock` | `{row.excess} {row.excess === 1 ? `${word.one} has` : `${word.many} have`} overstock` |
| `{row.unknown} {row.unknown === 1 ? "store needs" : "stores need"} data` | `{row.unknown} {row.unknown === 1 ? `${word.one} needs` : `${word.many} need`} data` |
| `Enough stock at {row.levels.length} {row.levels.length === 1 ? "store" : "stores"}` | `Enough stock at {row.levels.length} {row.levels.length === 1 ? word.one : word.many}` |
| `description="See what you have, where it is, and which stores need attention."` | ``description={`See what you have, where it is, and which ${word.many} need attention.`}`` |
| `placeholder="Product, SKU or store"` | `` placeholder={`Product, SKU or ${word.one}`} `` |
| `Store cover assumes the reported period average continues.` | `{word.One} cover assumes the reported period average continues.` |
| `Upload current quantities for each SKU and store` | `` description={`Upload current quantities for each SKU and ${word.one}`} `` |
| `Use the same store names as your sales history. Re-importing updates the existing SKU/store position.` | `` tip={`Use the same ${word.one} names as your sales history. Re-importing updates the existing SKU/${word.one} position.`} `` |

Leave the empty-state wording alone only where no data exists yet: `Include store names` and `at each store` become `Include warehouse names` and `at each warehouse`, because `location_noun` has nothing to go on before the first import.

Show tidy names too (spec section 10). Add below `const word = ...`:

```tsx
  const nameOf = (raw: string) => places.find((place) => place.raw_names.includes(raw))?.name ?? raw;
```

Add `name: string` to `StoreDetail`'s props, pass `name={nameOf(level.location)}`, and change its heading to `<h3 className="font-semibold text-content">{name}</h3>`. In the "Location" `Select`, change the options to `(data?.locations ?? []).map((raw) => ({ value: raw, label: nameOf(raw) }))`. The filter still sends the raw value.

- [ ] **Step 5: Add the cards and columns**

Add below the `columns` array:

```tsx
  const { shown, other } = pickColumns(places);
  const byWarehouse = places.length >= 2 && !location;
  const cell = (row: (typeof rows)[number], codes: string[]) => {
    const value = stockCell(row.levels, row.cov?.locations ?? [], codes);
    return <span className="font-mono">{value.units == null ? "—" : fmt(value.units)}{value.label && <span className={clsx("block font-sans text-xs", CELL_TONE[value.tone])}>{value.label}</span>}</span>;
  };
  const tableColumns: Column<(typeof rows)[number]>[] = byWarehouse ? [
    columns[0],
    ...shown.map((place): Column<(typeof rows)[number]> => ({ key: `w-${place.code}`, header: place.name, align: "right", render: (row) => cell(row, [place.code]) })),
    ...(other.length ? [{ key: "other", header: "Other", align: "right" as const, render: (row: (typeof rows)[number]) => cell(row, other.map((place) => place.code)) }] : []),
    { key: "total", header: "Total", align: "right", render: (row) => <span className="font-mono">{fmt(row.levels.reduce((sum, level) => sum + level.available_units, 0))}</span> },
  ] : columns;
```

Change the `DataTable` prop `columns={columns}` to `columns={tableColumns}`.

Add directly above the `<section className="grid gap-4 sm:grid-cols-3" aria-label="Stock totals ...">`:

```tsx
        {warehouses.isError && <div className="rounded-2xl border border-line bg-surface shadow-sm"><ErrorState title="Warehouse totals could not be loaded" retryLabel="Retry warehouses" onRetry={() => void warehouses.refetch()} /></div>}
        {places.length >= 2 && <WarehouseCards rows={places} selected={location} onSelect={(next) => { setLocation(next); setOffset(0); }} />}
```

- [ ] **Step 6: Run the checks**

Run: `cd frontend && npx vitest run src/pages/Inventory.test.tsx src/components/inventory && npm run typecheck && npm run lint`
Expected: all pass, including every existing "stores" test, because `location_noun` falls back to `store` in those mocks.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/pages/Inventory.tsx frontend/src/pages/Inventory.test.tsx
git commit -m "feat(inventory): show stock by warehouse at a glance" -- frontend/src/pages/Inventory.tsx frontend/src/pages/Inventory.test.tsx
```

---

### Task 5: Three warehouses in the sample workspace

**Files:**
- Modify: `backend/app/scripts/seed_sample_workspace.py`
- Modify: `backend/tests/test_seed_sample_workspace.py`

**Interfaces:**
- Produces: `WAREHOUSES`, `split_stock(stock: int) -> list[int]`.

- [ ] **Step 1: Write the failing tests**

Add `split_stock, WAREHOUSES` to the import from `app.scripts.seed_sample_workspace`, add `from app.models.location import Location` and `from app.models.sales import HistoricalSale`, then append:

```python
@pytest.mark.parametrize("stock", [0, 1, 2, 9, 14, 100])
def test_split_stock_adds_back_up(stock):
    parts = split_stock(stock)
    assert len(parts) == len(WAREHOUSES)
    assert sum(parts) == stock
    assert min(parts) >= 0


async def test_seed_spreads_stock_and_sales_across_warehouses(app_role_db, make_tenant):
    tenant = await make_tenant()
    async with app_role_db.session(str(tenant)) as session:
        await seed(session, tenant, NOW)
        places = set((await session.execute(select(InventoryLevel.location))).scalars().all())
        sold_at = set((await session.execute(select(HistoricalSale.location).distinct())).scalars().all())
        ruhani_s = (await session.execute(
            select(func.sum(InventoryLevel.on_hand_units)).join(Sku, Sku.id == InventoryLevel.sku_id)
            .where(Sku.sku_code == "SKU-1042-BLACK-S")
        )).scalar_one()
        registered = set((await session.execute(select(Location.name))).scalars().all())
    names = {name for name, _ in WAREHOUSES}
    assert places == names
    assert sold_at == names
    assert ruhani_s == 14  # The demo's fixed stock figure stays the same in total.
    assert registered == names
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && uv run pytest tests/test_seed_sample_workspace.py -v`
Expected: FAIL with `ImportError: cannot import name 'split_stock'`

- [ ] **Step 3: Change the seed**

In `backend/app/scripts/seed_sample_workspace.py`:

Add the imports:

```python
from app.models.location import Location
from app.services.locations import sync_locations
```

Add below `TIER_UNITS`:

```python
# Fictional warehouses, with the share of sales and stock each one holds.
WAREHOUSES = (("Delhi Warehouse", 0.5), ("Mumbai Warehouse", 0.3), ("Bengaluru Warehouse", 0.2))
```

Add above `_clear`:

```python
def split_stock(stock: int) -> list[int]:
    """Whole units per warehouse. The first takes the rounding, so the total never changes."""
    rest = [int(stock * share) for _, share in WAREHOUSES[1:]]
    return [stock - sum(rest), *rest]
```

In `_clear`, add `Location` to the tuple, first:

```python
    for model in (Location, ProductionLock, ForecastRun, InventoryLevel, Sku, Product):
```

In `seed`, add below `rng = ...`:

```python
    # Separate from ``rng``, so the catalogue's stock and sales figures stay as they were.
    placement = random.Random(7)  # noqa: S311 -- repeatable sample figures, not security.
    names, shares = zip(*WAREHOUSES, strict=True)
```

Add `location=placement.choices(names, weights=shares)[0],` to the `HistoricalSale(...)` call.

Replace the `session.add(InventoryLevel(...))` block with:

```python
                inbound = rng.choice((0, 0, 0, 0, 12))
                for index, (place, units) in enumerate(zip(names, split_stock(stock), strict=True)):
                    session.add(
                        InventoryLevel(
                            tenant_id=tenant_id,
                            industry=industry,
                            sku_id=sku.id,
                            location=place,
                            on_hand_units=Decimal(units),
                            reserved_units=Decimal(0),
                            inbound_units=Decimal(inbound if index == 0 else 0),
                            as_of=now,
                            source="sample",
                        )
                    )
```

Replace the final `await session.flush()` of `seed` with:

```python
    await session.flush()
    await sync_locations(session, tenant_id)
```

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_seed_sample_workspace.py -v`
Expected: all pass. `SKU-1042-BLACK-M` stays at zero in every warehouse.

- [ ] **Step 5: Commit**

```bash
git add backend/app/scripts/seed_sample_workspace.py backend/tests/test_seed_sample_workspace.py
git commit -m "feat(sample): spread the sample workspace across three warehouses" -- backend/app/scripts/seed_sample_workspace.py backend/tests/test_seed_sample_workspace.py
```

- [ ] **Step 6: Stop and ask**

Do not run the reseed. It clears that workspace's production locks and shifts its forecast figures. Tell the user the code is ready and ask whether to run it. Reseed steps are in the `Replenishment matrix` memory.

---

### Task 6: Documentation and the end-to-end path

**Files:**
- Modify: `frontend/DESIGN.md`
- Modify: `frontend/e2e/planning-fixture.ts`
- Create: `frontend/e2e/sku-board.spec.ts`

- [ ] **Step 1: Update the design guide**

In `frontend/DESIGN.md`, add this paragraph at the end of `## Composition`:

```markdown
Forecasts and Hybrid Forecasts share one SKU board: a summary strip of what needs doing, then Good, Mid and Low sections of compact cards, ranked by 90-day sales speed (top 20%, next 50%, bottom 30%). A card holds the name, code, trend, a 52px chart, the advice and "Why this advice?". The working, warehouse split and full chart belong in the pop-up, never on the card. Group state is an icon and a word, never colour alone. Inside a group, SKUs that need action come first. Hybrid's adjustment applies equally to every SKU, so it appears once at the top of the page, never on a card. Sales Analytics and Inventory show warehouse views only when the source data names two or more warehouses, and use `locations.kind` to choose the word warehouse, store or location.
```

- [ ] **Step 2: Add the review fixtures**

In `frontend/e2e/planning-fixture.ts`, add above the `/forecasts/board` branch:

```ts
    else if (url.includes("/forecasts/board/skus/")) data = { title: "Why order 140 units?", sku_code: "REVIEW-001", product_name: "Review SKU 1", variant: null, group: "good", lead: "You'll run out in about 9 days, but new stock takes 14 days to arrive.", speed: "Sells about 50 a week, faster than 90% of your SKUs.", working: [{ label: "Expected sales in the next 42 days", units: 180 }, { label: "Stock you already have", units: -40 }, { label: "Order now", units: 140, total: true }], facts: ["Forecast data score is 71 out of 100"], readiness_reasons: [], warehouses: stores.map((name, i) => ({ name, available_units: 20, weekly_units: 10, cover_days: 14, status: i ? "low" : "healthy" })), other_actions: [], flags: [], decision_id: null, run_id: "synthetic-review" };
    else if (url.includes("/inventory/warehouses")) data = { warehouses: stores.map((name, i) => ({ code: name.toLowerCase(), name, raw_names: [name], kind: "unconfirmed", available_units: 300 - i * 100, inbound_units: 5, sku_count: 5, needs_stock: 2, overstocked: 1, unknown: i, as_of: "2026-10-26T00:00:00Z" })) };
```

- [ ] **Step 3: Write the end-to-end spec**

Create `frontend/e2e/sku-board.spec.ts`:

```ts
/** Synthetic review fixtures only: no workspace data is read or changed. */
import { expect, test } from "@playwright/test";

test("board, pop-up and warehouse views work together", async ({ page }) => {
  await page.goto("/e2e/review.html?screen=Forecasts&fixture=planning");
  await expect(page.getByRole("heading", { name: "Good", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mid", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Low", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Why this advice\?/ }).first().click();
  const dialog = page.getByRole("dialog", { name: "Why order 140 units?" });
  await expect(dialog.getByText("How we got to this number")).toBeVisible();
  await expect(dialog.getByRole("row", { name: /Hyderabad/ })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  await page.goto("/e2e/review.html?screen=SalesAnalytics&fixture=planning");
  const selector = page.getByRole("radiogroup", { name: "Show sales for" });
  await selector.getByRole("radio", { name: "Review North" }).click();
  await page.getByRole("button", { name: "Show SKUs sold at Review North" }).click();
  await expect(page.getByRole("table", { name: "SKUs sold at Review North" })).toContainText("Review linen shirt");

  await page.goto("/e2e/review.html?screen=Inventory&fixture=planning");
  await expect(page.getByRole("region", { name: "Stock by warehouse" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Warangal" })).toBeVisible();
});

test("the board fits a phone without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/e2e/review.html?screen=Forecasts&fixture=planning");
  await expect(page.getByRole("heading", { name: "Good", exact: true })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
```

- [ ] **Step 4: Run it**

Run: `cd frontend && npx playwright test e2e/sku-board.spec.ts e2e/premium-minimal.spec.ts`
Expected: all pass. See the `Backend tests need Docker` note about Playwright cold starts, and report the real output.

- [ ] **Step 5: Commit the new spec**

```bash
git add frontend/e2e/sku-board.spec.ts
git commit -m "test(board): cover the board and warehouse views end to end" -- frontend/e2e/sku-board.spec.ts
```

`DESIGN.md` and `planning-fixture.ts` stay uncommitted (Global Constraints).

---

### Task 7: Final verification

Use `superpowers:verification-before-completion`, then `superpowers:requesting-code-review`. Report what ran and what it said.

- [ ] **Step 1: Run every check**

Run: `cd backend && uv run pytest`
Run: `cd frontend && npm run typecheck && npm run lint && npm test`
Expected: all pass. Under parallel load `SmartImport` and `test_allocation` can fail spuriously, so rerun those alone before treating them as real. Report any other failure with its output.

- [ ] **Step 2: Walk the real pages**

In the Browser pane on `swecha-demo`:

- Inventory: the cards appear, their units add up to "Available units", and pressing a card filters the table.
- Forecasts, Hybrid and Sales Analytics each show the same warehouse names.
- A SKU's group on Forecasts matches its group in the Sales warehouse table.
- Checking at 390, 768, 1280 and 1536px, light and dark, shows no sideways scroll.
- The console has no errors.

Then open `sample-ethnicwear` before any reseed and confirm its single warehouse keeps today's Inventory and Sales layouts.

- [ ] **Step 3: Update project memory**

Update `C:\Users\admin\.claude\projects\C--Users-admin-Desktop-Prisma\memory\sku-performance-board.md` with what shipped, and any new gotcha found while building.

- [ ] **Step 4: Report**

List every commit, every file left uncommitted and why, the test output, and anything not verified. Ask the user whether to run the sample reseed if they have not answered yet.
