# SKU board plan 2: the Hybrid page

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the Hybrid page on the same board, so every SKU is reachable, a result survives reload, and the trend adjustment is shown honestly as one page-level message.

**Architecture:** A new route returns the latest completed hybrid run without its large `series` array. `forecast_board` gains a `source` of `baseline` or `hybrid`: the hybrid source swaps only the forecast lines on the cards. Advice always comes from the normal forecast.

**Tech Stack:** FastAPI, PostgreSQL JSONB, React 18, TanStack Query, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-02-sku-performance-board-and-warehouse-views-design.md`, section 7.

**Depends on:** `2026-11-02-sku-board-plan-1-forecast.md` must be finished first.

## Global Constraints

- Hybrid never changes advice, and never creates decisions or alerts. `latest_completed_run` must keep excluding scenario runs.
- `quantile_adjuster.py:73` multiplies every SKU by the same `1 + α·ts`, so the adjustment is a page-level message, never a line on each card.
- The "Unvalidated scenario" label stays visible.
- Fail honestly: no hybrid run means an empty state, never a substitute forecast.
- Icons come from `frontend/src/components/ui/icons.tsx` only.
- **Commits:** always `git commit -m "..." -- <paths>`. Never `git add -A`, `git commit -a`, stash or reset. `backups/backend.env.before-timeout` stays out of every commit.
- **Files that stay uncommitted:** `backend/app/schemas/trends.py` is not edited here. All files this plan edits are clean or new, except any Plan 1 listed.

---

### Task 1: Latest hybrid run route

**Files:**
- Modify: `backend/app/routers/hybrid_forecast.py`
- Test: `backend/tests/test_hybrid_latest.py`

**Interfaces:**
- Produces: `GET /forecast/hybrid/runs/latest` returning `{"run": null}` or `{"run": {"run_id", "horizon_weeks", "completed_at", "series_count", "result"}}`, where `result` is the stored payload without `series`.

- [ ] **Step 1: Write the failing test**

```python
import uuid
from datetime import UTC, datetime, timedelta

from app.models.trend import HybridForecastRun


def hybrid_run(tenant, *, status="completed", when=None, skus=("a", "b")):
    return HybridForecastRun(
        id=uuid.uuid4(), tenant_id=tenant, industry="fashion", horizon_weeks=8, status=status,
        completed_at=when or datetime.now(UTC),
        result={"industry": "fashion", "horizon_weeks": 8, "explanation": {"median_shift_pct": 0.04, "drivers": []},
                "series": [{"sku_id": sku, "ds": ["2026-11-02"], "p10": [8], "p50": [10], "p90": [12],
                            "baseline_p50": [9]} for sku in skus]},
    )


