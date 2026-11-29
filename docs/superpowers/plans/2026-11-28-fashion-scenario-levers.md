# Fashion scenario levers on Hybrid forecasting (sub-project E) — Implementation Plan

> **For agentic workers:** if you can invoke skills, use `superpowers:executing-plans`
> (inline). Otherwise follow AGENTS.md §3 by hand and say so. Checkbox steps; every task is
> test-first. Start only after sub-project D is complete.

**Goal:** Scope a hybrid scenario to a category or style, add the planner's own labelled
assumptions (seasonal lift, markdown, promotion week) with instant effect, start at the workspace
horizon, and make "Refresh market interest" report what happened.

**Architecture:** Backend: a scopes endpoint and server-side scope resolution stored with the run.
Frontend: a pure assumptions module, an `AssumptionsPanel`, scope selects and horizon on the
Hybrid page, and outcome tracking on Trend Analysis.

**Tech stack:** FastAPI, pytest; React + TypeScript, TanStack Query, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-28-fashion-scenario-levers-design.md`.

## Global Constraints

- Worktree `C:\Users\admin\Desktop\Prisma\.claude\worktrees\fashion-journey`, branch
  `feat/fashion-client-journey`; never push; pathspec commits only; messages end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- No RLS bypass; icons only from `@/components/ui/icons`; fail honestly; copy is exact.
- E-D1 assumptions are browser-only and never feed decisions; markdown elasticity 1.2
  (`backend/app/services/scenario.py` `DEFAULT_PRICE_ELASTICITY = -1.2`); E-D2 every assumed
  number is labelled; E-D3 scope ≤ 200 active SKUs, resolved server-side.
- Backend `cd backend && uv run pytest <path> -q`; frontend `cd frontend && npx vitest run <path>`.

---

### Task 1: Scopes endpoint and server-side scope resolution

**Files:** Modify `backend/app/schemas/trends.py` (`HybridForecastRequest`),
`backend/app/routers/hybrid_forecast.py`; Test `backend/tests/test_hybrid_scope.py` (new).

**Interfaces:** `GET /api/v1/forecast/hybrid/scopes`; request fields `category`, `product_ids`,
server-set `scope_label`; `GET /api/v1/forecast/hybrid/runs/latest` → `run.scope: str`.

- [ ] **Step 1: Write the failing tests**

```python
"""Scenarios can be scoped to a category or styles (spec E-D3)."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text

import app.routers.hybrid_forecast as hybrid_router

pytestmark = pytest.mark.asyncio


async def _style(db, tenant, name, category, n):
    pid = uuid.uuid4()
    await db.execute(
        text("INSERT INTO products (id, tenant_id, industry, name, category) VALUES (:p, :t, 'fashion', :n, :c)"),
        {"p": pid, "t": tenant, "n": name, "c": category},
    )
    for i in range(n):
        await db.execute(
            text("INSERT INTO skus (id, tenant_id, product_id, industry, sku_code) VALUES (:s, :t, :p, 'fashion', :code)"),
            {"s": uuid.uuid4(), "t": tenant, "p": pid, "code": f"{name[:3].upper()}-{uuid.uuid4().hex[:6]}-{i}"},
        )
    return str(pid)


@pytest.fixture
def no_background_run(monkeypatch):
    async def _skip(**_kwargs):
        return None

    monkeypatch.setattr(hybrid_router, "execute_hybrid_run", _skip)


async def test_scopes_list_categories_and_styles(client, signed_in_workspace, db_session) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    await _style(db_session, tenant, "Anarkali", "Kurtas", 3)
    await _style(db_session, tenant, "Straight", "Kurtas", 2)
    await _style(db_session, tenant, "Palazzo", "Bottoms", 4)
    await db_session.commit()

    body = (await client.get("/api/v1/forecast/hybrid/scopes", headers=headers)).json()
    assert body["categories"] == [{"name": "Bottoms", "sku_count": 4}, {"name": "Kurtas", "sku_count": 5}]
    assert {s["name"]: s["sku_count"] for s in body["styles"]} == {"Anarkali": 3, "Straight": 2, "Palazzo": 4}


async def test_a_category_run_covers_exactly_its_skus(client, signed_in_workspace, db_session, no_background_run) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    await _style(db_session, tenant, "Anarkali", "Kurtas", 3)
    await _style(db_session, tenant, "Palazzo", "Bottoms", 4)
    await db_session.commit()

    r = await client.post("/api/v1/forecast/hybrid/runs", json={"category": "kurtas", "horizon_weeks": 12}, headers=headers)
    assert r.status_code == 202, r.text
    params = await db_session.scalar(
        text("SELECT request_params FROM hybrid_forecast_runs WHERE id = :r"), {"r": r.json()["run_id"]}
    )
    if isinstance(params, str):
        import json
        params = json.loads(params)
    assert len(params["sku_ids"]) == 3
    assert params["scope_label"] == "Kurtas · 3 SKUs"


async def test_styles_and_their_label(client, signed_in_workspace, db_session, no_background_run) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    a = await _style(db_session, tenant, "Anarkali", "Kurtas", 3)
    b = await _style(db_session, tenant, "Straight", "Kurtas", 2)
    await db_session.commit()
    r = await client.post("/api/v1/forecast/hybrid/runs", json={"product_ids": [a, b]}, headers=headers)
    assert r.status_code == 202, r.text
    params = await db_session.scalar(text("SELECT request_params->>'scope_label' FROM hybrid_forecast_runs WHERE id = :r"), {"r": r.json()["run_id"]})
    assert params == "2 styles · 5 SKUs"


async def test_an_empty_or_oversized_group_is_refused(client, signed_in_workspace, db_session, no_background_run) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    await _style(db_session, tenant, "Mega", "Sarees", 201)
    await db_session.commit()
    empty = await client.post("/api/v1/forecast/hybrid/runs", json={"category": "Jackets"}, headers=headers)
    big = await client.post("/api/v1/forecast/hybrid/runs", json={"category": "Sarees"}, headers=headers)
    assert (empty.status_code, empty.json()["detail"]) == (422, "No active SKUs in this group.")
    assert big.status_code == 422
    assert big.json()["detail"] == "This group has 201 SKUs; scenarios run up to 200 at a time. Pick a smaller group."
```

- [ ] **Step 2: Run** — FAIL (404 on scopes; category ignored).
- [ ] **Step 3: Implement.**

In `HybridForecastRequest` add:

```python
    # Scope by category and/or styles (products); the router turns these into
    # sku_ids and sets scope_label. A client-sent scope_label is replaced.
    category: str | None = Field(default=None, max_length=100)
    product_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    scope_label: str | None = Field(default=None, max_length=200)
```

In `backend/app/routers/hybrid_forecast.py` (imports: `func, select` from sqlalchemy,
`HTTPException` from fastapi, `Product, Sku` from `app.models.product`):

```python
MAX_SCENARIO_SKUS = 200
UNCATEGORISED = "Uncategorised"


def _active_skus(tenant_id: uuid.UUID, industry: IndustryCode):
    return (
        select(Sku.id, Product.id.label("product_id"), func.coalesce(Product.category, UNCATEGORISED).label("category"))
        .join(Product, Product.id == Sku.product_id)
        .where(Sku.tenant_id == tenant_id, Product.tenant_id == tenant_id,
               Sku.industry == industry, Sku.is_active.is_(True))
    )


async def _resolve_scope(db, tenant_id: uuid.UUID, industry: IndustryCode, body: HybridForecastRequest) -> HybridForecastRequest:
    if not body.category and not body.product_ids:
        label = f"{len(body.sku_ids)} SKUs" if body.sku_ids else "All products"
        return body.model_copy(update={"scope_label": label})
    query = _active_skus(tenant_id, industry)
    if body.category:
        query = query.where(func.lower(func.coalesce(Product.category, UNCATEGORISED)) == body.category.strip().lower())
    if body.product_ids:
        query = query.where(Product.id.in_(body.product_ids))
    async with db.session(str(tenant_id)) as session:
        rows = (await session.execute(query)).all()
    if not rows:
        raise HTTPException(status_code=422, detail="No active SKUs in this group.")
    if len(rows) > MAX_SCENARIO_SKUS:
        raise HTTPException(
            status_code=422,
            detail=f"This group has {len(rows)} SKUs; scenarios run up to {MAX_SCENARIO_SKUS} at a time. Pick a smaller group.",
        )
    styles = len({r.product_id for r in rows})
    parts = []
    if body.category:
        parts.append(rows[0].category)
    if body.product_ids:
        parts.append(f"{styles} style{'s' if styles != 1 else ''}")
    parts.append(f"{len(rows)} SKUs")
    return body.model_copy(update={"sku_ids": [r.id for r in rows], "scope_label": " · ".join(parts)})


@router.get("/hybrid/scopes")
async def hybrid_scopes(request: Request, ctx: ActiveIndustry, tenant_id: TenantId) -> dict[str, Any]:
    """Categories and styles a scenario can be limited to, with their active SKU counts."""
    industry = IndustryCode(ctx.code)
    base = _active_skus(tenant_id, industry).subquery()
    async with request.app.state.db.session(str(tenant_id)) as session:
        rows = (await session.execute(
            select(Product.id, Product.name, base.c.category, func.count(base.c.id))
            .join(base, base.c.product_id == Product.id)
            .group_by(Product.id, Product.name, base.c.category)
            .order_by(base.c.category, Product.name)
        )).all()
    categories: dict[str, int] = {}
    for _pid, _name, category, count in rows:
        categories[category] = categories.get(category, 0) + int(count)
    return {
        "categories": [{"name": name, "sku_count": n} for name, n in sorted(categories.items())],
        "styles": [{"id": str(pid), "name": name, "category": category, "sku_count": int(count)}
                   for pid, name, category, count in rows[:500]],
    }
```

In `create_hybrid_run`, after `_apply_effective_horizon(...)`, add
`body = await _resolve_scope(db, tenant_id, industry, body)`. In `latest_hybrid_run`, add
`request_params->>'scope_label' AS scope_label` to the SELECT and
`"scope": row.scope_label or "All products"` to the returned run dict.

- [ ] **Step 4: Run** the new tests and `tests/test_hybrid*.py` — pass.
- [ ] **Step 5: Commit**

```bash
git add -- backend/tests/test_hybrid_scope.py
git commit -m "feat(hybrid): scope a scenario to a category or styles, resolved server-side

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/schemas/trends.py backend/app/routers/hybrid_forecast.py backend/tests/test_hybrid_scope.py
```

---

### Task 2: The assumptions arithmetic

**Files:** Create `frontend/src/utils/scenarioAssumptions.ts` (+ `.test.ts`).

**Interfaces:**
`Assumptions { seasonal: { pct; fromWeek; toWeek }; markdown: { pct; fromWeek }; promo: { pct; week } }`,
`NO_ASSUMPTIONS`, `ASSUMED_MARKDOWN_ELASTICITY = 1.2`, `LIMITS`, `weekFactor(a, week)`,
`hasAssumptions(a)`, `applyAssumptions(path: number[], a) -> { adjusted: number[]; total: number; changePct: number; active: boolean }`.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from "vitest";
import { applyAssumptions, ASSUMED_MARKDOWN_ELASTICITY, NO_ASSUMPTIONS, weekFactor } from "./scenarioAssumptions";

const path = [10, 10, 10, 10];

describe("applyAssumptions", () => {
  it("leaves the scenario alone when nothing is assumed", () => {
    expect(applyAssumptions(path, NO_ASSUMPTIONS)).toEqual({ adjusted: path, total: 40, changePct: 0, active: false });
  });

  it("lifts only the chosen weeks for a seasonal assumption", () => {
    const r = applyAssumptions(path, { ...NO_ASSUMPTIONS, seasonal: { pct: 20, fromWeek: 2, toWeek: 3 } });
    expect(r.adjusted).toEqual([10, 12, 12, 10]);
    expect(r.total).toBe(44);
    expect(r.changePct).toBeCloseTo(0.1);
  });

  it("turns a markdown into extra units with the assumed elasticity", () => {
    expect(ASSUMED_MARKDOWN_ELASTICITY).toBe(1.2);
    const r = applyAssumptions(path, { ...NO_ASSUMPTIONS, markdown: { pct: 10, fromWeek: 3 } });
    expect(r.adjusted.map((v) => Math.round(v * 100) / 100)).toEqual([10, 10, 11.2, 11.2]);
  });

  it("multiplies levers that overlap", () => {
    const a = { seasonal: { pct: 50, fromWeek: 1, toWeek: 1 }, markdown: { pct: 0, fromWeek: 1 }, promo: { pct: 100, week: 1 } };
    expect(weekFactor(a, 1)).toBe(3);
  });

  it("never goes below zero units", () => {
    expect(weekFactor({ ...NO_ASSUMPTIONS, seasonal: { pct: -150, fromWeek: 1, toWeek: 4 } }, 2)).toBe(0);
  });
});
```

- [ ] **Step 2: Run** — cannot resolve module.
- [ ] **Step 3: Implement**

```ts
/**
 * The planner's own assumptions on top of a hybrid scenario (spec E-D1).
 * Browser-only arithmetic on weekly units; never sent to the server and never
 * used by decisions. Every number it produces is labelled as an assumption.
 */

/** Units rise 1.2 % per 1 % off — the simulator's DEFAULT_PRICE_ELASTICITY (−1.2). */
export const ASSUMED_MARKDOWN_ELASTICITY = 1.2;

export interface Assumptions {
  seasonal: { pct: number; fromWeek: number; toWeek: number };
  markdown: { pct: number; fromWeek: number };
  promo: { pct: number; week: number };
}

export const NO_ASSUMPTIONS: Assumptions = {
  seasonal: { pct: 0, fromWeek: 1, toWeek: 1 },
  markdown: { pct: 0, fromWeek: 1 },
  promo: { pct: 0, week: 1 },
};

export const LIMITS = { seasonal: [-90, 200], markdown: [0, 70], promo: [0, 300] } as const;

export const hasAssumptions = (a: Assumptions) => a.seasonal.pct !== 0 || a.markdown.pct !== 0 || a.promo.pct !== 0;

export function weekFactor(a: Assumptions, week: number): number {
  const seasonal = week >= a.seasonal.fromWeek && week <= a.seasonal.toWeek ? 1 + a.seasonal.pct / 100 : 1;
  const markdown = week >= a.markdown.fromWeek ? 1 + (a.markdown.pct / 100) * ASSUMED_MARKDOWN_ELASTICITY : 1;
  const promo = week === a.promo.week ? 1 + a.promo.pct / 100 : 1;
  return Math.max(0, seasonal * markdown * promo);
}

export function applyAssumptions(path: number[], a: Assumptions) {
  const adjusted = path.map((units, i) => units * weekFactor(a, i + 1));
  const base = path.reduce((sum, v) => sum + v, 0);
  const total = adjusted.reduce((sum, v) => sum + v, 0);
  return { adjusted, total, changePct: base > 0 ? (total - base) / base : 0, active: hasAssumptions(a) };
}
```

- [ ] **Step 4: Run** — pass. **Step 5: Commit**

```bash
git add -- frontend/src/utils/scenarioAssumptions.ts frontend/src/utils/scenarioAssumptions.test.ts
git commit -m "feat(hybrid-ui): arithmetic for the planner's own scenario assumptions

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/utils/scenarioAssumptions.ts frontend/src/utils/scenarioAssumptions.test.ts
```

---

### Task 3: The "Your assumptions" panel

**Files:** Create `frontend/src/pages/hybrid/AssumptionsPanel.tsx` (+ `.test.tsx`);
Modify `frontend/src/pages/HybridForecasts.tsx`.

**Interfaces:** `<AssumptionsPanel basePath={number[]} horizonWeeks={number} industry={IndustryCode} />`
(owns its state and localStorage key `sanket.hybrid.assumptions.${industry}`).

- [ ] **Step 1: Write the failing test**

```tsx
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it } from "vitest";
import { AssumptionsPanel } from "./AssumptionsPanel";

// Number fields clamp on every keystroke, so set whole values directly.
const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => window.localStorage.clear());

const renderPanel = () => render(<AssumptionsPanel basePath={[100, 100, 100, 100]} horizonWeeks={4} industry="fashion" />);

it("starts empty and says so", () => {
  renderPanel();
  expect(screen.getByText("No assumptions yet. Add what you know about the season, markdowns or promotions.")).toBeInTheDocument();
  expect(screen.getByText("Your assumption · not validated")).toBeInTheDocument();
});

it("shows the effect of a seasonal lift at once and remembers it", () => {
  const view = renderPanel();
  set("Seasonal lift (%)", "20");
  set("Seasonal lift to week", "2");
  expect(screen.getByText("With your assumptions: 440 units (+10.0% vs the base scenario)")).toBeInTheDocument();
  view.unmount();
  renderPanel();
  expect(screen.getByText("With your assumptions: 440 units (+10.0% vs the base scenario)")).toBeInTheDocument();
});

it("explains the markdown rule and that revenue is not shown", () => {
  renderPanel();
  expect(screen.getByText(/each 1% off is assumed to sell 1.2% more units/i)).toBeInTheDocument();
  expect(screen.getByText("Markdowns lower the price per unit; revenue is not shown here.")).toBeInTheDocument();
});

it("resets everything", async () => {
  const user = userEvent.setup();
  renderPanel();
  set("Promotion lift (%)", "50");
  await user.click(screen.getByRole("button", { name: "Reset assumptions" }));
  expect(screen.getByText("No assumptions yet. Add what you know about the season, markdowns or promotions.")).toBeInTheDocument();
});
```

- [ ] **Step 2: Run** — cannot resolve module.
- [ ] **Step 3: Implement** `AssumptionsPanel.tsx`:

```tsx
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { IndustryCode } from "@/types/api";
import { fmtNumber } from "@/utils/format";
import { applyAssumptions, ASSUMED_MARKDOWN_ELASTICITY, LIMITS, NO_ASSUMPTIONS, type Assumptions } from "@/utils/scenarioAssumptions";

const SEASON_HINT: Partial<Record<IndustryCode, string>> = { fashion: "e.g. Diwali or wedding season" };
const keyFor = (industry: IndustryCode) => `sanket.hybrid.assumptions.${industry}`;

function load(industry: IndustryCode): Assumptions {
  try {
    const raw = window.localStorage.getItem(keyFor(industry));
    return raw ? { ...NO_ASSUMPTIONS, ...(JSON.parse(raw) as Assumptions) } : NO_ASSUMPTIONS;
  } catch {
    return NO_ASSUMPTIONS;
  }
}

const clamp = (v: number, [lo, hi]: readonly [number, number]) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0);

/** The planner's own levers on top of the signal scenario. Browser-only; always labelled. */
export function AssumptionsPanel({ basePath, horizonWeeks, industry }: { basePath: number[]; horizonWeeks: number; industry: IndustryCode }) {
  const [a, setA] = useState<Assumptions>(() => load(industry));
  useEffect(() => {
    try { window.localStorage.setItem(keyFor(industry), JSON.stringify(a)); } catch { /* storage off: not remembered */ }
  }, [a, industry]);
  const week = (v: string) => clamp(Number(v), [1, horizonWeeks]);
  const result = applyAssumptions(basePath, a);
  const changed = result.adjusted.map((v, i) => ({ week: i + 1, base: basePath[i], with: v })).filter((r) => Math.abs(r.with - r.base) > 1e-9);

  return (
    <section aria-label="Your assumptions" className="space-y-4 rounded-2xl p-5 surface-glass">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="t-card">Your assumptions</h3>
        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:text-amber-200">Your assumption · not validated</span>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="space-y-2">
          <Input label="Seasonal lift (%)" hint={SEASON_HINT[industry]} type="number" min={LIMITS.seasonal[0]} max={LIMITS.seasonal[1]} value={a.seasonal.pct}
            onChange={(e) => setA({ ...a, seasonal: { ...a.seasonal, pct: clamp(Number(e.target.value), LIMITS.seasonal) } })} />
          <div className="grid grid-cols-2 gap-2">
            <Input label="Seasonal lift from week" type="number" min={1} max={horizonWeeks} value={a.seasonal.fromWeek} onChange={(e) => setA({ ...a, seasonal: { ...a.seasonal, fromWeek: week(e.target.value) } })} />
            <Input label="Seasonal lift to week" type="number" min={1} max={horizonWeeks} value={a.seasonal.toWeek} onChange={(e) => setA({ ...a, seasonal: { ...a.seasonal, toWeek: week(e.target.value) } })} />
          </div>
        </div>
        <div className="space-y-2">
          <Input label="Markdown (% off)" hint={`Each 1% off is assumed to sell ${ASSUMED_MARKDOWN_ELASTICITY}% more units.`} type="number" min={LIMITS.markdown[0]} max={LIMITS.markdown[1]} value={a.markdown.pct}
            onChange={(e) => setA({ ...a, markdown: { ...a.markdown, pct: clamp(Number(e.target.value), LIMITS.markdown) } })} />
          <Input label="Markdown from week" type="number" min={1} max={horizonWeeks} value={a.markdown.fromWeek} onChange={(e) => setA({ ...a, markdown: { ...a.markdown, fromWeek: week(e.target.value) } })} />
        </div>
        <div className="space-y-2">
          <Input label="Promotion lift (%)" type="number" min={LIMITS.promo[0]} max={LIMITS.promo[1]} value={a.promo.pct}
            onChange={(e) => setA({ ...a, promo: { ...a.promo, pct: clamp(Number(e.target.value), LIMITS.promo) } })} />
          <Input label="Promotion week" type="number" min={1} max={horizonWeeks} value={a.promo.week} onChange={(e) => setA({ ...a, promo: { ...a.promo, week: week(e.target.value) } })} />
        </div>
      </div>
      {result.active ? (
        <>
          <p className="text-sm font-medium text-content">
            With your assumptions: {fmtNumber(Math.round(result.total))} units ({result.changePct >= 0 ? "+" : ""}{(result.changePct * 100).toFixed(1)}% vs the base scenario)
          </p>
          <table className="w-full max-w-md text-left text-xs">
            <thead><tr className="text-content-subtle"><th className="py-1">Week</th><th>Base</th><th>With your assumptions</th></tr></thead>
            <tbody>{changed.map((r) => <tr key={r.week}><td className="py-1">{r.week}</td><td>{fmtNumber(Math.round(r.base))}</td><td>{fmtNumber(Math.round(r.with))}</td></tr>)}</tbody>
          </table>
        </>
      ) : (
        <p className="text-sm text-content-subtle">No assumptions yet. Add what you know about the season, markdowns or promotions.</p>
      )}
      <p className="text-xs text-content-subtle">Markdowns lower the price per unit; revenue is not shown here.</p>
      <Button size="sm" variant="secondary" onClick={() => setA(NO_ASSUMPTIONS)}>Reset assumptions</Button>
    </section>
  );
}
```

The test regex `/each 1% off is assumed to sell 1.2% more units/i` matches the markdown hint.
In `HybridForecasts.tsx`, inside the `showResult` block between step 2 and step 3, add
`<StepSection step={3} title="Your assumptions"><AssumptionsPanel basePath={base?.weekly_path ?? []} horizonWeeks={result.horizon_weeks} industry={industry} /></StepSection>`
and renumber "Product by product" to 4 and "Settings and fine print" to `showResult ? 5 : 2`.

- [ ] **Step 4: Run** the panel test and `src/pages/HybridForecasts.test.tsx` — pass (update any
  assertion on step numbers).
- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/pages/hybrid/AssumptionsPanel.tsx frontend/src/pages/hybrid/AssumptionsPanel.test.tsx
git commit -m "feat(hybrid-ui): your own labelled assumptions on top of the signal scenario

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/pages/hybrid/AssumptionsPanel.tsx frontend/src/pages/hybrid/AssumptionsPanel.test.tsx frontend/src/pages/HybridForecasts.tsx
```

---

### Task 4: Scope selects and the workspace horizon on the Hybrid page

**Files:** Modify `frontend/src/types/api.ts` (`HybridForecastRequest`), `frontend/src/api/hybridForecast.ts`
(`scopes`, `LatestHybridRun.run.scope`), `frontend/src/pages/HybridForecasts.tsx`;
Test `frontend/src/pages/HybridForecasts.test.tsx`.

- [ ] **Step 1: Write the failing tests.** In `HybridForecasts.test.tsx`: add `scopes: vi.fn()` to
  the hoisted `api`, add
  `vi.mock("@/api/industry", () => ({ industryApi: { profile: vi.fn().mockResolvedValue({ effective_horizon: 26 }) } }));`,
  in `beforeEach` add
  `api.scopes.mockResolvedValue({ categories: [{ name: "Kurtas", sku_count: 5 }], styles: [{ id: "p1", name: "Anarkali", category: "Kurtas", sku_count: 3 }] });`,
  change the expected horizon `12` → `26` (line asserting the spinbutton value, and the
  `create` body), and append:

```tsx
it("runs a scenario for one category or style", async () => {
  api.create.mockResolvedValue({ run_id: "r2", status: "pending" });
  const user = userEvent.setup();
  renderPage();
  const controls = screen.getByRole("group", { name: "Scenario run controls" });
  await user.selectOptions(await within(controls).findByLabelText("Category"), "Kurtas");
  await user.selectOptions(within(controls).getByLabelText("Style"), "p1");
  await user.click(screen.getByRole("button", { name: "Run scenario" }));
  await waitFor(() => expect(api.create).toHaveBeenCalledWith({ horizon_weeks: 26, include_alerts: false, category: "Kurtas", product_ids: ["p1"] }));
});

it("names the scope of the saved scenario", async () => {
  api.latest.mockResolvedValue({ run: { ...savedRun.run, scope: "Kurtas · 5 SKUs" } });
  renderPage();
  expect(await screen.findByText(/Kurtas · 5 SKUs/)).toBeInTheDocument();
});
```

  (import `userEvent` if the file does not; open the "Scenario setup" disclosure first if its
  content is not rendered while closed — click `screen.getByRole("button", { name: /Scenario setup/ })`.)

- [ ] **Step 2: Run** — FAIL (no Category/Style, horizon 12, no scope).
- [ ] **Step 3: Implement.**
  - `types/api.ts` `HybridForecastRequest`: add `category?: string; product_ids?: string[];`.
  - `api/hybridForecast.ts`: add `scope?: string` to `LatestHybridRun["run"]`, and
    `scopes: () => apiClient.get<{ categories: { name: string; sku_count: number }[]; styles: { id: string; name: string; category: string; sku_count: number }[] }>("/forecast/hybrid/scopes").then((r) => r.data),`.
  - `HybridForecasts.tsx`:
    ```tsx
    const profile = useQuery({ queryKey: ["industry", "profile"], queryFn: industryApi.profile, staleTime: 5 * 60_000 });
    const [horizonInput, setHorizon] = useState<number | null>(null);
    const horizon = horizonInput ?? profile.data?.effective_horizon ?? 12;
    const scopes = useQuery({ queryKey: ["hybrid-scopes", industry], queryFn: hybridForecastApi.scopes, staleTime: 60_000 });
    const [category, setCategory] = useState("");
    const [styleId, setStyleId] = useState("");
    const styleOptions = (scopes.data?.styles ?? []).filter((s) => !category || s.category === category);
    ```
    replace the `useState(12)` horizon line; in `start.mutationFn` send
    `{ horizon_weeks: horizon, include_alerts: false, ...(category ? { category } : {}), ...(styleId ? { product_ids: [styleId] } : {}) }`;
    on `start` error keep the toast (the API's 422 detail is the message). In the
    "Scenario run controls" filters add:
    ```tsx
    <div className="w-48"><Select label="Category" value={category} onChange={(e) => { setCategory(e.target.value); setStyleId(""); }}
      options={[{ value: "", label: scopes.isError ? "Couldn't load categories" : "All categories" }, ...(scopes.data?.categories ?? []).map((c) => ({ value: c.name, label: `${c.name} (${c.sku_count})` }))]} /></div>
    <div className="w-48"><Select label="Style" value={styleId} onChange={(e) => setStyleId(e.target.value)}
      options={[{ value: "", label: "All styles" }, ...styleOptions.map((s) => ({ value: s.id, label: `${s.name} (${s.sku_count})` }))]} /></div>
    ```
    and append `· ${run.scope ?? "All products"}` to the hero `meta` string. Import `Select`
    and `industryApi`.
- [ ] **Step 4: Run** `npx vitest run src/pages/HybridForecasts.test.tsx`, typecheck — pass.
- [ ] **Step 5: Commit**

```bash
git commit -m "feat(hybrid-ui): scope scenarios to a category or style; start at the workspace horizon

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/types/api.ts frontend/src/api/hybridForecast.ts frontend/src/pages/HybridForecasts.tsx frontend/src/pages/HybridForecasts.test.tsx
```

---

### Task 5: "Refresh market interest" reports what happened

**Files:** Modify `frontend/src/pages/TrendAnalysis.tsx`; Test `frontend/src/pages/CompanyTrends.test.tsx`.

- [ ] **Step 1: Write the failing tests.** In `CompanyTrends.test.tsx` change the hoisted auth to
  `const auth = vi.hoisted(() => ({ tenantId: "tenant-1", role: "owner" as string }));` and append:

```tsx
  it("says when new market interest arrived", async () => {
    api.company.mockResolvedValueOnce(result()).mockResolvedValue({ ...result(), external: { ...result().external, as_of: "2026-10-27T09:30:00Z" } });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Refresh market interest" }));
    expect(await screen.findByText(/Market interest updated/)).toBeInTheDocument();
  });

  it("shows when the evidence was last updated", async () => {
    renderPage();
    expect(await screen.findByText("Last updated 26 Oct 2026")).toBeInTheDocument();
  });

  it("tells a viewer who can refresh", async () => {
    auth.role = "viewer";
    renderPage();
    expect(await screen.findByRole("button", { name: "Refresh market interest" })).toBeDisabled();
    expect(screen.getByText("Owners and admins can refresh market interest.")).toBeInTheDocument();
    auth.role = "owner";
  });
```

  (If these tests sit inside a `describe` with a `beforeEach`, add them there.)

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** in `TrendAnalysis.tsx`:
  1. `ExternalInterest` gains props `canRefresh: boolean` and shows, next to the button,
     `<p className="mt-2 text-xs text-content-subtle">{data.external.as_of ? \`Last updated ${dateLabel(data.external.as_of)}\` : "Not refreshed yet"}</p>`;
     the button gets `disabled={!canRefresh}`; when `!canRefresh` render
     `<p className="mt-2 text-xs text-content-subtle">Owners and admins can refresh market interest.</p>`.
  2. In `CompanyTrendWorkspace`: `const role = useAuthStore((s) => s.role); const canRefresh = role === "owner" || role === "admin";`;
     `const asOfRef = useRef<string | null>(null);` and `const [waitingFrom, setWaitingFrom] = useState<string | null | undefined>(undefined);`.
     After the `company` query: `asOfRef.current = company.data?.external.as_of ?? null;`.
  3. In `refreshMarket.onSuccess`, for non-skipped results also call `setWaitingFrom(asOfRef.current)`.
  4. Change the polling timeout to 120_000 ms, and add:
     ```tsx
     useEffect(() => {
       if (waitingFrom === undefined) return;
       const now = company.data?.external.as_of ?? null;
       if (now && now !== waitingFrom) {
         setWaitingFrom(undefined);
         setPolling(false);
         setRefreshNotice(`Market interest updated ${format(parseISO(now), "d MMM yyyy, HH:mm")}.`);
       } else if (!polling) {
         setWaitingFrom(undefined);
         setRefreshNotice("No new market data arrived. The market data service may be busy or not running; your saved evidence is unchanged.");
       }
     }, [company.data?.external.as_of, polling, waitingFrom]);
     ```
     (the `!polling` branch fires when the 2-minute timer ends without a change; `format`/`parseISO`
     are already imported for `dateLabel`).
  5. Pass `canRefresh` to `ExternalInterest`.
- [ ] **Step 4: Run** `npx vitest run src/pages/CompanyTrends.test.tsx src/pages/TrendAnalysis*.test.tsx` — pass.
- [ ] **Step 5: Commit**

```bash
git commit -m "fix(trends): market interest refresh says whether anything changed

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/pages/TrendAnalysis.tsx frontend/src/pages/CompanyTrends.test.tsx
```

---

### Task 6: Verification and live QA

- [ ] Full checks (frontend typecheck, lint, Vitest; backend pytest) in the background; report totals.
- [ ] Diff review against the spec.
- [ ] Live QA on `sanket_fashion_qa` with the A fixtures' 5 styles: Hybrid page starts at 26 weeks;
  Category "Kurtas" + a style runs and the result reads "… · N SKUs"; add a 20 % seasonal lift for
  weeks 6–9, a 15 % markdown from week 10 and a promotion week, and check the total and changed
  weeks against `applyAssumptions` by hand for one week; reload and the assumptions remain; Trend
  Analysis shows "Last updated …", and a refresh ends with either "Market interest updated …" or
  the "No new market data arrived…" message within 2 minutes. Screenshots and README in
  `docs/audit/2026-11-28-scenario-levers/`; commit by pathspec.