async def test_latest_returns_the_newest_completed_run_without_series(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        session.add(hybrid_run(tenant, when=now - timedelta(days=2), skus=("old",)))
        newest = hybrid_run(tenant, when=now)
        session.add(newest)
        session.add(hybrid_run(tenant, status="failed", when=now + timedelta(minutes=1)))
    response = await client.get("/api/v1/forecast/hybrid/runs/latest", headers=headers)
    assert response.status_code == 200, response.text
    run = response.json()["run"]
    assert run["run_id"] == str(newest.id)
    assert run["series_count"] == 2
    assert "series" not in run["result"]
    assert run["result"]["explanation"]["median_shift_pct"] == 0.04


async def test_latest_is_empty_without_a_run_and_isolated_by_tenant(client, signed_in_workspace, app_role_db):
    tenant, _ = await signed_in_workspace()
    _, other = await signed_in_workspace()
    async with app_role_db.session(str(tenant)) as session:
        session.add(hybrid_run(tenant))
    response = await client.get("/api/v1/forecast/hybrid/runs/latest", headers=other)
    assert response.json() == {"run": None}


async def test_a_real_run_id_still_reaches_the_poll_route(client, signed_in_workspace):
    _, headers = await signed_in_workspace()
    response = await client.get(f"/api/v1/forecast/hybrid/runs/{uuid.uuid4()}", headers=headers)
    assert response.status_code == 404
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_hybrid_latest.py -v`
Expected: FAIL with status 422, because `latest` is parsed as a UUID.

- [ ] **Step 3: Add the route above the poll route**

In `backend/app/routers/hybrid_forecast.py`, add `from typing import Any` and change the sqlalchemy import to `from sqlalchemy import select, text`. Insert this directly above `@router.get("/hybrid/runs/{run_id}", ...)`, because the order decides which route matches:

```python
@router.get("/hybrid/runs/latest")
async def latest_hybrid_run(request: Request, ctx: ActiveIndustry, tenant_id: TenantId) -> dict[str, Any]:
    """The newest completed run, without its series, so the page survives a reload."""
    async with request.app.state.db.session(str(tenant_id)) as session:
        row = (await session.execute(text("""
            SELECT id, horizon_weeks, completed_at, result - 'series' AS summary,
                   jsonb_array_length(COALESCE(result->'series', CAST('[]' AS jsonb))) AS series_count
            FROM hybrid_forecast_runs
            WHERE tenant_id=:t AND industry=CAST(:i AS industry_code)
              AND status='completed' AND result IS NOT NULL
            ORDER BY completed_at DESC NULLS LAST LIMIT 1
        """), {"t": tenant_id, "i": ctx.code})).first()
    if row is None:
        return {"run": None}
    return {"run": {"run_id": str(row.id), "horizon_weeks": row.horizon_weeks,
                    "completed_at": row.completed_at.isoformat() if row.completed_at else None,
                    "series_count": row.series_count, "result": row.summary}}
```

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run pytest tests/test_hybrid_latest.py tests/test_hybrid_scenario_contract.py -v`
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add backend/app/routers/hybrid_forecast.py backend/tests/test_hybrid_latest.py
git commit -m "feat(hybrid): return the latest completed run" -- backend/app/routers/hybrid_forecast.py backend/tests/test_hybrid_latest.py
```

---

### Task 2: Hybrid lines on the board

**Files:**
- Create: `backend/app/services/hybrid_board.py`
- Modify: `backend/app/services/forecast_board.py`
- Modify: `backend/app/services/forecast_board_why.py`
- Modify: `backend/app/routers/forecast_board.py`
- Test: `backend/tests/test_hybrid_board.py`

**Interfaces:**
- Consumes: `load_inputs`, `_cards`, `board`, `board_cards`, `why` from Plan 1.
- Produces: `latest_hybrid(session, tenant_id, industry: IndustryCode) -> HybridRun | None` with fields `id: uuid.UUID`, `completed_at: datetime | None`, `shift_pct: float`, `drivers: list[dict]`. `hybrid_weeks(session, tenant_id, run_id, ids, now) -> dict[uuid.UUID, list[dict]]`. Board functions gain `source: str = "baseline"`. The board response gains `hybrid: {"run_id", "completed_at", "shift_pct"} | None`. `why` gains `hybrid: {"shift_pct", "message", "drivers"} | None`.

- [ ] **Step 1: Write the failing test**

Create `backend/tests/test_hybrid_board.py`:

```python
import uuid
from datetime import UTC, datetime, timedelta

from board_fixtures import order, seed_board

from app.core.calendar import current_week_start
from app.models.enums import IndustryCode
from app.models.trend import HybridForecastRun
from app.services.decision_builder import latest_completed_run
from app.services.forecast_board import board, board_cards
from app.services.forecast_board_why import why


def scenario(tenant, ids, now):
    monday = current_week_start(now)
    weeks = [(monday + timedelta(weeks=w)).isoformat() for w in range(-1, 10)]
    return HybridForecastRun(
        id=uuid.uuid4(), tenant_id=tenant, industry="fashion", horizon_weeks=11, status="completed", completed_at=now,
        result={"explanation": {"median_shift_pct": 0.04, "drivers": [
                    {"source": "google_trends", "kind": "search_interest", "series_key": "google:kurta",
                     "contribution_pct": 0.04, "signal_score": 0.5}]},
                "series": [{"sku_id": str(sku), "ds": weeks, "p10": [100] * 11, "p50": [104] * 11, "p90": [120] * 11,
                            "baseline_p50": [100] * 11} for sku in ids]},
    )


async def test_hybrid_cards_use_hybrid_lines_but_baseline_advice(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(order(tenant, ids[0], run))
        session.add(scenario(tenant, ids, now))
        await session.flush()
        data = await board(session, tenant_id=tenant, industry="fashion", source="hybrid", now=now)
        baseline = await board(session, tenant_id=tenant, industry="fashion", now=now)
    card = data["groups"]["good"]["cards"][0]
    assert card["forecast"][0]["p50"] == 104
    assert card["forecast"][0]["week"] == current_week_start(now).isoformat()
    assert len(card["forecast"]) == 8
    assert card["advice"]["text"] == "Order 140 units this week"
    assert data["hybrid"]["shift_pct"] == 4.0
    assert baseline["groups"]["good"]["cards"][0]["forecast"][0]["p50"] == 10
    assert baseline["hybrid"] is None


async def test_no_hybrid_run_is_an_honest_empty_state(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
        data = await board(session, tenant_id=tenant, industry="fashion", source="hybrid", now=now)
    assert data["state"] == "no_hybrid_run"
    assert data["groups"] == {}


async def test_a_sku_missing_from_the_scenario_has_no_forecast_line(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now)
        session.add(scenario(tenant, ids[1:], now))
        await session.flush()
        page = await board_cards(session, tenant_id=tenant, industry="fashion", group="good", source="hybrid", now=now)
    assert {card["sku_code"]: bool(card["forecast"]) for card in page["cards"]} == {"BRD-000": False, "BRD-001": True}


async def test_why_says_the_change_applies_to_every_sku(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now)
        session.add(scenario(tenant, ids, now))
        await session.flush()
        data = await why(session, tenant_id=tenant, industry="fashion", sku_id=ids[0], source="hybrid", now=now)
        plain = await why(session, tenant_id=tenant, industry="fashion", sku_id=ids[0], now=now)
    assert data["hybrid"]["message"] == ("Trend signals moved every SKU by the same +4.0%. "
                                         "This has not been proven to improve accuracy.")
    assert data["hybrid"]["drivers"][0]["series_key"] == "google:kurta"
    assert plain["hybrid"] is None


async def test_scenario_runs_never_drive_decisions(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(scenario(tenant, ids, now))
        await session.flush()
        latest = await latest_completed_run(session, tenant, IndustryCode.fashion)
    assert latest.id == run
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_hybrid_board.py -v`
Expected: FAIL with `TypeError: board() got an unexpected keyword argument 'source'`

- [ ] **Step 3: Write `hybrid_board.py`**

```python
"""Reads a completed hybrid run for the board. Advice never comes from here."""
from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.calendar import current_week_start
from app.models.enums import IndustryCode


@dataclass(frozen=True, slots=True)
class HybridRun:
    id: uuid.UUID
    completed_at: datetime | None
    shift_pct: float
    drivers: list[dict]


async def latest_hybrid(session: AsyncSession, tenant_id: uuid.UUID, industry: IndustryCode) -> HybridRun | None:
    row = (await session.execute(text("""
        SELECT id, completed_at, result->'explanation' AS explanation
        FROM hybrid_forecast_runs
        WHERE tenant_id=:t AND industry=CAST(:i AS industry_code)
          AND status='completed' AND result IS NOT NULL
        ORDER BY completed_at DESC NULLS LAST LIMIT 1
    """), {"t": tenant_id, "i": str(industry)})).first()
    if row is None:
        return None
    explanation = row.explanation or {}
    return HybridRun(row.id, row.completed_at, round(float(explanation.get("median_shift_pct", 0)) * 100, 1),
                     list(explanation.get("drivers") or []))


async def hybrid_weeks(session: AsyncSession, tenant_id: uuid.UUID, run_id: uuid.UUID, ids: list[uuid.UUID], now: datetime,
                       limit: int = 8) -> dict[uuid.UUID, list[dict]]:
    """One page of SKUs from the stored run. Weeks already past are dropped."""
    if not ids:
        return {}
    rows = (await session.execute(text("""
        SELECT series FROM hybrid_forecast_runs r, jsonb_array_elements(r.result->'series') AS series
        WHERE r.id=:r AND r.tenant_id=:t AND series->>'sku_id' = ANY(CAST(:ids AS text[]))
    """), {"r": run_id, "t": tenant_id, "ids": [str(sku) for sku in ids]})).all()
    week = current_week_start(now).isoformat()
    out: dict[uuid.UUID, list[dict]] = {}
    for row in rows:
        item = row.series
        points = [{"week": ds[:10], "p10": float(p10), "p50": float(p50), "p90": float(p90)}
                  for ds, p10, p50, p90 in zip(item["ds"], item["p10"], item["p50"], item["p90"], strict=False)
                  if ds[:10] >= week]
        out[uuid.UUID(item["sku_id"])] = points[:limit]
    return out
```

- [ ] **Step 4: Add `source` to the board**

In `backend/app/services/forecast_board.py`:

Add the import:

```python
from app.services.hybrid_board import HybridRun, hybrid_weeks, latest_hybrid
```

Change the `_cards` signature and its forecast line:

```python
async def _cards(session: AsyncSession, inputs: BoardInputs, ids: list[str], *, tenant_id: uuid.UUID, industry: str,
                 now: datetime, hybrid: HybridRun | None = None) -> dict[str, dict]:
```

```python
    forecast = (await hybrid_weeks(session, tenant_id, hybrid.id, uuids, now, FORECAST_WEEKS) if hybrid
                else await forecast_weeks(session, tenant_id, inputs.run.id, uuids, now))
```

In `_empty`, add `"hybrid": None,` to the returned dict.

Change `board`:

```python
async def board(session: AsyncSession, *, tenant_id: uuid.UUID, industry: str, source: str = "baseline", search: str = "",
                needs: bool = False, filter_: str | None = None, now: datetime | None = None) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    inputs = await load_inputs(session, tenant_id=tenant_id, industry=industry, now=now)
    if inputs.run is None:
        return _empty("no_forecast", "Run a forecast to see how each SKU is doing.", inputs)
    hybrid = await latest_hybrid(session, tenant_id, IndustryCode(industry)) if source == "hybrid" else None
    if source == "hybrid" and hybrid is None:
        return _empty("no_hybrid_run", "Run a scenario to see trend signals on your SKUs.", inputs)
```

Then pass `hybrid=hybrid` to `_cards(...)`, and add this key to the returned dict:

```python
        "hybrid": None if hybrid is None else {
            "run_id": str(hybrid.id), "shift_pct": hybrid.shift_pct,
            "completed_at": hybrid.completed_at.isoformat() if hybrid.completed_at else None},
```

Change `board_cards` to take `source: str = "baseline"` after `group`, add the same `hybrid = ...` line after the `inputs.run is None` check, and pass `hybrid=hybrid` to `_cards`.

- [ ] **Step 5: Add `source` to `why`**

In `backend/app/services/forecast_board_why.py`, add:

```python
from app.services.hybrid_board import HybridRun, hybrid_weeks, latest_hybrid
```

Change the `why` signature to `..., sku_id: uuid.UUID, source: str = "baseline", now: datetime | None = None`. After `decision = primary(decisions)`, add:

```python
    hybrid = await latest_hybrid(session, tenant_id, IndustryCode(industry)) if source == "hybrid" else None
```

Add this key to the returned dict:

```python
        "hybrid": _hybrid_block(hybrid),
```

Add this function above `why`:

```python
def _hybrid_block(run: HybridRun | None) -> dict[str, Any] | None:
    if run is None:
        return None
    return {"shift_pct": run.shift_pct, "drivers": run.drivers,
            "message": f"Trend signals moved every SKU by the same {run.shift_pct:+.1f}%. "
                       "This has not been proven to improve accuracy."}
```

Remove `hybrid_weeks` from that import if ruff reports it unused.

- [ ] **Step 6: Add `source` to the routes**

In `backend/app/routers/forecast_board.py`:

Add `BoardSource = Literal["baseline", "hybrid"]`. Add `source: BoardSource = "baseline"` to `get_board`, `get_cards` and `get_why`, and pass `source=source` to `board`, `board_cards` and `why`. Add `"source": source` to the `params` in `get_board`.

Replace `_version` so a new scenario also changes the cache key:

```python
async def _version(request: Request, tenant_id, industry: str, source: str) -> str:
    """Changes when a forecast, scenario or decision refresh lands, so results show at once."""
    ind = IndustryCode(industry)
    async with request.app.state.db.session(str(tenant_id)) as session:
        run = await latest_completed_run(session, tenant_id, ind)
        hybrid = await latest_hybrid(session, tenant_id, ind) if source == "hybrid" else None
    base = f"{run.id}:{(run.metrics or {}).get('decisions_refreshed_at')}" if run else "none"
    return f"{base}:{hybrid.id if hybrid else ''}"
```

Add `from app.services.hybrid_board import latest_hybrid` and update the call to `await _version(request, tenant_id, ctx.code, source)`.

- [ ] **Step 7: Run the tests**

Run: `cd backend && uv run pytest tests/test_hybrid_board.py tests/test_forecast_board.py tests/test_forecast_board_why.py -v`
Expected: all pass

- [ ] **Step 8: Commit**

```bash
git add backend/app/services/hybrid_board.py backend/app/services/forecast_board.py backend/app/services/forecast_board_why.py backend/app/routers/forecast_board.py backend/tests/test_hybrid_board.py
git commit -m "feat(hybrid): show scenario lines on the SKU board" -- backend/app/services/hybrid_board.py backend/app/services/forecast_board.py backend/app/services/forecast_board_why.py backend/app/routers/forecast_board.py backend/tests/test_hybrid_board.py
```

---

### Task 3: Board and pop-up take a source

**Files:**
- Modify: `frontend/src/api/forecastBoard.ts`
- Modify: `frontend/src/api/hybridForecast.ts`
- Modify: `frontend/src/components/forecast-board/ForecastBoard.tsx`
- Modify: `frontend/src/components/forecast-board/WhyDialog.tsx`
- Modify: `frontend/src/components/charts/ForecastChangeExplanation.tsx`
- Test: `frontend/src/components/forecast-board/ForecastBoard.test.tsx`, `WhyDialog.test.tsx`

**Interfaces:**
- Consumes: Plan 1's `forecastBoardApi`, `ForecastBoard`, `WhyDialog`.
- Produces: `ForecastBoard({ source = "baseline" })`, `WhyDialog({ card, onClose, source = "baseline" })`, `hybridForecastApi.latest()`, types `BoardSource`, `HybridSummary`, `LatestHybridRun`, and exported `explanationDriverLabel` and `signedPoints`.

- [ ] **Step 1: Add the failing tests**

Add to `ForecastBoard.test.tsx`:

```tsx
it("asks for hybrid lines when given that source", async () => {
  api.get.mockResolvedValue(response());
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><ForecastBoard source="hybrid" /></MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: "Good" });
  expect(api.get).toHaveBeenLastCalledWith(expect.objectContaining({ source: "hybrid" }));
});

it("stays silent when a hybrid run has not happened yet, because the page explains it", async () => {
  api.get.mockResolvedValue(response({ state: "no_hybrid_run", groups: {} }));
  const { container } = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><ForecastBoard source="hybrid" /></MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(api.get).toHaveBeenCalled());
  await waitFor(() => expect(container).toBeEmptyDOMElement());
});
```

Add to `WhyDialog.test.tsx`:

```tsx
it("explains the trend change once for the whole run", async () => {
  api.why.mockResolvedValue({ ...why, hybrid: { shift_pct: 4, message: "Trend signals moved every SKU by the same +4.0%. This has not been proven to improve accuracy.",
    drivers: [{ source: "google_trends", kind: "search_interest", series_key: "google:kurta", contribution_pct: 0.04, signal_score: 0.5 }] } });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><WhyDialog card={card} onClose={() => {}} source="hybrid" /></MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByText(/moved every SKU by the same \+4.0%/)).toBeInTheDocument();
  expect(screen.getByText("Kurta search demand")).toBeInTheDocument();
  expect(api.why).toHaveBeenCalledWith("s1", "hybrid");
});
```

Also change the existing assertion in the first `WhyDialog` test to `expect(api.why).toHaveBeenCalledWith("s1", "baseline");`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd frontend && npx vitest run src/components/forecast-board`
Expected: FAIL on the new tests.

- [ ] **Step 3: Update the clients**

In `frontend/src/api/forecastBoard.ts`:

```ts
export type BoardSource = "baseline" | "hybrid";
```

Change `BoardResponse.state` to include `"no_hybrid_run"`. Add `hybrid: { run_id: string; shift_pct: number; completed_at: string | null } | null;` to `BoardResponse`. Add to `WhyResponse`:

```ts
  hybrid?: { shift_pct: number; message: string; drivers: ForecastExplanationDriver[] } | null;
```

with `import type { ForecastExplanationDriver } from "@/types/api";`. Add `source?: BoardSource` to `BoardParams`, and to `query`:

```ts
const query = ({ source, search, needsAction, filter }: BoardParams) => ({
  ...(source && source !== "baseline" ? { source } : {}),
  ...(search ? { search } : {}), ...(needsAction ? { needs_action: true } : {}), ...(filter ? { filter } : {}),
});
```

Replace `why`:

```ts
  why: (skuId: string, source: BoardSource = "baseline") =>
    apiClient.get<WhyResponse>(`/forecasts/board/skus/${skuId}/why`, { params: source === "baseline" ? {} : { source } }).then((r) => r.data),
```

In `frontend/src/api/hybridForecast.ts`, add the types and call:

```ts
import type { HybridForecast, HybridForecastRequest, HybridRunAccepted, HybridRunStatus } from "@/types/api";

/** The stored run without its series. The board loads SKU lines one page at a time. */
export type HybridSummary = Omit<HybridForecast, "series">;

export interface LatestHybridRun {
  run: { run_id: string; horizon_weeks: number; completed_at: string | null; series_count: number; result: HybridSummary } | null;
}
```

```ts
  /** The newest completed run, so a result survives a page reload. */
  latest: () => apiClient.get<LatestHybridRun>("/forecast/hybrid/runs/latest").then((r) => r.data),
```

- [ ] **Step 4: Update the board and dialog**

In `ForecastBoard.tsx`:

- Change the signature to `export function ForecastBoard({ source = "baseline" }: { source?: BoardSource })`, importing `BoardSource`.
- Change `const request: BoardParams = { source, search: term, needsAction, filter };`.
- Change `if (board.state === "no_forecast") return null;` to `if (board.state === "no_forecast" || board.state === "no_hybrid_run") return null;`.
- Change `<WhyDialog card={selected} onClose={() => setSelected(null)} />` to `<WhyDialog card={selected} source={source} onClose={() => setSelected(null)} />`.

In `ForecastChangeExplanation.tsx`, add `export` to `function explanationDriverLabel` and `function signedPoints`.

In `WhyDialog.tsx`:

- Import `{ explanationDriverLabel, signedPoints } from "@/components/charts/ForecastChangeExplanation"` and `BoardSource`.
- Change the signature to `WhyDialog({ card, onClose, source = "baseline" }: { card: BoardCard | null; onClose: () => void; source?: BoardSource })`.
- Change the query key to include `source`, and `queryFn: () => forecastBoardApi.why(card!.sku_id, source)`.
- In `Body`, add above the first `<details>`:

```tsx
    {data.hybrid && <>
      <Label>Trend signals</Label>
      <p>{data.hybrid.message}</p>
      {data.hybrid.drivers.length > 0 && <ul className="mt-1 space-y-0.5">{data.hybrid.drivers.map((driver) => <li key={`${driver.source}-${driver.series_key}`} className="flex justify-between gap-4">
        <span>{explanationDriverLabel(driver)}</span><span className="tabular-nums text-content">{signedPoints(driver.contribution_pct)}</span>
      </li>)}</ul>}
    </>}
```

- [ ] **Step 5: Run the tests**

Run: `cd frontend && npx vitest run src/components/forecast-board src/components/charts/ForecastChangeExplanation`
Expected: all pass

- [ ] **Step 6: Commit**

```bash
git add frontend/src/api/forecastBoard.ts frontend/src/api/hybridForecast.ts frontend/src/components/forecast-board/ForecastBoard.tsx frontend/src/components/forecast-board/ForecastBoard.test.tsx frontend/src/components/forecast-board/WhyDialog.tsx frontend/src/components/forecast-board/WhyDialog.test.tsx frontend/src/components/charts/ForecastChangeExplanation.tsx
git commit -m "feat(board): show trend signals on hybrid cards" -- frontend/src/api/forecastBoard.ts frontend/src/api/hybridForecast.ts frontend/src/components/forecast-board/ForecastBoard.tsx frontend/src/components/forecast-board/ForecastBoard.test.tsx frontend/src/components/forecast-board/WhyDialog.tsx frontend/src/components/forecast-board/WhyDialog.test.tsx frontend/src/components/charts/ForecastChangeExplanation.tsx
```

---

### Task 4: Rebuild the Hybrid page

**Files:**
- Modify: `frontend/src/pages/HybridForecasts.tsx`
- Modify: `frontend/src/pages/HybridForecasts.test.tsx`
- Delete only if unused: `frontend/src/components/charts/ScenarioBands.tsx`

**Interfaces:**
- Consumes: `hybridForecastApi.latest`, `HybridSummary`, `ForecastBoard({ source })`.

- [ ] **Step 1: Write the failing tests**

Replace the top of `frontend/src/pages/HybridForecasts.test.tsx` through the second test with:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ latest: vi.fn(), create: vi.fn(), get: vi.fn() }));
vi.mock("@/api/hybridForecast", () => ({ hybridForecastApi: api }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("@/hooks/useWebSocket", () => ({ useWebSocket: () => ({ subscribe: () => () => {} }) }));
vi.mock("@/components/forecast-board/ForecastBoard", () => ({
  ForecastBoard: ({ source }: { source: string }) => <div>Board for {source}</div>,
}));
import { HybridForecastsPage } from "./HybridForecasts";
import { SCENARIO_TOOLTIP_SERIES } from "@/components/charts/forecastChartData";

const summary = {
  industry: "fashion", horizon_weeks: 12, generated_at: "2026-11-02T00:00:00Z", validation_status: "unvalidated_scenario",
  trend: { industry: "fashion", score: 0.2, volatility: 0.1, sample_count: 12, by_kind: {}, drivers: [], horizon_days: 84, as_of: "2026-11-02T00:00:00Z" },
  explanation: { median_shift_pct: 0.04, band_change_pct: 0.1, baseline_band_mean: 1, adjusted_band_mean: 1.1, drivers: [] },
  scenarios: { base: { name: "base", label: "Base", horizon_total: 1200, weekly_path: [], narrative: "Steady", drivers: [] } },
  alerts_generated: 0, data_source: "chronos_zero_shot",
};
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><HybridForecastsPage /></MemoryRouter></QueryClientProvider>);

beforeEach(() => { vi.clearAllMocks(); api.latest.mockResolvedValue({ run: null }); });

it("labels hybrid output as scenario-only and disables operational alerts", async () => {
  renderPage();
  expect(screen.getByText(/Scenario only/)).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: /Generate shortage alerts/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Run scenario" })).toBeInTheDocument();
  expect(await screen.findByText("No hybrid projections yet")).toBeInTheDocument();
});

it("groups run controls in a labelled filter bar", () => {
  renderPage();
  const controls = screen.getByRole("group", { name: "Scenario run controls" });
  expect(within(controls).getByRole("spinbutton", { name: "Forecast horizon (weeks)" })).toHaveValue(12);
});

it("loads the saved run on open, so a result survives a reload", async () => {
  api.latest.mockResolvedValue({ run: { run_id: "h1", horizon_weeks: 12, completed_at: "2026-11-02T00:00:00Z", series_count: 40, result: summary } });
  renderPage();
  expect(await screen.findByText("Board for hybrid")).toBeInTheDocument();
  expect(screen.getByText(/Trend signals moved every SKU by the same \+4.0%/)).toBeInTheDocument();
  expect(screen.getByText("Unvalidated scenario")).toBeInTheDocument();
  expect(screen.getByText(/40 SKUs/)).toBeInTheDocument();
  expect(screen.queryByText("No hybrid projections yet")).not.toBeInTheDocument();
});

it("keeps the detail in a collapsed section", async () => {
  api.latest.mockResolvedValue({ run: { run_id: "h1", horizon_weeks: 12, completed_at: "2026-11-02T00:00:00Z", series_count: 40, result: summary } });
  renderPage();
  const details = (await screen.findByText("How trends changed this forecast")).closest("details") as HTMLDetailsElement;
  expect(details.open).toBe(false);
});

it("reports a failed load instead of claiming no run exists", async () => {
  api.latest.mockRejectedValue(new Error("offline"));
  renderPage();
  expect(await screen.findByRole("button", { name: "Retry scenario" })).toBeInTheDocument();
  expect(screen.queryByText("No hybrid projections yet")).not.toBeInTheDocument();
});
```

Keep the existing `scenario tooltip orders scenario, baseline, then the range` test at the bottom.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/pages/HybridForecasts.test.tsx`
Expected: FAIL. The page never calls `latest`.

- [ ] **Step 3: Change the page**

In `frontend/src/pages/HybridForecasts.tsx`:

1. Remove the imports for `ChartFrame`, `ChartLegend` and `ScenarioBands`. Keep the `HybridForecast` type, because `finishRun` still receives a full run. Add:

```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ForecastBoard } from "@/components/forecast-board/ForecastBoard";
import { ErrorState, LoadingState, UnavailableState } from "@/components/ui/StateViews";
import { fmtNumber } from "@/utils/format";
```

2. Delete `const [result, setResult] = useState<HybridForecast | null>(null);`, `const accent = ...` and `const visibleSeries = ...`. Add after the state declarations:

```tsx
  const client = useQueryClient();
  const saved = useQuery({ queryKey: ["hybrid-latest", industry], queryFn: () => hybridForecastApi.latest(), retry: false });
  const result = saved.data?.run?.result ?? null;
  const reload = () => Promise.all([
    client.invalidateQueries({ queryKey: ["hybrid-latest"] }),
    client.invalidateQueries({ queryKey: ["forecast-board"] }),
  ]);
```

3. In `start`'s `onSuccess`, remove `setResult(null);`.

4. In `finishRun`, replace `setResult(s.result);` with `void reload();`.

5. Replace everything from `{result && !busy && (<>` to the end of the `!result && !busy` block with:

```tsx
      {saved.isError && !busy && <ErrorState title="The saved scenario could not be loaded" retryLabel="Retry scenario" onRetry={() => void saved.refetch()} />}
      {saved.isLoading && <LoadingState variant="card" label="Loading saved scenario" />}

      {result && !busy && (<>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="flex flex-wrap items-center gap-2 text-sm text-content">
            <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-content-muted">Unvalidated scenario</span>
            Trend signals moved every SKU by the same {`${result.explanation.median_shift_pct >= 0 ? "+" : ""}${(result.explanation.median_shift_pct * 100).toFixed(1)}%`}.
          </p>
          <p className="mt-1 text-xs text-content-muted">Advice on these cards still comes from your normal forecast. Covers {fmtNumber(saved.data?.run?.series_count ?? 0)} SKUs over {saved.data?.run?.horizon_weeks} weeks.</p>
        </div>
        <details className="rounded-2xl border border-line bg-surface p-4">
          <summary className="focus-ring cursor-pointer rounded text-sm font-medium text-content">How trends changed this forecast</summary>
          <div className="mt-4 space-y-6">
            <ForecastChangeExplanation explanation={result.explanation} sampleCount={result.trend.sample_count} dataSource={result.data_source} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
              <TrendPanel score={result.trend} />
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3 lg:col-span-3">
                {(["pessimistic", "base", "optimistic"] as const).map((key) => {
                  const s = result.scenarios[key];
                  if (!s) return null;
                  const Icon = key === "pessimistic" ? TrendingDown : key === "optimistic" ? TrendingUp : Sparkles;
                  return <MetricTile key={key} label={s.label} provenance="forecast" icon={<Icon size={16} aria-hidden="true" />}
                    tone={key === "pessimistic" ? "warning" : key === "optimistic" ? "success" : "default"}
                    value={fmtCompact(Math.round(s.horizon_total))} unit="units"
                    hint={<><span className="block">Combined across SKUs · {result.horizon_weeks} weeks</span><span className="mt-2 block italic">“{s.narrative}”</span></>} />;
                })}
              </div>
            </div>
          </div>
        </details>
        <ForecastBoard source="hybrid" />
        {result.alerts_generated > 0 && (
          <div className="flex flex-col gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/5 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
            <p className="text-content"><strong className="font-medium">{result.alerts_generated} {result.alerts_generated === 1 ? "alert" : "alerts"} raised.</strong> Planners should check Shortage Alerts.</p>
            <Link to="/workspace/alerts" className="focus-ring inline-flex items-center gap-1.5 rounded text-sm font-medium text-accent">Open shortage alerts<ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
        )}
      </>)}

      {saved.isSuccess && !result && !busy && (
        <UnavailableState title="No hybrid projections yet"
          reason="Explore how assumed signal adjustments change the baseline: P10/P50/P90 bands, signal adjustment and scenario review. These scenarios have not demonstrated improved forecast accuracy." />
      )}
```

6. Replace `<ForecastExplainer />` near the top with a collapsed version:

```tsx
      <details className="rounded-2xl border border-line bg-surface p-4">
        <summary className="focus-ring cursor-pointer rounded text-sm font-medium text-content">How to read these forecasts</summary>
        <div className="mt-4"><ForecastExplainer /></div>
      </details>
```

- [ ] **Step 4: Remove `ScenarioBands` if it has no other use**

Run: `grep -rn "ScenarioBands" frontend/src --include=*.tsx --include=*.ts`

If only `ScenarioBands.tsx` itself matches, delete the file. `SCENARIO_TOOLTIP_SERIES` stays where it is only if something still imports it. If nothing but the test does, delete the export and that test too.

- [ ] **Step 5: Run the checks**

Run: `cd frontend && npx vitest run src/pages/HybridForecasts.test.tsx src/pages/HybridRoute.test.tsx && npm run typecheck && npm run lint`
Expected: all pass

- [ ] **Step 6: Commit**

```bash
git add frontend/src/pages/HybridForecasts.tsx frontend/src/pages/HybridForecasts.test.tsx
git commit -m "feat(hybrid): rebuild the page on the SKU board" -- frontend/src/pages/HybridForecasts.tsx frontend/src/pages/HybridForecasts.test.tsx
```

If Step 4 deleted files, add `frontend/src/components/charts/ScenarioBands.tsx` with `git rm` and include it in the same pathspec.

---

### Task 5: Verify in the browser

**Files:**
- Modify: `frontend/e2e/planning-fixture.ts` (stays uncommitted)

- [ ] **Step 1: Add the review fixture**

In `frontend/e2e/planning-fixture.ts`, add before the `/forecasts/board` branch:

```ts
    else if (url.includes("/forecast/hybrid/runs/latest")) data = { run: null };
```

- [ ] **Step 2: Run the hybrid review screen**

Run: `cd frontend && npx playwright test e2e/premium-minimal.spec.ts -g HybridForecasts`
Expected: pass. The memory notes say cold starts need a longer timeout; report the real output.

- [ ] **Step 3: Check the page with a real run**

In the Browser pane on `swecha-demo`, with the API, ML service and arq worker running, open `/workspace/forecasts/hybrid` and click "Run scenario". Confirm:

- The board appears with Good, Mid and Low when the run finishes.
- "See all" reaches every SKU.
- Reloading the page keeps the result.
- The top message and pop-up show the same percentage.
- Card advice matches the Forecast page exactly.

- [ ] **Step 4: Run the full suites**

Run: `cd backend && uv run pytest`
Run: `cd frontend && npm run typecheck && npm run lint && npm test`
Expected: all pass. Report any failure with its output.
