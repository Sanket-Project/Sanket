# Forecast-first glass redesign — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the forecast the main attraction of Sanket. The dashboard leads with what we predict. Forecasts and Hybrid become one tabbed page. The shell gets a grouped nav, a Ctrl/⌘K quick actions modal with SKU and product search, and subtle frosted glass.

**Architecture:**
- One navigation config (`src/config/navigation.ts`) drives the sidebar, the breadcrumbs and quick actions.
- Glass is a set of CSS tokens and two surface classes applied through the shared kit, so every page inherits it.
- A shared `ForecastHero` renders the headline forecast on the dashboard and on both Forecasts tabs.
- One new backend endpoint (`GET /api/v1/products/search`) powers catalogue search, tenant-scoped under RLS.

**Tech Stack:**
- Frontend: React 18 + Vite + TypeScript + Tailwind 3, TanStack Query 5, Zustand, React Router 6, Vitest + Testing Library, Playwright
- Backend: FastAPI + SQLAlchemy (async) + PostgreSQL 16 RLS, pytest + testcontainers

**Spec:** `docs/superpowers/specs/2026-11-16-forecast-first-glass-design.md`. Read it in full before Task 0. This plan argues from it. When they disagree, the spec wins, except where this plan says it refines the spec.

**Approved mockups:** `docs/audit/2026-11-16-forecast-first-glass/mockups/`. Glass option **A (subtle frost)** was chosen.

## Global Constraints

- `AGENTS.md` binds you, with superpowers:test-driven-development for every task: a failing test first, watch it fail, then the minimum code, then green.
- **Fail honestly.** Never show a number that wasn't recorded or computed from recorded data. Missing data shows as "Unavailable"/"—" with a reason, and a failed source is never presented as empty or zero.
- **Icons** come only from `@/components/ui/icons`. Never import `lucide-react` or `react-iconly` directly.
- **RLS** is never bypassed in application code. Every catalogue query runs inside `db.session(str(tenant_id))` and filters `tenant_id` and the active industry.
- **Tokens, not raw colours,** in components. Raw RGB values live only in `src/styles/index.css`. The only exception is the WinButton's win gradient, which is also defined in `index.css`.
- **Glass values (light):**
  - wash canvas `238 241 246`, wash opacity `0.45`
  - light fields `111 139 255`, `94 214 195`, `156 140 255`, `127 208 255`
  - glass `255 255 255` at alpha `0.7` (strong `0.84`), blur `18px`, saturate `170%`
- **Glass values (dark):** wash canvas `15 17 21`, opacity `0.22`, glass `23 26 32` at alpha `0.62` (strong `0.84`).
- **Contrast:** every text token is at least 4.5:1 on worst-case glass, in both themes.
- **Win button:** label "Plan my next order", win label "You're ahead of demand", win gradient `#0E8053 → #0A6844` with white text, swap 280ms `cubic-bezier(.2,.8,.2,1)`.
- **Quick actions:**
  - Shortcut: Ctrl+K or ⌘+K (either modifier). Label "⌘K" on Mac/iOS, otherwise "Ctrl K".
  - Search: debounce 200ms, minimum 2 characters, 5 SKUs and 5 products at most.
  - Search failure copy: "SKU and product search is unavailable. Pages and actions still work."
- **Nav:** group labels Forecasting / Stock / Insights / Compliance (pharma only). The footer has no label. Open-group storage key `sanket.nav.open`. Disclosure storage key prefix `sanket.disclosure.`.
- **Motion:** 140ms feedback, 200–280ms disclosures and swaps, no perpetual motion, reduced motion respected.
- **Mobile:** at 390px there is no horizontal page scroll.
- **Git:**
  - Never `git add -A`, `git commit -a`, `stash`, `reset`, `checkout -- <file>`, or switch branches.
  - Commit only with an explicit pathspec, `git commit -m "…" -- <paths>`. Before every commit, check `git diff --cached --name-only`: the user keeps `backups/backend.env.before-timeout` staged on purpose, and it must never enter your commit.
  - End each commit message with the co-author trailer your session's instructions give you.

## Working tree: what you may commit (spec §13)

This checkout holds about 400 uncommitted changes from earlier sessions.

**In-flight files: edit them, NEVER commit them.** Leave them for the user to review in the diff:
- `src/App.tsx`
- `src/components/layout/AppShell.tsx`, `AppShell.test.tsx`, `Sidebar.tsx`, `Sidebar.test.tsx`, `TopBar.tsx`, `TopBar.test.tsx`
- `src/components/ui/Card.tsx`
- `src/components/dashboard/PlanningBriefDashboard.tsx`, `PlanningBriefDashboard.test.tsx`, `BuyPlanBrief.tsx`, `BestSellers.tsx`, `InventorySnapshot.tsx`, `DataHealth.tsx`
- `src/components/charts/ForecastChart.tsx`
- `src/pages/Integrations.tsx`
- `src/styles/index.css`
- `tailwind.config.ts`
- `frontend/DESIGN.md`
- `e2e/planning-fixture.ts`, `e2e/premium-minimal.spec.ts`

If a task needs one of these, edit it in place. Record it in the "Uncommitted edits" list in `verification.md`.

**Committable:**
- every file this plan creates
- these clean files: `MetricTile.tsx`, `Modal.tsx`, `Drawer.tsx`, `Button.tsx`, `DataChat.tsx`, `Forecasts.tsx`, `HybridForecasts.tsx`, `Forecasts.test.tsx`, `HybridForecasts.test.tsx`, `HybridRoute.test.tsx`, `src/api/products.ts`, `e2e/design-harness.tsx`
- backend: `app/routers/products.py`, `app/schemas/product.py`
- docs under `docs/`

Before your first edit to any other file, run `git status --short -- <file>`. A file showing ` M`/`??` is in-flight; treat it like the list above.

Read every file fresh before you edit it: other sessions have touched these files, and the code in this plan was written against the 16 Nov 2026 working tree. If a snippet's anchor text no longer matches, keep the snippet's intent, adapt it to what is there, and note the adaptation in `verification.md`.

## Standing mandate: improve as you build (spec §3)

The user said, on 16 Nov 2026: *while redesigning, if you find or feel you can add or improve a feature, go ahead and implement it.* That is standing approval. Do not stop to ask before an improvement inside these guardrails:

1. **Same discipline:** TDD, fail honestly, icons module only, RLS intact, no live payment keys.
2. **Stay on the centre:** forecasting, the buy plan, and the surfaces this plan touches. Good targets:
   - a broken or missing state
   - a confusing label
   - a step quick actions could save
   - a panel the glass sweep missed
   - a chart that hides its takeaway
   - a slow query you notice
3. **Still ask the user first** for any of these:
   - database migrations or schema changes
   - new runtime dependencies
   - changes to auth, tenancy, RBAC or billing
   - removing a page or feature
   - changing what a business number means or how it is calculated
   - sending messages or email, or calling a new external service
4. **One improvement, one unit,** with its own tests and, where committable, its own commit (`feat(improve): …` / `fix(improve): …`).
5. **Finish the task in hand first.** Improvements go between tasks, never mid-task.
6. **Log every improvement** in `verification.md` → "Improvements log" (what, why, files, tests, evidence), and list them in the final report.

## File map

| File | Status | Responsibility |
|---|---|---|
| `frontend/src/styles/index.css` | in-flight | glass tokens, wash, surface classes, win button CSS |
| `frontend/src/styles/glass-contrast.test.ts` | new | worst-case contrast of text on glass |
| `frontend/src/styles/glass-sweep.test.ts` | new | no hand-rolled solid page panels |
| `frontend/src/components/ui/{Card,MetricTile,Modal,Drawer}.tsx` | Card in-flight, rest clean | kit surfaces become glass |
| `frontend/src/components/ui/glassSurfaces.test.tsx` | new | kit glass contract |
| `frontend/src/components/ui/WinButton.tsx` (+test) | new | primary CTA with win hover |
| `frontend/src/components/ui/Disclosure.tsx` (+test) | new | glass accordion row, remembered per browser |
| `frontend/src/components/ui/StepSection.tsx` (+test) | new | numbered section region ("1 · What we predict") |
| `frontend/src/config/navigation.ts` (+test) | new | nav groups, breadcrumbs, quick-action destinations |
| `frontend/src/stores/theme.ts` (+test) | new | theme state shared by top bar and quick actions |
| `frontend/src/stores/quickActions.ts` | new | modal open state |
| `frontend/src/utils/platform.ts` (+test) | new | Ctrl K vs ⌘K label |
| `frontend/src/hooks/useRouteIntent.ts` (+test) | new | one-shot router-state intents |
| `backend/app/schemas/product.py`, `backend/app/routers/products.py` | clean | `GET /products/search` |
| `backend/tests/test_catalog_search.py` | new | search contract and isolation |
| `frontend/src/api/products.ts` | clean | `catalogApi.search` |
| `frontend/src/hooks/useCatalogSearch.ts` | new | debounced, abortable search state |
| `frontend/src/components/layout/QuickActions.tsx` (+test) | new | the Ctrl/⌘K modal |
| `frontend/src/components/layout/SearchTrigger.tsx` | new | small top-bar search box |
| `frontend/src/components/layout/{AppShell,TopBar,Sidebar}.tsx` (+tests) | in-flight | shell |
| `frontend/src/components/charts/forecastAggregate.ts` (+test) | new | portfolio rows, busiest week, change wording, source label |
| `frontend/src/components/forecast/ForecastHero.tsx` (+test) | new | headline forecast card |
| `frontend/src/components/dashboard/{TopDecision,StockAtRisk}.tsx` | new | section 2 cards |
| `frontend/src/components/dashboard/PlanningBriefDashboard.tsx` (+test) | in-flight | predict → act → check |
| `frontend/src/pages/ForecastsArea.tsx` (+test) | new | one Forecasts page, route tabs |
| `frontend/src/pages/{Forecasts,HybridForecasts}.tsx` (+tests) | clean | tab bodies |
| `frontend/src/pages/Integrations.tsx` | in-flight | consumes the "Upload sales data" intent |
| `frontend/e2e/{planning-fixture.ts,premium-minimal.spec.ts}` | in-flight | fixture search, dashboard section checks |
| `frontend/e2e/quick-actions.spec.ts` | new | keyboard and search end to end |
| `frontend/DESIGN.md` | in-flight | design system of record |
| `docs/audit/2026-11-16-forecast-first-glass/verification.md` | new | evidence, uncommitted list, improvements log |

All frontend paths below are relative to `frontend/` unless they start with `backend/` or `docs/`.

---

### Task 0: Baseline and evidence folder

**Files:**
- Create: `docs/audit/2026-11-16-forecast-first-glass/verification.md`

**Interfaces:**
- Produces: the `verification.md` sections every later task appends to ("Baseline", "Task log", "Uncommitted edits", "Improvements log", "Adaptations").

- [ ] **Step 1: Start Docker Desktop if it is not running** (backend tests use testcontainers). Check with `docker ps`.

- [ ] **Step 2: Record the frontend baseline**

Run: `cd frontend && npm run typecheck; npm run lint; npm test -- --reporter=dot 2>&1 | tail -40`
Expected: some failures may already exist. Known: about 16 palette assertions in `src/**/premium-minimal*` or typography tests fail since the uncommitted cobalt swap. Copy the failing test names exactly.

- [ ] **Step 3: Record the backend baseline**

Run: `cd backend && uv run pytest tests/test_catalogue_pagination.py -q`
Expected: `2 passed`.

- [ ] **Step 4: Write `verification.md`**

```markdown
# Forecast-first glass redesign — verification

Spec: docs/superpowers/specs/2026-11-16-forecast-first-glass-design.md
Plan: docs/superpowers/plans/2026-11-16-forecast-first-glass.md

## Baseline (before any change)
- typecheck: <paste result>
- lint: <paste result>
- vitest: <N passed, M failed>. Already failing: <exact names>
- backend catalogue pagination: <result>

## Task log
<one line per task: task, commands run, real result>

## Uncommitted edits (in-flight files changed by this work)
<file — what changed>

## Adaptations (where the plan's code met a different working tree)
<file — what differed — what you did>

## Improvements log (standing mandate, spec §3)
| # | What | Why | Files | Tests | Evidence |
|---|---|---|---|---|---|
```

Fill the baseline section with the real output from Steps 2–3. Leave the other sections with their headings.

- [ ] **Step 5: Commit**

```bash
git commit -m "docs(audit): baseline for the forecast-first glass redesign" -- docs/audit/2026-11-16-forecast-first-glass/verification.md
```
(Run `git add -- docs/audit/2026-11-16-forecast-first-glass/verification.md` first, then check `git diff --cached --name-only` before committing.)

---

### Task 1: Glass tokens, the wash, surfaces, and a contrast test

**Files:**
- Modify (in-flight, do not commit): `src/styles/index.css`
- Create: `src/styles/glass-contrast.test.ts`

**Interfaces:**
- Produces CSS classes `.app-wash`, `.surface-glass`, `.surface-glass-strong`, and the variables `--glass-bg`, `--glass-bg-strong`, `--glass-*`, `--wash-*`. Later tasks use only these class names.

- [ ] **Step 1: Write the failing test** at `src/styles/glass-contrast.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type RGB = [number, number, number];
const css = readFileSync("src/styles/index.css", "utf8");

function block(marker: string): string {
  const start = css.indexOf(marker);
  if (start < 0) throw new Error(`missing "${marker}" in index.css`);
  return css.slice(start, css.indexOf("}", start));
}
function rgbVar(source: string, name: string): RGB {
  const m = source.match(new RegExp(`--${name}:\\s*(\\d+)\\s+(\\d+)\\s+(\\d+);`));
  if (!m) throw new Error(`--${name} is not a plain "r g b" triple`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}
function numVar(source: string, name: string): number {
  const m = source.match(new RegExp(`--${name}:\\s*([\\d.]+);`));
  if (!m) throw new Error(`--${name} is not a number`);
  return Number(m[1]);
}
const channel = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const luminance = ([r, g, b]: RGB) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a: RGB, b: RGB) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const over = (top: RGB, alpha: number, bottom: RGB): RGB => top.map((v, i) => v * alpha + bottom[i] * (1 - alpha)) as RGB;

const light = block("/* Glass tokens: light */");
const dark = block("/* Glass tokens: dark */");
const washes = ["wash-1-rgb", "wash-2-rgb", "wash-3-rgb", "wash-4-rgb"].map((name) => rgbVar(light, name));

// DESIGN.md token table: primary, body/label and supporting text.
const TEXT: Record<"light" | "dark", Record<string, RGB>> = {
  light: { primary: [21, 23, 28], muted: [84, 90, 104], subtle: [98, 104, 118] },
  dark: { primary: [237, 239, 243], muted: [176, 183, 196], subtle: [140, 148, 163] },
};

function worstCase(theme: "light" | "dark") {
  const source = theme === "light" ? light : dark;
  const canvas = rgbVar(source, "wash-canvas-rgb");
  const opacity = numVar(source, "wash-opacity");
  const glass = rgbVar(source, "glass-rgb");
  const alpha = numVar(source, "glass-alpha");
  // Each light field is strongest at its centre: the field colour at the wash opacity over the canvas.
  const under = [canvas, ...washes.map((wash) => over(wash, opacity, canvas))];
  const backgrounds = under.map((colour) => over(glass, alpha, colour));
  return Object.entries(TEXT[theme]).map(([role, text]) => ({ role, ratio: Math.min(...backgrounds.map((bg) => contrast(text, bg))) }));
}

describe("frosted glass keeps text readable", () => {
  for (const theme of ["light", "dark"] as const) {
    it(`keeps every text token at 4.5:1 or better on ${theme} glass`, () => {
      for (const { role, ratio } of worstCase(theme)) expect(ratio, `${theme} ${role}`).toBeGreaterThanOrEqual(4.5);
    });
  }

  it("falls back to an opaque surface where blur is unsupported or transparency is reduced", () => {
    expect(css).toContain("@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))");
    expect(css).toContain("@media (prefers-reduced-transparency: reduce)");
  });

  it("keeps the wash static", () => {
    const wash = css.slice(css.indexOf(".app-wash {"), css.indexOf("}", css.indexOf(".app-wash {")));
    expect(wash).not.toMatch(/animation|transition/);
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run src/styles/glass-contrast.test.ts`
Expected: FAIL with `missing "/* Glass tokens: light */" in index.css`.

- [ ] **Step 3: Add the tokens** to `src/styles/index.css`, directly after the closing `}` of the main `.dark { … }` token block (the one ending with `--warning: #F4CC83;` and the remaining dark tokens):

```css
/* Glass tokens: light */
:root {
  --wash-canvas-rgb: 238 241 246;
  --wash-opacity: 0.45;
  --wash-1-rgb: 111 139 255;
  --wash-2-rgb: 94 214 195;
  --wash-3-rgb: 156 140 255;
  --wash-4-rgb: 127 208 255;
  --glass-rgb: 255 255 255;
  --glass-alpha: 0.7;
  --glass-strong-alpha: 0.84;
  --glass-blur: 18px;
  --glass-saturate: 170%;
  --glass-border: rgb(255 255 255 / 0.65);
  --glass-edge: rgb(21 23 28 / 0.06);
  --glass-highlight: inset 0 1px 0 rgb(255 255 255 / 0.7);
  --glass-shadow: 0 8px 28px -14px rgb(30 40 80 / 0.28);
  --glass-bg: rgb(var(--glass-rgb) / var(--glass-alpha));
  --glass-bg-strong: rgb(var(--glass-rgb) / var(--glass-strong-alpha));
}
/* Glass tokens: dark */
.dark {
  --wash-canvas-rgb: 15 17 21;
  --wash-opacity: 0.22;
  --glass-rgb: 23 26 32;
  --glass-alpha: 0.62;
  --glass-strong-alpha: 0.84;
  --glass-border: rgb(255 255 255 / 0.08);
  --glass-edge: rgb(0 0 0 / 0.35);
  --glass-highlight: inset 0 1px 0 rgb(255 255 255 / 0.05);
  --glass-shadow: 0 10px 30px -14px rgb(0 0 0 / 0.6);
}

/* The app wash: four static light fields that frosted panels blur. Never animated. */
.app-wash {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background-color: rgb(var(--wash-canvas-rgb));
  background-image:
    radial-gradient(38% 46% at 18% 12%, rgb(var(--wash-1-rgb) / var(--wash-opacity)) 0%, transparent 70%),
    radial-gradient(34% 40% at 88% 18%, rgb(var(--wash-2-rgb) / var(--wash-opacity)) 0%, transparent 70%),
    radial-gradient(40% 50% at 70% 92%, rgb(var(--wash-3-rgb) / var(--wash-opacity)) 0%, transparent 72%),
    radial-gradient(30% 40% at 30% 85%, rgb(var(--wash-4-rgb) / var(--wash-opacity)) 0%, transparent 70%);
}

/* Opaque fallbacks: no blur support, or the person asked for less transparency. */
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  :root, .dark { --glass-rgb: var(--surface-rgb); --glass-alpha: 1; --glass-strong-alpha: 1; }
}
@media (prefers-reduced-transparency: reduce) {
  :root, .dark { --glass-rgb: var(--surface-rgb); --glass-alpha: 1; --glass-strong-alpha: 1; }
  .app-wash { background-image: none; }
}
```

Then inside `@layer components { … }`, replace the two legacy alias rules `.glass { … }` and `.glass-strong { … }` with:

```css
  /* Frosted glass surfaces (spec §4.3). Tables, inputs and chart plots stay solid. */
  .surface-glass, .surface-glass-strong {
    border: 1px solid var(--glass-border);
    box-shadow: var(--glass-highlight), 0 0 0 1px var(--glass-edge), var(--glass-shadow);
    -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate));
    backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate));
  }
  .surface-glass { background-color: var(--glass-bg); }
  .surface-glass-strong { background-color: var(--glass-bg-strong); }
  /* Legacy names now mean glass. */
  .glass { @apply surface-glass; }
  .glass-strong { @apply surface-glass-strong; }
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/styles/glass-contrast.test.ts`
Expected: PASS (3 tests). Light subtle text is about 4.8:1. If a ratio fails, do **not** lower the threshold; lower `--wash-opacity` or raise `--glass-alpha` until it passes, and record the change under "Adaptations".

- [ ] **Step 5: Run the CSS contract tests** to catch collateral damage:

Run: `npx vitest run src/styles`
Expected: the same failures as the baseline and no new ones.

- [ ] **Step 6: Commit the test only** (`index.css` is in-flight):

```bash
git add -- frontend/src/styles/glass-contrast.test.ts
git commit -m "test(design): worst-case contrast for text on frosted glass" -- frontend/src/styles/glass-contrast.test.ts
```
Add `src/styles/index.css — glass tokens, wash, surface classes` to "Uncommitted edits".

---

### Task 2: Kit surfaces become glass

**Files:**
- Modify: `src/components/ui/Card.tsx` (in-flight), `src/components/ui/MetricTile.tsx`, `src/components/ui/Modal.tsx`, `src/components/ui/Drawer.tsx`
- Create: `src/components/ui/glassSurfaces.test.tsx`

**Interfaces:**
- Consumes: `.surface-glass`, `.surface-glass-strong` (Task 1).
- Produces: `Card`, `MetricTile` render `.surface-glass`; `Modal` and `Drawer` panels render `.surface-glass-strong`; `Table` stays `bg-surface`.

- [ ] **Step 1: Write the failing test** at `src/components/ui/glassSurfaces.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import { Card } from "./Card";
import { MetricTile } from "./MetricTile";
import { Modal } from "./Modal";
import { Drawer } from "./Drawer";
import { Table } from "./Table";

it("draws cards and metric tiles on frosted glass", () => {
  render(<MemoryRouter>
    <Card as="section" title="Forecast">body</Card>
    <MetricTile label="Horizon" provenance="recorded" value={12} unit="weeks" hint="Saved horizon" />
  </MemoryRouter>);
  const card = screen.getByRole("region", { name: "Forecast" });
  expect(card).toHaveClass("surface-glass");
  expect(card).not.toHaveClass("bg-surface");
  expect(screen.getByText("Horizon").closest(".surface-glass")).not.toBeNull();
});

it("draws dialogs and drawers on the stronger glass", () => {
  render(<>
    <Modal open onClose={() => {}} title="Confirm">x</Modal>
    <Drawer open onClose={() => {}} title="Run details">y</Drawer>
  </>);
  expect(screen.getByText("Confirm").closest(".surface-glass-strong")).not.toBeNull();
  expect(screen.getByText("Run details").closest(".surface-glass-strong")).not.toBeNull();
});

it("keeps data tables on a solid surface so numbers stay legible", () => {
  type Row = { id: string };
  render(<Table<Row> caption="Rows" rowKey={(r) => r.id} data={[{ id: "a" }]}
    columns={[{ key: "id", header: "ID", render: (r) => r.id }]} />);
  const region = screen.getByRole("table", { name: "Rows" }).closest("div");
  expect(region).toHaveClass("bg-surface");
  expect(region).not.toHaveClass("surface-glass");
});
```

If `Table` is not generic in its JSX call signature, drop `<Row>` and type the callbacks inline. If the table renders as mobile cards in jsdom, assert on the element `Table` renders for desktop by setting `window.matchMedia` as `Sidebar.test.tsx` does (`setViewport(true)`).

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run src/components/ui/glassSurfaces.test.tsx`
Expected: FAIL. The card has `bg-surface`, not `surface-glass`.

- [ ] **Step 3: Implement.** One class change per file:
  - `Card.tsx`: in the root `className`, replace `"min-w-0 rounded-2xl bg-surface border border-line shadow-sm"` with `"min-w-0 rounded-2xl surface-glass"`.
  - `MetricTile.tsx` (line ~67): replace `rounded-2xl border border-line bg-surface p-4 text-left shadow-sm` with `rounded-2xl surface-glass p-4 text-left`.
  - `Modal.tsx` (line ~52): replace `shadow-lg border border-line bg-surface` with `surface-glass-strong`.
  - `Drawer.tsx` (line ~19): replace `border-l border-line bg-surface shadow-lg` with `surface-glass-strong`.
  - Leave `Table.tsx` unchanged.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/components/ui`
Expected: `glassSurfaces.test.tsx` passes. Any `Card.test.tsx` assertion on `bg-surface` must be updated to `surface-glass` (same intent: the card's surface class).

- [ ] **Step 5: Commit** the clean files and the new test:

```bash
git add -- frontend/src/components/ui/glassSurfaces.test.tsx frontend/src/components/ui/MetricTile.tsx frontend/src/components/ui/Modal.tsx frontend/src/components/ui/Drawer.tsx
git commit -m "feat(design): frosted glass for tiles, dialogs and drawers" -- frontend/src/components/ui/glassSurfaces.test.tsx frontend/src/components/ui/MetricTile.tsx frontend/src/components/ui/Modal.tsx frontend/src/components/ui/Drawer.tsx
```
Add `Card.tsx` (and `Card.test.tsx` if changed) to "Uncommitted edits".

---

### Task 3: WinButton

**Files:**
- Create: `src/components/ui/WinButton.tsx`, `src/components/ui/WinButton.test.tsx`
- Modify (in-flight): `src/styles/index.css`

**Interfaces:**
- Produces: `WinButton(props: React.ComponentProps<typeof Button> & { winLabel: string })`. It always renders the primary variant, and its accessible name is `children`.

- [ ] **Step 1: Write the failing test** at `src/components/ui/WinButton.test.tsx`:

```tsx
import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { WinButton } from "./WinButton";

it("keeps one accessible name while the win message stays decorative", () => {
  const onClick = vi.fn();
  render(<WinButton winLabel="You're ahead of demand" onClick={onClick}>Plan my next order</WinButton>);
  const button = screen.getByRole("button", { name: "Plan my next order" });
  expect(button).toHaveClass("btn-primary", "btn-win");
  expect(screen.getByText("You're ahead of demand").closest("[aria-hidden='true']")).not.toBeNull();
  fireEvent.click(button);
  expect(onClick).toHaveBeenCalledTimes(1);
});

it("swaps only where hover exists, on keyboard focus too, and without motion when reduced", () => {
  const css = readFileSync("src/styles/index.css", "utf8");
  expect(css).toMatch(/@media \(hover: hover\)\s*\{[^@]*\.btn-win:hover/);
  expect(css).toContain(".btn-win:focus-visible .btn-win__win");
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*\.btn-win/);
  expect(css).toContain("#0E8053");
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run src/components/ui/WinButton.test.tsx`
Expected: FAIL with "Failed to resolve import ./WinButton".

- [ ] **Step 3: Implement** `src/components/ui/WinButton.tsx`:

```tsx
import clsx from "clsx";
import type { ComponentProps } from "react";
import { Button } from "./Button";
import { ArrowRight, Check } from "./icons";

type Props = Omit<ComponentProps<typeof Button>, "variant" | "icon"> & { winLabel: string };

/**
 * The page's one primary action. On hover or keyboard focus the label slides away
 * and a "win" message slides in. The win message is decorative (aria-hidden), so
 * the accessible name is always the label.
 */
export function WinButton({ winLabel, children, className, ...rest }: Props) {
  return (
    <Button {...rest} variant="primary" className={clsx("btn-win justify-center", className)}>
      <span className="btn-win__label">{children}<ArrowRight size={14} aria-hidden="true" /></span>
      <span className="btn-win__win" aria-hidden="true"><Check size={14} />{winLabel}</span>
    </Button>
  );
}
```

Then append to `src/styles/index.css`, after the `@layer components` block:

```css
/* WinButton (spec §9): the primary CTA turns into a win on hover or keyboard focus. */
.btn-win { position: relative; overflow: hidden; isolation: isolate; transition: transform 180ms var(--ease), box-shadow 180ms var(--ease); }
.btn-win::before { content: ""; position: absolute; inset: 0; z-index: -1; background: linear-gradient(180deg, #0E8053, #0A6844); opacity: 0; transition: opacity 250ms var(--ease); }
.btn-win__label, .btn-win__win { display: inline-flex; align-items: center; gap: 6px; transition: transform 280ms cubic-bezier(.2,.8,.2,1), opacity 200ms ease; }
.btn-win__win { position: absolute; inset: 0; justify-content: center; color: #fff; transform: translateY(110%); opacity: 0; }
@media (hover: hover) {
  .btn-win:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 10px 22px -8px rgb(14 128 83 / 0.55); }
  .btn-win:hover:not(:disabled)::before { opacity: 1; }
  .btn-win:hover:not(:disabled) .btn-win__label { transform: translateY(-110%); opacity: 0; }
  .btn-win:hover:not(:disabled) .btn-win__win { transform: none; opacity: 1; }
}
.btn-win:focus-visible::before { opacity: 1; }
.btn-win:focus-visible .btn-win__label { transform: translateY(-110%); opacity: 0; }
.btn-win:focus-visible .btn-win__win { transform: none; opacity: 1; }
@media (prefers-reduced-motion: reduce) {
  .btn-win, .btn-win::before, .btn-win__label, .btn-win__win { transition: none; }
  .btn-win:hover:not(:disabled) { transform: none; }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/components/ui/WinButton.test.tsx`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/components/ui/WinButton.tsx frontend/src/components/ui/WinButton.test.tsx
git commit -m "feat(design): primary button that turns into a win on hover" -- frontend/src/components/ui/WinButton.tsx frontend/src/components/ui/WinButton.test.tsx
```
Note the `.btn-win` CSS under "Uncommitted edits".

---

### Task 4: Disclosure and StepSection

**Files:**
- Create: `src/components/ui/Disclosure.tsx`, `src/components/ui/Disclosure.test.tsx`, `src/components/ui/StepSection.tsx`, `src/components/ui/StepSection.test.tsx`

**Interfaces:**
- Produces:
  - `Disclosure({ title: ReactNode; summary?: ReactNode; persistKey?: string; defaultOpen?: boolean; headingLevel?: 2 | 3; className?: string; children: ReactNode })`
  - `StepSection({ step: number; title: string; className?: string; children: ReactNode })`: a `<section>` region named by `title` (the step number is `aria-hidden`).

- [ ] **Step 1: Write the failing tests.**

`src/components/ui/Disclosure.test.tsx`:

```tsx
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Disclosure } from "./Disclosure";

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

const details = () => screen.getByText("Stock check").closest("details") as HTMLDetailsElement;
const setOpen = (open: boolean) => { details().open = open; fireEvent(details(), new Event("toggle")); };

it("starts closed with its summary line visible", () => {
  render(<Disclosure title="Stock check" summary="3 SKUs low on cover">body</Disclosure>);
  expect(details().open).toBe(false);
  expect(screen.getByText("3 SKUs low on cover")).toBeVisible();
});

it("remembers being opened in this browser", () => {
  const first = render(<Disclosure title="Stock check" persistKey="dashboard.stock">body</Disclosure>);
  setOpen(true);
  expect(localStorage.getItem("sanket.disclosure.dashboard.stock")).toBe("open");
  first.unmount();
  render(<Disclosure title="Stock check" persistKey="dashboard.stock">body</Disclosure>);
  expect(details().open).toBe(true);
});

it("keeps working when browser storage is blocked", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  render(<Disclosure title="Stock check" persistKey="dashboard.stock">body</Disclosure>);
  expect(() => setOpen(true)).not.toThrow();
  expect(details().open).toBe(true);
});

it("uses the requested heading level for its title", () => {
  render(<Disclosure title="Stock check" headingLevel={2}>body</Disclosure>);
  expect(screen.getByRole("heading", { level: 2, name: "Stock check" })).toBeInTheDocument();
});
```

`src/components/ui/StepSection.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { StepSection } from "./StepSection";

it("names a numbered section by its title, without reading the number", () => {
  render(<StepSection step={1} title="What we predict"><p>body</p></StepSection>);
  expect(screen.getByRole("region", { name: "What we predict" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 2, name: "What we predict" })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run src/components/ui/Disclosure.test.tsx src/components/ui/StepSection.test.tsx`
Expected: FAIL (modules missing).

- [ ] **Step 3: Implement.**

`src/components/ui/Disclosure.tsx`:

```tsx
import clsx from "clsx";
import { useState, type ReactNode } from "react";
import { ChevronDown } from "./icons";

const PREFIX = "sanket.disclosure.";

function readSaved(key?: string): boolean | null {
  if (!key) return null;
  try {
    const value = localStorage.getItem(PREFIX + key);
    return value === "open" ? true : value === "closed" ? false : null;
  } catch {
    return null; // storage blocked: fall back to the default
  }
}

function save(key: string | undefined, open: boolean) {
  if (!key) return;
  try { localStorage.setItem(PREFIX + key, open ? "open" : "closed"); } catch { /* storage blocked: this view still works */ }
}

/** A frosted accordion row for secondary content. The closed row always says what it holds. */
export function Disclosure({ title, summary, persistKey, defaultOpen = false, headingLevel = 3, className, children }: {
  title: ReactNode;
  summary?: ReactNode;
  persistKey?: string;
  defaultOpen?: boolean;
  headingLevel?: 2 | 3;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => readSaved(persistKey) ?? defaultOpen);
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <details
      open={open}
      onToggle={(event) => { const next = event.currentTarget.open; setOpen(next); save(persistKey, next); }}
      className={clsx("group min-w-0 rounded-2xl surface-glass", className)}
    >
      <summary className="focus-ring flex cursor-pointer list-none items-center gap-3 rounded-2xl px-5 py-3.5 [&::-webkit-details-marker]:hidden">
        <ChevronDown size={16} aria-hidden="true" className="shrink-0 -rotate-90 text-content-subtle transition-transform duration-base ease-standard group-open:rotate-0" />
        <Heading className="t-card min-w-0">{title}</Heading>
        {summary != null && <span className="ml-auto min-w-0 truncate pl-3 text-right text-xs text-content-muted">{summary}</span>}
      </summary>
      <div className="border-t border-line px-5 pb-5 pt-4">{children}</div>
    </details>
  );
}
```

`src/components/ui/StepSection.tsx`:

```tsx
import clsx from "clsx";
import { useId, type ReactNode } from "react";

/** A numbered step in a page's order of operations ("1 · What we predict"). */
export function StepSection({ step, title, className, children }: { step: number; title: string; className?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={clsx("min-w-0 space-y-3", className)}>
      <h2 id={id} className="flex items-center gap-2 text-xs font-semibold text-content-subtle">
        <span aria-hidden="true" className="grid h-5 w-5 place-items-center rounded-full bg-accent text-[11px] font-bold text-accent-fg">{step}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/components/ui/Disclosure.test.tsx src/components/ui/StepSection.test.tsx`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/components/ui/Disclosure.tsx frontend/src/components/ui/Disclosure.test.tsx frontend/src/components/ui/StepSection.tsx frontend/src/components/ui/StepSection.test.tsx
git commit -m "feat(design): frosted disclosure rows and numbered step sections" -- frontend/src/components/ui/Disclosure.tsx frontend/src/components/ui/Disclosure.test.tsx frontend/src/components/ui/StepSection.tsx frontend/src/components/ui/StepSection.test.tsx
```

---

### Task 5: One navigation config

**Files:**
- Create: `src/config/navigation.ts`, `src/config/navigation.test.ts`

**Interfaces:**
- Produces (exact names; Tasks 8–10 import these):

```ts
export interface NavLeaf { id: string; label: string; to: string; exact?: boolean; keywords?: string[]; longLabel?: string }
export interface NavEntry extends NavLeaf { icon: AppIcon; badge?: "decisions" | "risk"; children?: NavLeaf[]; tabs?: NavLeaf[]; industries?: IndustryCode[] }
export interface NavGroup { id: string; label: string | null; placement: "main" | "footer"; entries: NavEntry[] }
export interface HiddenRoute extends NavLeaf { group: string; parent?: string; icon: AppIcon }
export interface Crumb { label: string; href?: string }
export interface Destination { id: string; label: string; to: string; groupLabel: string; icon: AppIcon; keywords: string[] }
export const NAV_GROUPS: NavGroup[];
export const HIDDEN_ROUTES: HiddenRoute[];
export function leafActive(leaf: Pick<NavLeaf, "to" | "exact">, pathname: string): boolean;
export function navForIndustry(industry: IndustryCode): NavGroup[];
export function breadcrumbsFor(pathname: string): Crumb[];
export function allDestinations(industry: IndustryCode): Destination[];
```

- [ ] **Step 1: Write the failing test** at `src/config/navigation.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HIDDEN_ROUTES, NAV_GROUPS, allDestinations, breadcrumbsFor, leafActive, navForIndustry } from "./navigation";

const app = readFileSync("src/App.tsx", "utf8");
const workspace = app.slice(app.indexOf('path="/workspace"'), app.indexOf('path="*"'));
const childPaths = [...workspace.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]);

describe("navigation config", () => {
  it("gives every workspace route a breadcrumb trail", () => {
    expect(childPaths.length).toBeGreaterThan(20);
    for (const path of childPaths) {
      const url = `/workspace/${path.replace(":id", "example-id")}`;
      expect(breadcrumbsFor(url).at(-1)?.label, url).not.toBe("Dashboard");
    }
  });

  it("names the dashboard under Forecasting", () => {
    expect(breadcrumbsFor("/workspace")).toEqual([{ label: "Forecasting" }, { label: "Dashboard" }]);
  });

  it("shows the folded parent, tab or detail in a trail", () => {
    expect(breadcrumbsFor("/workspace/alerts")).toEqual([{ label: "Stock" }, { label: "Inventory", href: "/workspace/inventory" }, { label: "Shortage alerts" }]);
    expect(breadcrumbsFor("/workspace/forecasts/hybrid")).toEqual([{ label: "Forecasting" }, { label: "Forecasts", href: "/workspace/forecasts" }, { label: "Hybrid" }]);
    expect(breadcrumbsFor("/workspace/skus/abc")).toEqual([{ label: "Stock" }, { label: "Catalog", href: "/workspace/products" }, { label: "SKUs", href: "/workspace/skus" }, { label: "Detail" }]);
    expect(breadcrumbsFor("/workspace/integrations")).toEqual([{ label: "Data & connections", href: "/workspace/data-quality" }, { label: "Integrations" }]);
    expect(breadcrumbsFor("/workspace/billing")).toEqual([{ label: "Account" }, { label: "Billing" }]);
  });

  it("uses unique ids", () => {
    const ids = [
      ...NAV_GROUPS.flatMap((g) => g.entries.flatMap((e) => [e.id, ...(e.children ?? []).map((c) => c.id), ...(e.tabs ?? []).map((t) => t.id)])),
      ...HIDDEN_ROUTES.map((r) => r.id),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("folds the sidebar into eight entries plus Settings, forecasting first", () => {
    expect(navForIndustry("fashion").flatMap((g) => g.entries).map((e) => e.label)).toEqual([
      "Dashboard", "Forecasts", "Buying sheet", "Decisions", "Catalog", "Inventory", "Analytics", "Data & connections", "Settings",
    ]);
    expect(navForIndustry("fashion").map((g) => g.label)).toEqual(["Forecasting", "Stock", "Insights", null]);
  });

  it("shows GxP batches only to pharma", () => {
    expect(navForIndustry("fashion").some((g) => g.label === "Compliance")).toBe(false);
    expect(navForIndustry("pharma").find((g) => g.label === "Compliance")?.entries.map((e) => e.label)).toEqual(["GxP batches"]);
  });

  it("treats Forecasts as active on its Hybrid tab, and Dashboard only on its own page", () => {
    const forecasts = NAV_GROUPS[0].entries[1];
    expect(leafActive(forecasts, "/workspace/forecasts/hybrid")).toBe(true);
    expect(leafActive(NAV_GROUPS[0].entries[0], "/workspace/forecasts")).toBe(false);
  });

  it("offers every page and tab as a quick-actions destination", () => {
    const labels = allDestinations("fashion").map((d) => d.label);
    for (const label of ["Dashboard", "Hybrid forecast", "Products", "Shortage alerts", "Market trends", "Webhooks", "Billing"]) expect(labels).toContain(label);
    expect(labels).not.toContain("GxP batches");
    expect(allDestinations("pharma").map((d) => d.label)).toContain("GxP batches");
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run src/config/navigation.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement** `src/config/navigation.ts`:

```ts
import {
  Activity, BarChart3, Boxes, CircleDollarSign, CreditCard, Database, LayoutDashboard, LineChart,
  Settings, ShieldCheck, ShoppingBag, Target, User, Warehouse, Webhook, type AppIcon,
} from "@/components/ui/icons";
import type { IndustryCode } from "@/types/api";

export interface NavLeaf { id: string; label: string; to: string; exact?: boolean; keywords?: string[]; longLabel?: string }
export interface NavEntry extends NavLeaf { icon: AppIcon; badge?: "decisions" | "risk"; children?: NavLeaf[]; tabs?: NavLeaf[]; industries?: IndustryCode[] }
export interface NavGroup { id: string; label: string | null; placement: "main" | "footer"; entries: NavEntry[] }
export interface HiddenRoute extends NavLeaf { group: string; parent?: string; icon: AppIcon }
export interface Crumb { label: string; href?: string }
export interface Destination { id: string; label: string; to: string; groupLabel: string; icon: AppIcon; keywords: string[] }

/** The one source for the sidebar, breadcrumbs and quick actions (spec §5.1). Forecasting leads: it is what customers buy. */
export const NAV_GROUPS: NavGroup[] = [
  { id: "forecasting", label: "Forecasting", placement: "main", entries: [
    { id: "dashboard", label: "Dashboard", to: "/workspace", exact: true, icon: LayoutDashboard, keywords: ["home", "brief"] },
    { id: "forecasts", label: "Forecasts", to: "/workspace/forecasts", icon: LineChart, keywords: ["demand", "chronos", "prediction", "standard forecast"],
      tabs: [{ id: "hybrid", label: "Hybrid", longLabel: "Hybrid forecast", to: "/workspace/forecasts/hybrid", keywords: ["scenario", "trends"] }] },
    { id: "buying-sheet", label: "Buying sheet", to: "/workspace/buying-sheet", icon: ShoppingBag, keywords: ["buy plan", "replenishment", "production"] },
    { id: "decisions", label: "Decisions", to: "/workspace/decisions", icon: Target, badge: "decisions", keywords: ["orders", "recommendations"] },
  ] },
  { id: "stock", label: "Stock", placement: "main", entries: [
    { id: "catalog", label: "Catalog", to: "/workspace/products", icon: Boxes, children: [
      { id: "products", label: "Products", to: "/workspace/products" },
      { id: "skus", label: "SKUs", to: "/workspace/skus" },
    ] },
    { id: "inventory", label: "Inventory", to: "/workspace/inventory", icon: Warehouse, badge: "risk", children: [
      { id: "stock-levels", label: "Stock levels", to: "/workspace/inventory", keywords: ["warehouse", "inventory"] },
      { id: "alerts", label: "Shortage alerts", to: "/workspace/alerts", keywords: ["stockout", "risk"] },
    ] },
  ] },
  { id: "insights", label: "Insights", placement: "main", entries: [
    { id: "analytics", label: "Analytics", to: "/workspace/sales-analytics", icon: BarChart3, children: [
      { id: "sales", label: "Sales", to: "/workspace/sales-analytics", keywords: ["revenue", "sales analytics"] },
      { id: "trends", label: "Market trends", to: "/workspace/trends", keywords: ["signals", "trend analysis"] },
      { id: "roi", label: "ROI", to: "/workspace/roi", keywords: ["savings", "return"] },
    ] },
  ] },
  { id: "compliance", label: "Compliance", placement: "main", entries: [
    { id: "gxp", label: "GxP batches", to: "/workspace/pharma/batches", icon: ShieldCheck, industries: ["pharma"], keywords: ["batches", "lots"] },
  ] },
  { id: "workspace", label: null, placement: "footer", entries: [
    { id: "data", label: "Data & connections", to: "/workspace/data-quality", icon: Database, children: [
      { id: "data-quality", label: "Data quality", to: "/workspace/data-quality" },
      { id: "integrations", label: "Integrations", to: "/workspace/integrations", keywords: ["upload", "import", "connect"] },
      { id: "whatsapp", label: "WhatsApp digest", to: "/workspace/notifications", keywords: ["notifications"] },
    ] },
    { id: "settings", label: "Settings", to: "/workspace/settings", icon: Settings },
  ] },
];

/** Pages that exist without a sidebar entry. They still get breadcrumbs and quick actions. */
export const HIDDEN_ROUTES: HiddenRoute[] = [
  { id: "live-sales", label: "Live sales", to: "/workspace/live-sales", group: "Insights", parent: "Analytics", icon: Activity },
  { id: "financial", label: "Financial impact", to: "/workspace/financial", group: "Insights", parent: "Analytics", icon: CircleDollarSign },
  { id: "webhooks", label: "Webhooks", to: "/workspace/webhooks", group: "Data & connections", icon: Webhook },
  { id: "billing", label: "Billing", to: "/workspace/billing", group: "Account", icon: CreditCard },
  { id: "profile", label: "Profile", to: "/workspace/profile", group: "Account", icon: User },
];

const clean = (pathname: string) => pathname.replace(/\/+$/, "") || "/";

export function leafActive(leaf: Pick<NavLeaf, "to" | "exact">, pathname: string): boolean {
  const path = clean(pathname);
  return leaf.exact ? path === leaf.to : path === leaf.to || path.startsWith(`${leaf.to}/`);
}

export function navForIndustry(industry: IndustryCode): NavGroup[] {
  return NAV_GROUPS
    .map((group) => ({ ...group, entries: group.entries.filter((entry) => !entry.industries || entry.industries.includes(industry)) }))
    .filter((group) => group.entries.length > 0);
}

function trail(path: string): Crumb[] | null {
  for (const group of NAV_GROUPS) {
    const head: Crumb[] = group.label ? [{ label: group.label }] : [];
    for (const entry of group.entries) {
      if (entry.children) {
        for (const child of entry.children) {
          if (!leafActive(child, path)) continue;
          return [...head, { label: entry.label, href: entry.children[0].to }, { label: child.label, href: child.to },
            ...(path === child.to ? [] : [{ label: "Detail" }])];
        }
        continue;
      }
      for (const tab of entry.tabs ?? []) {
        if (leafActive(tab, path)) return [...head, { label: entry.label, href: entry.to }, { label: tab.label, href: tab.to }];
      }
      if (leafActive(entry, path)) return [...head, { label: entry.label, href: entry.to }, ...(path === entry.to ? [] : [{ label: "Detail" }])];
    }
  }
  for (const hidden of HIDDEN_ROUTES) {
    if (leafActive(hidden, path)) return [{ label: hidden.group }, ...(hidden.parent ? [{ label: hidden.parent }] : []), { label: hidden.label, href: hidden.to }];
  }
  return null;
}

/** The current page is the last crumb and carries no link. */
export function breadcrumbsFor(pathname: string): Crumb[] {
  const crumbs = trail(clean(pathname)) ?? [{ label: "Dashboard", href: "/workspace" }];
  const last = crumbs[crumbs.length - 1];
  return [...crumbs.slice(0, -1), { label: last.label }];
}

export function allDestinations(industry: IndustryCode): Destination[] {
  const out: Destination[] = [];
  for (const group of navForIndustry(industry)) {
    for (const entry of group.entries) {
      const groupLabel = group.label ?? entry.label;
      if (entry.children) {
        for (const child of entry.children) out.push({ id: child.id, label: child.longLabel ?? child.label, to: child.to, groupLabel: entry.label, icon: entry.icon, keywords: child.keywords ?? [] });
      } else {
        out.push({ id: entry.id, label: entry.longLabel ?? entry.label, to: entry.to, groupLabel, icon: entry.icon, keywords: entry.keywords ?? [] });
      }
      for (const tab of entry.tabs ?? []) out.push({ id: tab.id, label: tab.longLabel ?? tab.label, to: tab.to, groupLabel: entry.label, icon: entry.icon, keywords: tab.keywords ?? [] });
    }
  }
  for (const hidden of HIDDEN_ROUTES) out.push({ id: hidden.id, label: hidden.label, to: hidden.to, groupLabel: hidden.parent ?? hidden.group, icon: hidden.icon, keywords: hidden.keywords ?? [] });
  return out;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/config/navigation.test.ts`
Expected: PASS (8 tests). If "gives every workspace route a breadcrumb trail" names a route, add it to `NAV_GROUPS` or `HIDDEN_ROUTES`; never weaken the test.

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/config/navigation.ts frontend/src/config/navigation.test.ts
git commit -m "feat(nav): one navigation config for sidebar, breadcrumbs and quick actions" -- frontend/src/config/navigation.ts frontend/src/config/navigation.test.ts
```

---

### Task 6: Shared theme state, quick-actions state, platform label, route intents

**Files:**
- Create: `src/stores/theme.ts`, `src/stores/theme.test.ts`, `src/stores/quickActions.ts`, `src/utils/platform.ts`, `src/utils/platform.test.ts`, `src/hooks/useRouteIntent.ts`, `src/hooks/useRouteIntent.test.tsx`

**Interfaces:**
- Produces:
  - `useTheme`: a zustand store `{ dark: boolean; setDark(dark: boolean): void; toggle(): void }`, plus `applyTheme(dark: boolean): void`. It writes the `dark` class on `<html>` and `localStorage["sanket.theme"]`, in try/catch.
  - `useQuickActions`: `{ open: boolean; setOpen(open: boolean): void; toggle(): void }`
  - `isApplePlatform(): boolean`, `shortcutLabel(key: string): string` (returns "⌘K" or "Ctrl K")
  - `useRouteIntent<T = unknown>(key: string, handler: (value: T) => void, ready?: boolean): void`

- [ ] **Step 1: Write the failing tests.**

`src/stores/theme.test.ts`:

```ts
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyTheme, useTheme } from "./theme";

beforeEach(() => { localStorage.clear(); document.documentElement.classList.remove("dark"); useTheme.setState({ dark: false }); });
afterEach(() => vi.restoreAllMocks());

it("toggles the shared theme state", () => {
  useTheme.getState().toggle();
  expect(useTheme.getState().dark).toBe(true);
});

it("applies the theme to the page and remembers it", () => {
  applyTheme(true);
  expect(document.documentElement).toHaveClass("dark");
  expect(localStorage.getItem("sanket.theme")).toBe("dark");
});

it("still applies the theme when storage is blocked", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  expect(() => applyTheme(true)).not.toThrow();
  expect(document.documentElement).toHaveClass("dark");
});
```

`src/utils/platform.test.ts`:

```ts
import { afterEach, expect, it, vi } from "vitest";
import { shortcutLabel } from "./platform";

afterEach(() => vi.restoreAllMocks());

it("labels the shortcut ⌘K on Apple devices", () => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  expect(shortcutLabel("K")).toBe("⌘K");
});

it("labels the shortcut Ctrl K elsewhere", () => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
  expect(shortcutLabel("K")).toBe("Ctrl K");
});
```

`src/hooks/useRouteIntent.test.tsx`:

```tsx
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { useRouteIntent } from "./useRouteIntent";

function Probe({ ready, onIntent }: { ready: boolean; onIntent: (value: string) => void }) {
  useRouteIntent<string>("openConnector", onIntent, ready);
  return <p data-testid="state">{JSON.stringify(useLocation().state)}</p>;
}
const at = (ready: boolean, onIntent: (value: string) => void) => (
  <MemoryRouter initialEntries={[{ pathname: "/workspace/integrations", state: { openConnector: "csv_upload" } }]}>
    <Routes><Route path="*" element={<Probe ready={ready} onIntent={onIntent} />} /></Routes>
  </MemoryRouter>
);

it("runs once with the value, then clears the router state", async () => {
  const onIntent = vi.fn();
  render(at(true, onIntent));
  await waitFor(() => expect(onIntent).toHaveBeenCalledWith("csv_upload"));
  expect(onIntent).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId("state")).toHaveTextContent("null");
});

it("waits until the page says it is ready", async () => {
  const onIntent = vi.fn();
  const view = render(at(false, onIntent));
  expect(onIntent).not.toHaveBeenCalled();
  view.rerender(at(true, onIntent));
  await waitFor(() => expect(onIntent).toHaveBeenCalledTimes(1));
});
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run src/stores/theme.test.ts src/utils/platform.test.ts src/hooks/useRouteIntent.test.tsx`
Expected: FAIL (modules missing).

- [ ] **Step 3: Implement.**

`src/stores/theme.ts`:

```ts
import { create } from "zustand";

const KEY = "sanket.theme";

function initialDark(): boolean {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return saved === "dark";
  } catch { /* storage blocked: use the page's current class */ }
  return typeof document !== "undefined" && document.documentElement.classList.contains("dark");
}

/** Writes the theme to the page. The top bar calls this whenever `dark` changes. */
export function applyTheme(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  try { localStorage.setItem(KEY, dark ? "dark" : "light"); } catch { /* storage blocked: the class still applies */ }
}

interface ThemeState { dark: boolean; setDark: (dark: boolean) => void; toggle: () => void }

export const useTheme = create<ThemeState>()((set, get) => ({
  dark: initialDark(),
  setDark: (dark) => set({ dark }),
  toggle: () => set({ dark: !get().dark }),
}));
```

`src/stores/quickActions.ts`:

```ts
import { create } from "zustand";

interface QuickActionsState { open: boolean; setOpen: (open: boolean) => void; toggle: () => void }

export const useQuickActions = create<QuickActionsState>()((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((state) => ({ open: !state.open })),
}));
```

`src/utils/platform.ts`:

```ts
export function isApplePlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

/** "⌘K" on Apple devices, "Ctrl K" elsewhere. */
export function shortcutLabel(key: string): string {
  return isApplePlatform() ? `⌘${key}` : `Ctrl ${key}`;
}
```

`src/hooks/useRouteIntent.ts`:

```ts
import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/**
 * Runs `handler` once when the router state carries `key` (set by quick actions),
 * then clears the state so a reload or Back does not repeat it. Keyed by
 * location.key, so React StrictMode's double effect cannot fire it twice.
 */
export function useRouteIntent<T = unknown>(key: string, handler: (value: T) => void, ready = true): void {
  const location = useLocation();
  const navigate = useNavigate();
  const handlerRef = useRef(handler);
  const handled = useRef<string | null>(null);
  useEffect(() => { handlerRef.current = handler; });
  const value = (location.state as Record<string, unknown> | null)?.[key];
  useEffect(() => {
    if (value == null || value === false || !ready || handled.current === location.key) return;
    handled.current = location.key;
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    handlerRef.current(value as T);
  }, [value, ready, location.key, location.pathname, location.search, navigate]);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/stores/theme.test.ts src/utils/platform.test.ts src/hooks/useRouteIntent.test.tsx`
Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/stores/theme.ts frontend/src/stores/theme.test.ts frontend/src/stores/quickActions.ts frontend/src/utils/platform.ts frontend/src/utils/platform.test.ts frontend/src/hooks/useRouteIntent.ts frontend/src/hooks/useRouteIntent.test.tsx
git commit -m "feat(shell): shared theme and quick-actions state, shortcut label, route intents" -- frontend/src/stores/theme.ts frontend/src/stores/theme.test.ts frontend/src/stores/quickActions.ts frontend/src/utils/platform.ts frontend/src/utils/platform.test.ts frontend/src/hooks/useRouteIntent.ts frontend/src/hooks/useRouteIntent.test.tsx
```

---
### Task 7: Backend `GET /api/v1/products/search`

**Files:**
- Modify: `backend/app/schemas/product.py` (append), `backend/app/routers/products.py` (new route declared after `list_products`, before `GET /{product_id}`)
- Create: `backend/tests/test_catalog_search.py`

**Interfaces:**
- Produces: `GET /api/v1/products/search?q=<2–64 chars>&limit=<1–20, default 5>` → `{"skus": [{"id","sku_code","product_id","product_name","is_active"}], "products": [{"id","name","external_id","category","sku_count"}]}`. Task 8 consumes this exact shape.

- [ ] **Step 1: Write the failing tests** at `backend/tests/test_catalog_search.py`:

```python
"""Quick actions search: SKUs and products by code, name or external id, tenant-scoped (spec §10)."""
import uuid

from sqlalchemy import text

URL = "/api/v1/products/search"


async def _product(db_session, tenant, name, *, external_id=None, industry="fashion"):
    pid = uuid.uuid4()
    await db_session.execute(text(
        "INSERT INTO products (id,tenant_id,industry,name,category,status,external_id) "
        "VALUES (:p,:t,:i,:n,'Test','active',:e)"),
        {"p": pid, "t": tenant, "i": industry, "n": name, "e": external_id})
    return pid


async def _sku(db_session, tenant, product_id, code, *, external_id=None, industry="fashion", active=True):
    await db_session.execute(text(
        "INSERT INTO skus (id,tenant_id,product_id,industry,sku_code,external_id,is_active) "
        "VALUES (:s,:t,:p,:i,:c,:e,:a)"),
        {"s": uuid.uuid4(), "t": tenant, "p": product_id, "i": industry, "c": code, "e": external_id, "a": active})


async def test_finds_skus_by_code_product_name_and_external_id(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    kurta = await _product(db_session, tenant, "Kurta Indigo", external_id="PRD-104")
    await _sku(db_session, tenant, kurta, "KUR-104-M")
    await _sku(db_session, tenant, kurta, "KUR-104-L", external_id="EXT-77", active=False)
    shirt = await _product(db_session, tenant, "Linen Shirt")
    await _sku(db_session, tenant, shirt, "SHT-001")
    await db_session.commit()

    by_name = (await client.get(URL, params={"q": "kurta"}, headers=headers)).json()
    assert {s["sku_code"] for s in by_name["skus"]} == {"KUR-104-M", "KUR-104-L"}
    assert {s["product_name"] for s in by_name["skus"]} == {"Kurta Indigo"}
    assert [(p["name"], p["sku_count"]) for p in by_name["products"]] == [("Kurta Indigo", 2)]

    by_code = (await client.get(URL, params={"q": "sht-0"}, headers=headers)).json()
    assert [s["sku_code"] for s in by_code["skus"]] == ["SHT-001"]

    by_external = (await client.get(URL, params={"q": "ext-77"}, headers=headers)).json()
    assert [(s["sku_code"], s["is_active"]) for s in by_external["skus"]] == [("KUR-104-L", False)]
    product_external = (await client.get(URL, params={"q": "prd-104"}, headers=headers)).json()
    assert [p["external_id"] for p in product_external["products"]] == ["PRD-104"]


async def test_exact_then_prefix_then_contains(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    pid = await _product(db_session, tenant, "Tee")
    for code in ["XAB-1", "AB-10", "AB-1"]:
        await _sku(db_session, tenant, pid, code)
    await db_session.commit()
    body = (await client.get(URL, params={"q": "ab-1"}, headers=headers)).json()
    assert [s["sku_code"] for s in body["skus"]] == ["AB-1", "AB-10", "XAB-1"]


async def test_wildcards_are_literal(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    pid = await _product(db_session, tenant, "Sale 50% off")
    await _sku(db_session, tenant, pid, "A_B")
    await _sku(db_session, tenant, pid, "AXB")
    await db_session.commit()
    body = (await client.get(URL, params={"q": "a_b"}, headers=headers)).json()
    assert [s["sku_code"] for s in body["skus"]] == ["A_B"]
    body = (await client.get(URL, params={"q": "50%"}, headers=headers)).json()
    assert [p["name"] for p in body["products"]] == ["Sale 50% off"]


async def test_rejects_short_queries_and_caps_the_limit(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    pid = await _product(db_session, tenant, "Bulk")
    await db_session.execute(text(
        "INSERT INTO skus (id,tenant_id,product_id,industry,sku_code) "
        "SELECT gen_random_uuid(),:t,:p,'fashion','BULK-' || n FROM generate_series(1,30) n"),
        {"t": tenant, "p": pid})
    await db_session.commit()
    assert (await client.get(URL, params={"q": " b "}, headers=headers)).status_code == 422
    assert (await client.get(URL, params={"q": "bulk", "limit": 21}, headers=headers)).status_code == 422
    body = (await client.get(URL, params={"q": "bulk", "limit": 20}, headers=headers)).json()
    assert len(body["skus"]) == 20


async def test_never_returns_another_tenants_rows(client, db_session, signed_in_workspace):
    mine, headers = await signed_in_workspace()
    theirs, _ = await signed_in_workspace()
    other = await _product(db_session, theirs, "Secret Kurta", external_id="SECRET")
    await _sku(db_session, theirs, other, "SECRET-1")
    await db_session.commit()
    body = (await client.get(URL, params={"q": "secret"}, headers=headers)).json()
    assert body == {"skus": [], "products": []}


async def test_stays_inside_the_active_industry(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace("fashion")
    other_industry = await _product(db_session, tenant, "Kurta Tablets", industry="pharma")
    await _sku(db_session, tenant, other_industry, "KURTA-PH", industry="pharma")
    await db_session.commit()
    body = (await client.get(URL, params={"q": "kurta"}, headers=headers)).json()
    assert body == {"skus": [], "products": []}
```

If the database refuses the pharma rows in `test_stays_inside_the_active_industry` (an industry-scope constraint), that is the same guarantee enforced lower down. Replace the insert with a `pytest.raises` around it, assert the refusal, and record the adaptation.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd backend && uv run pytest tests/test_catalog_search.py -q`
Expected: FAIL. The path is matched by `GET /products/{product_id}` and returns 404 (Product), so the assertions fail.

- [ ] **Step 3: Implement.**

Append to `backend/app/schemas/product.py`:

```python
class CatalogSearchSku(BaseModel):
    id: uuid.UUID
    sku_code: str
    product_id: uuid.UUID
    product_name: str
    is_active: bool


class CatalogSearchProduct(BaseModel):
    id: uuid.UUID
    name: str
    external_id: str | None
    category: str
    sku_count: int


class CatalogSearchOut(BaseModel):
    skus: list[CatalogSearchSku]
    products: list[CatalogSearchProduct]
```

In `backend/app/routers/products.py`:
- change the imports to `from fastapi import APIRouter, HTTPException, Query, Request` and `from sqlalchemy import case, func, or_, select`
- extend the schema import with `CatalogSearchOut, CatalogSearchProduct, CatalogSearchSku`
- add, directly after `list_products` and **before** `GET /{product_id}`:

```python
def _like_escape(term: str) -> str:
    """Treat %, _ and \\ in a search term as literal characters."""
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("/search", response_model=CatalogSearchOut)
async def search_catalog(
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    q: Annotated[str, Query(min_length=2, max_length=64)],
    limit: Annotated[int, Query(ge=1, le=20)] = 5,
) -> CatalogSearchOut:
    """Quick actions search (spec §10): SKUs by code, external id or product name; products by name or external id."""
    from app.models.enums import IndustryCode

    term = q.strip()
    if len(term) < 2:
        raise HTTPException(status_code=422, detail="Search needs at least 2 characters")
    contains = f"%{_like_escape(term)}%"
    lowered = term.lower()
    starts = f"{_like_escape(lowered)}%"
    industry = IndustryCode(ctx.code)
    db = request.app.state.db

    async with db.session(str(tenant_id)) as session:
        code = func.lower(Sku.sku_code)
        sku_rows = (await session.execute(
            select(Sku.id, Sku.sku_code, Sku.product_id, Product.name, Sku.is_active)
            .join(Product, Product.id == Sku.product_id)
            .where(
                Sku.tenant_id == tenant_id, Sku.industry == industry,
                or_(Sku.sku_code.ilike(contains, escape="\\"),
                    Sku.external_id.ilike(contains, escape="\\"),
                    Product.name.ilike(contains, escape="\\")),
            )
            .order_by(case((code == lowered, 0), (code.like(starts, escape="\\"), 1), else_=2), Sku.sku_code, Sku.id)
            .limit(limit)
        )).all()

        name = func.lower(Product.name)
        sku_count = (select(func.count(Sku.id)).where(Sku.product_id == Product.id)
                     .correlate(Product).scalar_subquery())
        product_rows = (await session.execute(
            select(Product.id, Product.name, Product.external_id, Product.category, sku_count)
            .where(
                Product.tenant_id == tenant_id, Product.industry == industry,
                or_(Product.name.ilike(contains, escape="\\"), Product.external_id.ilike(contains, escape="\\")),
            )
            .order_by(case((name == lowered, 0), (name.like(starts, escape="\\"), 1), else_=2), Product.name, Product.id)
            .limit(limit)
        )).all()

    return CatalogSearchOut(
        skus=[CatalogSearchSku(id=r[0], sku_code=r[1], product_id=r[2], product_name=r[3], is_active=r[4]) for r in sku_rows],
        products=[CatalogSearchProduct(id=r[0], name=r[1], external_id=r[2], category=r[3], sku_count=r[4]) for r in product_rows],
    )
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd backend && uv run pytest tests/test_catalog_search.py tests/test_catalogue_pagination.py -q`
Expected: all pass (6 new and 2 existing).

- [ ] **Step 5: Lint the backend change**

Run: `cd backend && uv run ruff check app/routers/products.py app/schemas/product.py tests/test_catalog_search.py`
Expected: no findings. Fix any finding the change introduced.

- [ ] **Step 6: Commit**

```bash
git add -- backend/app/routers/products.py backend/app/schemas/product.py backend/tests/test_catalog_search.py
git commit -m "feat(api): search SKUs and products for quick actions" -- backend/app/routers/products.py backend/app/schemas/product.py backend/tests/test_catalog_search.py
```

---

### Task 8: Quick actions modal

**Files:**
- Modify: `src/api/products.ts` (append `catalogApi` and types)
- Create: `src/hooks/useCatalogSearch.ts`, `src/components/layout/QuickActions.tsx`, `src/components/layout/QuickActions.test.tsx`

**Interfaces:**
- Consumes: `allDestinations` (Task 5), `useQuickActions`, `useTheme` (Task 6), `useSidebarStore`, `useDialogFocus`, the Task 7 endpoint.
- Produces:
  - `catalogApi.search(q: string, signal?: AbortSignal): Promise<CatalogSearchResult>`
  - `useCatalogSearch(query: string, delay?: number): { status: "idle" | "loading" | "error" | "done"; result: CatalogSearchResult | null }`
  - `<QuickActions />`: owns the global Ctrl/⌘K listener and renders the dialog while `useQuickActions().open`
  - router intents: `{ autoRun: true }` → `/workspace/forecasts/hybrid`; `{ refreshBrief: true }` → `/workspace`; `{ openConnector: "csv_upload" }` → `/workspace/integrations`

- [ ] **Step 1: Write the failing test** at `src/components/layout/QuickActions.test.tsx`:

```tsx
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ search: vi.fn(), logout: vi.fn() }));
vi.mock("@/api/products", () => ({ catalogApi: { search: api.search } }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ logout: api.logout }) }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

import { QuickActions } from "./QuickActions";
import { useQuickActions } from "@/stores/quickActions";
import { useTheme } from "@/stores/theme";

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname}{location.state ? ` ${JSON.stringify(location.state)}` : ""}</p>;
}
const mount = () => render(
  <MemoryRouter initialEntries={["/workspace"]}>
    <button type="button">Opener</button>
    <Routes><Route path="*" element={<Where />} /></Routes>
    <QuickActions />
  </MemoryRouter>,
);
const open = () => act(() => useQuickActions.getState().setOpen(true));
const dialog = () => screen.getByRole("dialog", { name: "Quick actions" });
const input = () => screen.getByRole("combobox", { name: /Search pages/ });
const activeOption = () => document.getElementById(input().getAttribute("aria-activedescendant") ?? "");

beforeEach(() => {
  api.search.mockReset();
  api.logout.mockReset();
  useQuickActions.setState({ open: false });
  useTheme.setState({ dark: false });
});

it("opens with Ctrl K, and closes with ⌘K", () => {
  mount();
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  expect(dialog()).toBeInTheDocument();
  fireEvent.keyDown(window, { key: "K", metaKey: true });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("starts with actions then pages, with the field focused and the first action active", async () => {
  mount();
  open();
  await waitFor(() => expect(input()).toHaveFocus());
  expect(within(dialog()).getAllByRole("group").map((g) => g.getAttribute("aria-label"))).toEqual(["Actions", "Go to"]);
  expect(activeOption()).toHaveTextContent("Run hybrid forecast");
});

it("closes on Escape and returns focus to where it was", async () => {
  mount();
  const opener = screen.getByRole("button", { name: "Opener" });
  opener.focus();
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  await waitFor(() => expect(input()).toHaveFocus());
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(opener).toHaveFocus();
});

it("wraps around with the arrow keys", () => {
  mount();
  open();
  fireEvent.keyDown(input(), { key: "ArrowUp" });
  expect(activeOption()).toHaveTextContent("Profile");
  fireEvent.keyDown(input(), { key: "ArrowDown" });
  expect(activeOption()).toHaveTextContent("Run hybrid forecast");
});

it("opens a page with Enter", async () => {
  api.search.mockResolvedValue({ skus: [], products: [] });
  mount();
  open();
  fireEvent.change(input(), { target: { value: "shortage" } });
  expect(activeOption()).toHaveTextContent("Shortage alerts");
  fireEvent.keyDown(input(), { key: "Enter" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByTestId("where")).toHaveTextContent("/workspace/alerts");
});

it("never searches the catalogue for a single character", async () => {
  mount();
  open();
  fireEvent.change(input(), { target: { value: "k" } });
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(api.search).not.toHaveBeenCalled();
});

it("finds SKUs and products after a short pause, sending only the latest query", async () => {
  api.search.mockResolvedValue({
    skus: [{ id: "s1", sku_code: "KUR-104-M", product_id: "p1", product_name: "Kurta Indigo", is_active: true }],
    products: [{ id: "p1", name: "Kurta Indigo", external_id: "PRD-104", category: "Kurtas", sku_count: 4 }],
  });
  mount();
  open();
  fireEvent.change(input(), { target: { value: "ku" } });
  fireEvent.change(input(), { target: { value: "kurt" } });
  const skus = await screen.findByRole("group", { name: "SKUs" });
  expect(api.search).toHaveBeenCalledTimes(1);
  expect(api.search).toHaveBeenCalledWith("kurt", expect.any(AbortSignal));
  expect(within(skus).getByRole("option")).toHaveTextContent("KUR-104-M");
  expect(within(screen.getByRole("group", { name: "Products" })).getByRole("option")).toHaveTextContent("PRD-104 · 4 SKUs");
  fireEvent.keyDown(input(), { key: "Enter" });
  expect(screen.getByTestId("where")).toHaveTextContent("/workspace/skus/s1");
});

it("says search is unavailable instead of claiming there are no matches", async () => {
  api.search.mockRejectedValue(new Error("down"));
  mount();
  open();
  fireEvent.change(input(), { target: { value: "kurt" } });
  expect(await screen.findByText("SKU and product search is unavailable. Pages and actions still work.")).toBeInTheDocument();
  expect(screen.queryByText(/No SKU or product matches/)).not.toBeInTheDocument();
});

it("says plainly when nothing in the catalogue matches", async () => {
  api.search.mockResolvedValue({ skus: [], products: [] });
  mount();
  open();
  fireEvent.change(input(), { target: { value: "zzzz" } });
  expect(await screen.findByText("No SKU or product matches “zzzz”.")).toBeInTheDocument();
});

it("runs each action", () => {
  mount();
  const run = (label: RegExp) => { open(); fireEvent.click(screen.getByRole("option", { name: label })); };
  run(/Run hybrid forecast/);
  expect(screen.getByTestId("where")).toHaveTextContent('/workspace/forecasts/hybrid {"autoRun":true}');
  run(/Upload sales data/);
  expect(screen.getByTestId("where")).toHaveTextContent('/workspace/integrations {"openConnector":"csv_upload"}');
  run(/Refresh dashboard brief/);
  expect(screen.getByTestId("where")).toHaveTextContent('/workspace {"refreshBrief":true}');
  run(/Switch to dark mode/);
  expect(useTheme.getState().dark).toBe(true);
  run(/Sign out/);
  expect(screen.getByTestId("where")).toHaveTextContent("/login");
  expect(api.logout).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run src/components/layout/QuickActions.test.tsx`
Expected: FAIL with "Failed to resolve import ./QuickActions".

- [ ] **Step 3: Implement.**

Append to `src/api/products.ts`:

```ts
export interface CatalogSearchSku { id: string; sku_code: string; product_id: string; product_name: string; is_active: boolean }
export interface CatalogSearchProduct { id: string; name: string; external_id: string | null; category: string; sku_count: number }
export interface CatalogSearchResult { skus: CatalogSearchSku[]; products: CatalogSearchProduct[] }

/** Quick actions search (GET /products/search). Tenant- and industry-scoped on the server. */
export const catalogApi = {
  search: (q: string, signal?: AbortSignal) =>
    apiClient.get<CatalogSearchResult>("/products/search", { params: { q, limit: 5 }, signal }).then((r) => r.data),
};
```

`src/hooks/useCatalogSearch.ts`:

```ts
import { useEffect, useState } from "react";
import { catalogApi, type CatalogSearchResult } from "@/api/products";

export interface CatalogSearchState { status: "idle" | "loading" | "error" | "done"; result: CatalogSearchResult | null }

/** Debounced, abortable SKU and product search. Fewer than 2 characters never sends a request. */
export function useCatalogSearch(query: string, delay = 200): CatalogSearchState {
  const term = query.trim();
  const [state, setState] = useState<CatalogSearchState>({ status: "idle", result: null });
  useEffect(() => {
    if (term.length < 2) { setState({ status: "idle", result: null }); return; }
    const controller = new AbortController();
    setState({ status: "loading", result: null });
    const timer = window.setTimeout(() => {
      catalogApi.search(term, controller.signal)
        .then((result) => { if (!controller.signal.aborted) setState({ status: "done", result }); })
        .catch(() => { if (!controller.signal.aborted) setState({ status: "error", result: null }); });
    }, delay);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [term, delay]);
  return state;
}
```

`src/components/layout/QuickActions.tsx`:

```tsx
import clsx from "clsx";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { allDestinations } from "@/config/navigation";
import { useCatalogSearch } from "@/hooks/useCatalogSearch";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useDialogFocus } from "@/components/ui/useDialogFocus";
import { useAuthStore } from "@/stores/auth";
import { useQuickActions } from "@/stores/quickActions";
import { useSidebarStore } from "@/stores/sidebar";
import { useTheme } from "@/stores/theme";
import {
  Boxes, ChevronLeft, ChevronRight, LogOut, Moon, Package, Play, RefreshCw, Search, Sun, Upload, type AppIcon,
} from "@/components/ui/icons";

interface QuickItem { id: string; label: string; hint?: string; meta?: string; icon: AppIcon; keywords?: string[]; run: () => void }
interface QuickSection { id: string; label: string; items: QuickItem[] }

const KBD = "rounded-md border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-content-muted";

function Highlight({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query) : -1;
  if (at < 0) return <>{text}</>;
  return <>{text.slice(0, at)}<mark className="rounded bg-accent-soft px-0.5 text-inherit">{text.slice(at, at + query.length)}</mark>{text.slice(at + query.length)}</>;
}

/** Ctrl/⌘K anywhere in the workspace opens quick actions (spec §5.4). */
export function QuickActions() {
  const open = useQuickActions((s) => s.open);
  const setOpen = useQuickActions((s) => s.setOpen);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        useQuickActions.getState().toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return open ? <QuickActionsDialog onClose={() => setOpen(false)} /> : null;
}

function QuickActionsDialog({ onClose }: { onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useDialogFocus(true, onClose, panel);
  const navigate = useNavigate();
  const industry = useWorkspaceIndustry();
  const { logout } = useAuthStore();
  const dark = useTheme((s) => s.dark);
  const collapsed = useSidebarStore((s) => s.collapsed);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const search = useCatalogSearch(query);
  const listId = useId();
  const q = query.trim().toLowerCase();
  const searching = q.length >= 2;

  const go = (to: string, state?: Record<string, unknown>) => () => navigate(to, state ? { state } : undefined);
  const actions: QuickItem[] = [
    { id: "action:run-hybrid", label: "Run hybrid forecast", hint: "Adjust the forecast with the latest market trends (a scenario)", icon: Play, keywords: ["scenario", "trends"], run: go("/workspace/forecasts/hybrid", { autoRun: true }) },
    { id: "action:refresh-brief", label: "Refresh dashboard brief", hint: "Reload decisions, stock and the forecast", icon: RefreshCw, keywords: ["reload"], run: go("/workspace", { refreshBrief: true }) },
    { id: "action:upload-sales", label: "Upload sales data", hint: "CSV or Excel", icon: Upload, keywords: ["import", "csv", "excel", "file"], run: go("/workspace/integrations", { openConnector: "csv_upload" }) },
    { id: "action:theme", label: dark ? "Switch to light mode" : "Switch to dark mode", icon: dark ? Sun : Moon, keywords: ["theme", "appearance"], run: () => useTheme.getState().toggle() },
    { id: "action:rail", label: collapsed ? "Expand navigation" : "Collapse navigation", icon: collapsed ? ChevronRight : ChevronLeft, keywords: ["sidebar"], run: () => useSidebarStore.getState().toggle() },
    { id: "action:sign-out", label: "Sign out", icon: LogOut, keywords: ["log out", "logout"], run: () => { navigate("/login", { replace: true }); void logout(); } },
  ];
  const pages: QuickItem[] = allDestinations(industry).map((d) => ({ id: `page:${d.id}`, label: d.label, meta: d.groupLabel, icon: d.icon, keywords: d.keywords, run: go(d.to) }));
  const matches = (item: QuickItem) => !q || item.label.toLowerCase().includes(q) || (item.keywords ?? []).some((k) => k.toLowerCase().includes(q));
  const skuItems: QuickItem[] = (search.result?.skus ?? []).map((s) => ({
    id: `sku:${s.id}`, label: s.sku_code, hint: s.is_active ? s.product_name : `${s.product_name} · inactive`, meta: "SKU", icon: Package, run: go(`/workspace/skus/${s.id}`),
  }));
  const productItems: QuickItem[] = (search.result?.products ?? []).map((p) => ({
    id: `product:${p.id}`, label: p.name, hint: [p.external_id, `${p.sku_count} SKU${p.sku_count === 1 ? "" : "s"}`].filter(Boolean).join(" · "), meta: "Product", icon: Boxes, run: go(`/workspace/products/${p.id}`),
  }));
  const sections: QuickSection[] = (searching
    ? [{ id: "skus", label: "SKUs", items: skuItems }, { id: "products", label: "Products", items: productItems },
       { id: "pages", label: "Go to", items: pages.filter(matches) }, { id: "actions", label: "Actions", items: actions.filter(matches) }]
    : [{ id: "actions", label: "Actions", items: actions.filter(matches) }, { id: "pages", label: "Go to", items: pages.filter(matches) }]
  ).filter((section) => section.items.length > 0);
  const flat = sections.flatMap((section) => section.items);
  const current = flat.length ? Math.min(active, flat.length - 1) : -1;
  const optionId = (item: QuickItem) => `${listId}-${item.id.replace(/[^\w-]/g, "_")}`;
  const choose = (item: QuickItem) => { onClose(); item.run(); };

  const status = searching
    ? search.status === "loading" ? "Searching SKUs and products…"
      : search.status === "error" ? "SKU and product search is unavailable. Pages and actions still work."
      : search.status === "done" && !skuItems.length && !productItems.length ? `No SKU or product matches “${query.trim()}”.`
      : null
    : q && !flat.length ? `Nothing matches “${query.trim()}”.` : null;
  const announcement = !searching ? "" : search.status === "error" ? "Search unavailable"
    : search.status === "done" ? `${flat.length} result${flat.length === 1 ? "" : "s"}` : "";

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-start justify-center px-4 pt-[12vh]">
      <div aria-hidden="true" className="absolute inset-0 bg-[rgb(20_24_40/0.18)] animate-fade-in" onClick={onClose} />
      <div ref={panel} role="dialog" aria-modal="true" aria-label="Quick actions"
        className="surface-glass-strong relative flex max-h-[76vh] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl animate-slide-up">
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search size={18} aria-hidden="true" className="shrink-0 text-content-subtle" />
          <input
            role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
            aria-activedescendant={current >= 0 ? optionId(flat[current]) : undefined}
            aria-label="Search pages, SKUs, products or actions" placeholder="Search pages, SKUs, products or actions…"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setActive(0); }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") { event.preventDefault(); if (flat.length) setActive((current + 1) % flat.length); }
              else if (event.key === "ArrowUp") { event.preventDefault(); if (flat.length) setActive((current - 1 + flat.length) % flat.length); }
              else if (event.key === "Enter") { event.preventDefault(); if (current >= 0) choose(flat[current]); }
            }}
            className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-content outline-none placeholder:text-content-subtle"
          />
          <kbd className={KBD}>Esc</kbd>
        </div>
        <div id={listId} role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto p-2">
          {sections.map((section) => (
            <div key={section.id} role="group" aria-label={section.label}>
              <p aria-hidden="true" className="px-3 pb-1 pt-3 text-[11px] font-semibold text-content-subtle">{section.label}</p>
              {section.items.map((item) => {
                const index = flat.indexOf(item);
                const selected = index === current;
                const Icon = item.icon;
                return (
                  <div key={item.id} id={optionId(item)} role="option" aria-selected={selected}
                    onMouseMove={() => { if (!selected) setActive(index); }}
                    onClick={() => choose(item)}
                    className={clsx("flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-content", selected && "bg-accent-soft")}>
                    <span className={clsx("grid h-8 w-8 shrink-0 place-items-center rounded-lg", selected ? "bg-accent text-accent-fg" : "bg-surface-3 text-content-muted")}>
                      <Icon size={16} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium"><Highlight text={item.label} query={q} /></span>
                      {item.hint && <span className="block truncate text-xs text-content-subtle"><Highlight text={item.hint} query={q} /></span>}
                    </span>
                    {item.meta && <span className="shrink-0 text-xs text-content-subtle">{item.meta}</span>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        {status && <p className="border-t border-line px-4 py-2.5 text-xs text-content-muted">{status}</p>}
        <div className="flex items-center gap-4 border-t border-line px-4 py-2.5 text-xs text-content-subtle">
          <span><kbd className={KBD}>↑</kbd> <kbd className={KBD}>↓</kbd> move</span>
          <span><kbd className={KBD}>↵</kbd> open</span>
          <span><kbd className={KBD}>Esc</kbd> close</span>
        </div>
        <p role="status" aria-live="polite" className="sr-only">{announcement}</p>
      </div>
    </div>,
    document.body,
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/components/layout/QuickActions.test.tsx`
Expected: PASS (10 tests). If "wraps around" fails because the last destination is not "Profile", read `HIDDEN_ROUTES` and assert its last label. The intent is wrap-around, not a specific page.

- [ ] **Step 5: Typecheck and lint**

Run: `npm run typecheck && npx eslint src/components/layout/QuickActions.tsx src/hooks/useCatalogSearch.ts src/api/products.ts`
Expected: clean.

- [ ] **Step 6: Commit**

```bash
git add -- frontend/src/api/products.ts frontend/src/hooks/useCatalogSearch.ts frontend/src/components/layout/QuickActions.tsx frontend/src/components/layout/QuickActions.test.tsx
git commit -m "feat(shell): Ctrl/Cmd K quick actions with SKU and product search" -- frontend/src/api/products.ts frontend/src/hooks/useCatalogSearch.ts frontend/src/components/layout/QuickActions.tsx frontend/src/components/layout/QuickActions.test.tsx
```

---

### Task 9: Shell: app wash, floating top bar, search box, breadcrumbs

**Files:**
- Create: `src/components/layout/SearchTrigger.tsx`
- Modify (in-flight, do not commit): `src/components/layout/AppShell.tsx`, `AppShell.test.tsx`, `TopBar.tsx`, `TopBar.test.tsx`

**Interfaces:**
- Consumes: `breadcrumbsFor` (Task 5), `useTheme`/`applyTheme`, `useQuickActions`, `shortcutLabel` (Task 6), `QuickActions` (Task 8).
- Produces: `<SearchTrigger />`, a button named "Search or jump to". `AppShell` mounts `<QuickActions />` once and paints `.app-wash`.

- [ ] **Step 1: Write the failing tests.** Add to `src/components/layout/TopBar.test.tsx`:
  - import `useTheme` from `@/stores/theme`, `useQuickActions` from `@/stores/quickActions`, and `MemoryRouter`'s `initialEntries`
  - extend `beforeEach` with `useTheme.setState({ dark: false }); useQuickActions.setState({ open: false });`

```tsx
it("offers a small search box with the platform shortcut that opens quick actions", () => {
  mount();
  const search = screen.getByRole("button", { name: "Search or jump to" });
  expect(within(search).getByText("Ctrl K")).toBeInTheDocument();
  fireEvent.click(search);
  expect(useQuickActions.getState().open).toBe(true);
});

it("builds the breadcrumb trail from the navigation config", () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/workspace/alerts"]}><TopBar /></MemoryRouter></QueryClientProvider>);
  expect(screen.getByRole("link", { name: "Inventory" })).toHaveAttribute("href", "/workspace/inventory");
  expect(screen.getByText("Shortage alerts")).toBeInTheDocument();
});

it("keeps sign out inside the profile menu", () => {
  mount();
  expect(screen.queryByRole("button", { name: /Sign out/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open profile menu" }));
  expect(screen.getByRole("button", { name: /Sign out/ })).toBeInTheDocument();
});
```

Add to `src/components/layout/AppShell.test.tsx` (inside its existing render setup):

```tsx
it("paints the static app wash behind the shell and mounts quick actions", () => {
  // render the shell exactly as the existing tests in this file do
  expect(document.querySelector(".app-wash")).toHaveAttribute("aria-hidden", "true");
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  expect(screen.getByRole("dialog", { name: "Quick actions" })).toBeInTheDocument();
});
```

Reuse the file's existing render helper and mocks. If they do not mock `@/api/products`, add `vi.mock("@/api/products", () => ({ catalogApi: { search: vi.fn() } }))`.

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run src/components/layout/TopBar.test.tsx src/components/layout/AppShell.test.tsx`
Expected: FAIL. There is no "Search or jump to" button and no `.app-wash`.

- [ ] **Step 3: Implement.**

`src/components/layout/SearchTrigger.tsx`:

```tsx
import { Search } from "@/components/ui/icons";
import { useQuickActions } from "@/stores/quickActions";
import { isApplePlatform, shortcutLabel } from "@/utils/platform";

/** The top bar's small search box (spec §5.3). It opens quick actions; it is not a field itself. */
export function SearchTrigger() {
  const setOpen = useQuickActions((s) => s.setOpen);
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-label="Search or jump to"
      aria-haspopup="dialog"
      aria-keyshortcuts={isApplePlatform() ? "Meta+K" : "Control+K"}
      className="focus-ring inline-flex h-9 min-w-9 items-center gap-2 rounded-xl border border-line bg-surface/60 px-2.5 text-sm text-content-subtle transition-colors duration-fast ease-standard hover:border-line-strong hover:text-content md:w-56 lg:w-60"
    >
      <Search size={15} aria-hidden="true" />
      <span className="hidden md:inline">Search or jump to…</span>
      <kbd className="ml-auto hidden rounded-md border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-content-muted md:inline">{shortcutLabel("K")}</kbd>
    </button>
  );
}
```

In `TopBar.tsx`:
1. Imports: add `import { breadcrumbsFor } from "@/config/navigation";`, `import { applyTheme, useTheme } from "@/stores/theme";`, and `import { SearchTrigger } from "./SearchTrigger";`. Remove `Button` if it becomes unused.
2. Replace the `darkMode` `useState` and its `useEffect` with:
   ```tsx
   const darkMode = useTheme((s) => s.dark);
   const setDarkMode = useTheme((s) => s.setDark);
   useEffect(() => { applyTheme(darkMode); }, [darkMode]);
   ```
   The profile toggle keeps calling `setDarkMode(!darkMode)`.
3. Delete the whole `getBreadcrumbs` function. In the JSX, map `breadcrumbsFor(location.pathname)` with the existing crumb markup: a crumb with `href` renders a `Link`; the last renders the bold current label.
4. Header `className` becomes:
   `"relative z-30 mx-2.5 mt-2.5 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-1.5 surface-glass md:px-4"`
5. In the right-hand controls, put `<SearchTrigger />` first. Delete the vertical divider, the role `<span>` chip (the role already shows in the profile popover's "Security Role" row), and the ghost **Sign out** `<Button>` at the end (Sign out stays in the popover).
6. Profile popover panel: replace `border border-line bg-surface shadow-lg` with `surface-glass-strong`.

In `AppShell.tsx`:
1. `import { QuickActions } from "@/components/layout/QuickActions";`
2. Root `className`: remove `bg-canvas`.
3. Replace `<div className="motion-bg" />` with `<div className="app-wash" aria-hidden="true" />`.
4. The main column `div#app-main-column` gains `relative z-10`.
5. `main` padding becomes `px-4 pb-6 pt-4 md:px-6 lg:px-5 lg:pt-4` (the top bar now floats with its own margin).
6. Render `<QuickActions />` as the last child of the root `div`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/components/layout`
Expected: TopBar, AppShell and QuickActions pass. Update the existing TopBar test that clicked "Switch to dark mode": it still passes once `beforeEach` resets `useTheme`.

- [ ] **Step 5: Commit the new file only**

```bash
git add -- frontend/src/components/layout/SearchTrigger.tsx
git commit -m "feat(shell): small top-bar search box with its shortcut" -- frontend/src/components/layout/SearchTrigger.tsx
```
Add `AppShell.tsx`, `AppShell.test.tsx`, `TopBar.tsx` and `TopBar.test.tsx` to "Uncommitted edits".

---

### Task 10: Sidebar: grouped, labelled, folded

**Files:**
- Modify (in-flight, do not commit): `src/components/layout/Sidebar.tsx`, `src/components/layout/Sidebar.test.tsx`, `src/styles/index.css` (`.sanket-sidebar` rule)

**Interfaces:**
- Consumes: `navForIndustry`, `leafActive`, `NavEntry`, `NavLeaf` (Task 5).
- Produces: sidebar entries driven by config. Parents are `button[aria-expanded]` and leaves are links with `aria-current="page"`. The collapsed-rail pop-out opens on hover and focus.

- [ ] **Step 1: Write the failing tests.** In `Sidebar.test.tsx`:
- add `import { decisionsApi } from "@/api/decisions";` (already mocked at the top of the file)
- replace the test `"lists every navigation section in full"` (Plan/Stock/Measure/Data) and the test `"lists Hybrid Forecasts directly after Forecasts in the Plan group"` with:

```tsx
describe("Sidebar groups", () => {
  beforeEach(() => { setViewport(true); localStorage.clear(); useSidebarStore.setState({ collapsed: false, mobileOpen: false }); });
  const renderAt = (path: string) => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}><Sidebar /></MemoryRouter>
    </QueryClientProvider>,
  );

  it("labels the groups and leads with forecasting", () => {
    renderAt("/workspace");
    for (const label of ["Forecasting", "Stock", "Insights"]) expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getAllByRole("link").slice(0, 4).map((a) => a.textContent)).toEqual(["Dashboard", "Forecasts", "Buying sheet", "Decisions"]);
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("aria-current", "page");
  });

  it("opens the group of the page you are on and marks the page", () => {
    renderAt("/workspace/alerts");
    expect(screen.getByRole("button", { name: /Inventory/ })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Shortage alerts" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: /Catalog/ })).toHaveAttribute("aria-expanded", "false");
  });

  it("toggles a folded group and remembers it", () => {
    renderAt("/workspace");
    expect(screen.queryByRole("link", { name: "SKUs" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Catalog/ }));
    expect(screen.getByRole("link", { name: "SKUs" })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("sanket.nav.open") ?? "[]")).toContain("catalog");
  });

  it("keeps Hybrid inside the Forecasts page, not the sidebar", () => {
    renderAt("/workspace/forecasts/hybrid");
    expect(screen.getByRole("link", { name: "Forecasts" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("link", { name: /Hybrid/ })).not.toBeInTheDocument();
  });

  it("shows the shortage risk count on the Inventory group", async () => {
    vi.mocked(decisionsApi.list).mockResolvedValueOnce({ decisions: [{ urgency: "critical", inputs: {} }] } as never);
    renderAt("/workspace");
    await waitFor(() => expect(within(screen.getByRole("button", { name: /Inventory/ })).getByLabelText("1 pending")).toBeInTheDocument());
  });

  it("shows a folded group's pages in a pop-out on the collapsed rail", () => {
    useSidebarStore.setState({ collapsed: true });
    renderAt("/workspace");
    const catalog = screen.getByRole("button", { name: "Catalog" });
    act(() => catalog.focus());
    expect(screen.getByRole("link", { name: "Products" })).toBeInTheDocument();
    fireEvent.keyDown(catalog, { key: "Escape" });
    expect(screen.queryByRole("link", { name: "Products" })).not.toBeInTheDocument();
  });
});
```
(Import `within` from Testing Library if the file doesn't already.)

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run src/components/layout/Sidebar.test.tsx`
Expected: the new group tests FAIL, and the existing drawer tests still pass.

- [ ] **Step 3: Implement** in `Sidebar.tsx`. Keep `BuildStamp`, `useIsDesktop`, `FOCUSABLE`, the decisions query, the drawer focus and inert effects, `trapFocus`, swipe-to-close, the backdrop, the logo block and the Collapse button exactly as they are. Replace the rest:

1. Imports. Icons become `ChevronDown, ChevronLeft, ChevronRight, X, type AppIcon` from `@/components/ui/icons` (drop the page icons). Add `import { Link, useLocation } from "react-router-dom";` (drop `NavLink`) and `import { leafActive, navForIndustry, type NavEntry, type NavLeaf } from "@/config/navigation";`.
2. Delete `NavEntry` (local), `NAV_PLAN`, `NAV_STOCK`, `NAV_MEASURE`, `NAV_DATA`, `NavItem`, `SectionLabel`, `visibleSections` and `isPharma`.
3. Add these helpers above `Sidebar`:

```tsx
const OPEN_KEY = "sanket.nav.open";
function readOpenGroups(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch { return []; }
}
function writeOpenGroups(ids: string[]) {
  try { localStorage.setItem(OPEN_KEY, JSON.stringify(ids)); } catch { /* storage blocked: this session still works */ }
}

const CountBadge = ({ count }: { count: number }) => (
  <span className="min-w-5 rounded-full bg-rose-600 px-1.5 py-0.5 text-center font-mono text-[10px] font-bold leading-none text-white" aria-label={`${count} pending`}>
    {count > 99 ? "99+" : count}
  </span>
);

function NavLeafLink({ leaf, icon: Icon, collapsed = false, nested = false, pathname, badge, onNavigate }: {
  leaf: NavLeaf; icon?: AppIcon; collapsed?: boolean; nested?: boolean; pathname: string; badge?: number; onNavigate?: () => void;
}) {
  const active = leafActive(leaf, pathname);
  return (
    <Link
      to={leaf.to}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? leaf.label : undefined}
      className={clsx(
        "group relative flex items-center rounded-xl text-sm font-medium transition-colors duration-fast ease-standard",
        collapsed ? "mx-auto h-10 w-10 justify-center" : nested ? "w-full gap-2 px-3 py-2" : "w-full gap-3 px-3 py-2.5",
        active ? "bg-accent-soft font-semibold text-accent" : "text-content-muted hover:bg-surface-3/70 hover:text-content",
      )}
    >
      {active && !collapsed && !nested && <span aria-hidden="true" className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-accent" />}
      {Icon && <Icon size={18} aria-hidden="true" className="shrink-0" />}
      {!collapsed && <span className="min-w-0 flex-1 truncate">{leaf.label}</span>}
      {!collapsed && badge ? <CountBadge count={badge} /> : null}
      {collapsed && badge ? <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-600" /> : null}
      {collapsed && (
        <span aria-hidden="true" className="pointer-events-none absolute left-14 z-50 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold text-content opacity-0 transition-all duration-150 surface-glass-strong group-hover:translate-x-1 group-hover:opacity-100">
          {leaf.label}
        </span>
      )}
    </Link>
  );
}

function RailFlyout({ entry, pathname, badge, onNavigate }: { entry: NavEntry; pathname: string; badge?: number; onNavigate?: () => void }) {
  const [open, setOpen] = useState(false);
  const Icon = entry.icon;
  const children = entry.children ?? [];
  const active = children.some((child) => leafActive(child, pathname));
  return (
    <div
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false); }}
      onKeyDown={(event) => { if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); } }}
    >
      <button type="button" aria-label={entry.label} aria-expanded={open} aria-controls={`rail-${entry.id}`} onClick={() => setOpen((value) => !value)}
        className={clsx("relative mx-auto grid h-10 w-10 place-items-center rounded-xl transition-colors duration-fast ease-standard",
          active ? "bg-accent-soft text-accent" : "text-content-muted hover:bg-surface-3/70 hover:text-content")}>
        <Icon size={18} aria-hidden="true" />
        {badge ? <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-600" /> : null}
      </button>
      {open && (
        <div id={`rail-${entry.id}`} className="surface-glass-strong absolute left-full top-0 z-50 ml-3 w-52 rounded-xl p-2">
          <p className="px-2 pb-1 text-[11px] font-semibold text-content-subtle">{entry.label}</p>
          {children.map((child) => <NavLeafLink key={child.id} leaf={child} nested pathname={pathname} onNavigate={onNavigate} />)}
        </div>
      )}
    </div>
  );
}

function NavParent({ entry, collapsed, pathname, badge, open, onToggle, onNavigate }: {
  entry: NavEntry; collapsed: boolean; pathname: string; badge?: number; open: boolean; onToggle: () => void; onNavigate?: () => void;
}) {
  if (collapsed) return <RailFlyout entry={entry} pathname={pathname} badge={badge} onNavigate={onNavigate} />;
  const Icon = entry.icon;
  const children = entry.children ?? [];
  const childActive = children.some((child) => leafActive(child, pathname));
  const expanded = childActive || open;
  return (
    <div>
      <button type="button" aria-expanded={expanded} aria-controls={`nav-${entry.id}`} onClick={() => { if (!childActive) onToggle(); }}
        className={clsx("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors duration-fast ease-standard",
          childActive ? "font-semibold text-content" : "text-content-muted hover:bg-surface-3/70 hover:text-content")}>
        <Icon size={18} aria-hidden="true" className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-left">{entry.label}</span>
        {badge ? <CountBadge count={badge} /> : null}
        <ChevronDown size={14} aria-hidden="true" className={clsx("shrink-0 text-content-subtle transition-transform duration-base ease-standard", !expanded && "-rotate-90")} />
      </button>
      <div id={`nav-${entry.id}`} hidden={!expanded} className="ml-[1.375rem] mt-0.5 space-y-0.5 border-l border-line pl-2.5">
        {children.map((child) => <NavLeafLink key={child.id} leaf={child} nested pathname={pathname} onNavigate={onNavigate} />)}
      </div>
    </div>
  );
}
```

4. Inside `Sidebar`, after the decisions-derived counts:

```tsx
const { pathname } = useLocation();
const groups = navForIndustry(industry);
const [openGroups, setOpenGroups] = useState<string[]>(readOpenGroups);
const toggleGroup = (id: string) => setOpenGroups((ids) => {
  const next = ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id];
  writeOpenGroups(next);
  return next;
});
const badgeFor = (entry: NavEntry) => entry.badge === "decisions" ? openDecisionCount : entry.badge === "risk" ? riskCount : undefined;
const renderEntry = (entry: NavEntry) => entry.children
  ? <NavParent key={entry.id} entry={entry} collapsed={c} pathname={pathname} badge={badgeFor(entry)} open={openGroups.includes(entry.id)} onToggle={() => toggleGroup(entry.id)} onNavigate={closeMobile} />
  : <NavLeafLink key={entry.id} leaf={entry} icon={entry.icon} collapsed={c} pathname={pathname} badge={badgeFor(entry)} onNavigate={closeMobile} />;
```

5. The `<aside>` `className` becomes:

```tsx
className={clsx(
  "flex shrink-0 flex-col transition-all duration-300 ease-in-out",
  "fixed inset-y-0 left-0 z-50 h-screen w-[264px] surface-glass-strong",
  mobileOpen ? "translate-x-0" : "-translate-x-full",
  "lg:relative lg:z-20 lg:my-2.5 lg:ml-2.5 lg:h-[calc(100%-1.25rem)] lg:w-[var(--sb-w)] lg:translate-x-0 lg:rounded-2xl lg:surface-glass",
)}
```
The logo block height goes `h-16` → `h-14` (it lines up with the 56px floating top bar).

6. Replace the `<nav>` and the footer's Settings `NavItem` with:

```tsx
<nav className={clsx("flex-1 px-3 py-2", c ? "overflow-visible" : "overflow-y-auto overflow-x-hidden")}>
  {groups.filter((group) => group.placement === "main").map((group) => (
    <div key={group.id} className="space-y-0.5">
      {group.label && (c
        ? <div aria-hidden="true" className="mx-2 my-2.5 border-t border-line" />
        : <p className="px-3 pb-1.5 pt-4 text-[11px] font-semibold text-content-subtle">{group.label}</p>)}
      {group.entries.map(renderEntry)}
    </div>
  ))}
</nav>

<div className="flex flex-col gap-0.5 border-t border-line p-3">
  {groups.filter((group) => group.placement === "footer").flatMap((group) => group.entries).map(renderEntry)}
  {/* existing Collapse button, unchanged */}
  {!c && <BuildStamp />}
</div>
```

7. In `index.css`, change `.sanket-sidebar { background: var(--surface); border-color: var(--border); }` to `.sanket-sidebar { border-color: var(--border); }`. The aside no longer uses the class, but other references may.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/components/layout/Sidebar.test.tsx`
Expected: all pass, including the mobile drawer tests (focus trap, inert, Escape) that predate this work.

- [ ] **Step 5: Typecheck and lint**

Run: `npm run typecheck && npx eslint src/components/layout/Sidebar.tsx`
Expected: clean.

- [ ] **Step 6: No commit.** `Sidebar.tsx`, `Sidebar.test.tsx` and `index.css` are in-flight. Add them to "Uncommitted edits".

---

### Task 11: Forecast aggregation helpers and `ForecastHero`

**Files:**
- Create: `src/components/charts/forecastAggregate.ts`, `src/components/charts/forecastAggregate.test.ts`, `src/components/forecast/ForecastHero.tsx`, `src/components/forecast/ForecastHero.test.tsx`

**Interfaces:**
- Produces:

```ts
export function aggregateForecast(rows: ForecastRow[]): ForecastRow[];           // sum per forecast_date, sorted
export function busiestWeek(rows: ForecastRow[]): { date: string; units: number } | null;
export function weekStartLabel(date: string): string;                           // "21 Dec"
export interface ChangeDescription { direction: "up" | "down" | "flat" | null; text: string }
export function describeChange(change: number | null, weeks: number, historyFailed: boolean): ChangeDescription;
export function sourceLabel(source?: string | null): string;                    // never assumed
export type HeroState = "ready" | "loading" | "generating" | "failed" | "unavailable" | "empty";
export interface HeroFact { label: string; value: ReactNode | null; note?: ReactNode }
export function ForecastHero(props: ForecastHeroProps): JSX.Element;             // props as in spec §8
```

- [ ] **Step 1: Write the failing tests.**

`src/components/charts/forecastAggregate.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { aggregateForecast, busiestWeek, describeChange, sourceLabel, weekStartLabel } from "./forecastAggregate";

const row = (sku_id: string, forecast_date: string, p50: number) => ({ sku_id, forecast_date, p10: p50 - 1, p50, p90: p50 + 1 });

describe("forecast aggregation", () => {
  it("sums SKUs into one portfolio row per week, in date order", () => {
    expect(aggregateForecast([row("a", "2026-12-28", 5), row("b", "2026-12-21", 10), row("a", "2026-12-21", 5)])).toEqual([
      { sku_id: "portfolio", forecast_date: "2026-12-21", p10: 13, p50: 15, p90: 17 },
      { sku_id: "portfolio", forecast_date: "2026-12-28", p10: 4, p50: 5, p90: 6 },
    ]);
  });

  it("finds the busiest week", () => {
    expect(busiestWeek([row("p", "2026-12-14", 9), row("p", "2026-12-21", 30), row("p", "2026-12-28", 12)])).toEqual({ date: "2026-12-21", units: 30 });
    expect(busiestWeek([])).toBeNull();
  });

  it("labels a Monday week start the way people say it", () => {
    expect(weekStartLabel("2026-12-21")).toBe("21 Dec");
  });

  it("describes change in plain words, and never invents a comparison", () => {
    expect(describeChange(0.08, 12, false)).toEqual({ direction: "up", text: "8% more than the last 12 recorded weeks." });
    expect(describeChange(-0.2, 1, false)).toEqual({ direction: "down", text: "20% fewer than the last 1 recorded week." });
    expect(describeChange(0.004, 12, false).direction).toBe("flat");
    expect(describeChange(null, 12, false).text).toBe("Not enough recorded history to compare.");
    expect(describeChange(0.3, 12, true).text).toBe("Recorded history unavailable to compare.");
  });

  it("names the source honestly", () => {
    expect(sourceLabel(undefined)).toBe("Source not recorded");
    expect(sourceLabel("hybrid-trend-fused")).toBe("Hybrid trend-adjusted");
    expect(sourceLabel("chronos_zero_shot")).toBe("Chronos zero-shot");
  });
});
```

`src/components/forecast/ForecastHero.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ForecastHero } from "./ForecastHero";

it("states the forecast as a plain sentence with the units first", () => {
  render(<ForecastHero sourceLabel="Chronos zero-shot" state="ready" units={14199.6} weeks={12}
    lede="8% more than the last 12 recorded weeks." facts={[{ label: "Busiest week", value: "1,640 units", note: "w/c 22 Dec" }]} />);
  expect(screen.getByRole("heading", { level: 3, name: "About 14,200 units will sell in the next 12 weeks" })).toBeInTheDocument();
  expect(screen.getByText("Chronos zero-shot")).toBeInTheDocument();
  expect(screen.getByText("1,640 units")).toBeInTheDocument();
});

it("words a trend scenario as conditional", () => {
  render(<ForecastHero variant="scenario" sourceLabel="Hybrid trend-adjusted" state="ready" units={1200} weeks={12} facts={[]} />);
  expect(screen.getByRole("heading", { level: 3, name: "About 1,200 units in the next 12 weeks if recent trends hold" })).toBeInTheDocument();
});

for (const state of ["loading", "generating", "failed", "unavailable", "empty"] as const) {
  it(`never shows a number while ${state}`, () => {
    render(<ForecastHero sourceLabel="Source not recorded" state={state} units={999} weeks={12}
      facts={[{ label: "Busiest week", value: "1,640 units" }]} chart={<p>chart</p>} />);
    expect(screen.getByRole("heading", { level: 3 }).textContent).not.toMatch(/\d/);
    expect(screen.queryByText("1,640 units")).not.toBeInTheDocument();
    expect(screen.queryByText("chart")).not.toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
  });
}

it("announces a failure with its reason", () => {
  render(<ForecastHero sourceLabel="Source not recorded" state="failed" stateTitle="The saved forecast could not be loaded"
    stateReason="Open Forecasts to retry. No substitute prediction is shown." facts={[]} />);
  expect(screen.getByRole("heading", { level: 3, name: "The saved forecast could not be loaded" })).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("Open Forecasts to retry.");
});
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run src/components/charts/forecastAggregate.test.ts src/components/forecast/ForecastHero.test.tsx`
Expected: FAIL (modules missing).

- [ ] **Step 3: Implement.**

`src/components/charts/forecastAggregate.ts`:

```ts
import type { ForecastRow } from "@/types/api";
import { describeSource } from "@/utils/forecastPresentation";

/**
 * Portfolio line = sum of per-SKU P50s (exact for expectations). The band is the
 * sum of per-SKU P10s and P90s, which is NOT a calibrated portfolio P10–P90: summed
 * quantiles assume every SKU lands in its tail together. Label it as exactly that.
 */
export function aggregateForecast(rows: ForecastRow[]): ForecastRow[] {
  const byDate = new Map<string, ForecastRow>();
  for (const row of rows) {
    const current = byDate.get(row.forecast_date) ?? { sku_id: "portfolio", forecast_date: row.forecast_date, p10: 0, p50: 0, p90: 0 };
    current.p10 += row.p10;
    current.p50 += row.p50;
    current.p90 += row.p90;
    byDate.set(row.forecast_date, current);
  }
  return Array.from(byDate.values()).sort((a, b) => a.forecast_date.localeCompare(b.forecast_date));
}

export function busiestWeek(rows: ForecastRow[]): { date: string; units: number } | null {
  return rows.reduce<{ date: string; units: number } | null>(
    (best, row) => (!best || row.p50 > best.units ? { date: row.forecast_date, units: row.p50 } : best), null);
}

/** "21 Dec" for a week starting on that Monday (UTC, like the forecast calendar). */
export function weekStartLabel(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(`${date.slice(0, 10)}T00:00:00Z`));
}

export interface ChangeDescription { direction: "up" | "down" | "flat" | null; text: string }

/** Expected demand against the same number of recorded weeks just before it. */
export function describeChange(change: number | null, weeks: number, historyFailed: boolean): ChangeDescription {
  const span = `the last ${weeks} recorded week${weeks === 1 ? "" : "s"}`;
  if (historyFailed) return { direction: null, text: "Recorded history unavailable to compare." };
  if (change == null) return { direction: null, text: "Not enough recorded history to compare." };
  if (Math.abs(change) < 0.01) return { direction: "flat", text: `About the same as ${span}.` };
  const pct = Math.round(Math.abs(change) * 100);
  return change > 0 ? { direction: "up", text: `${pct}% more than ${span}.` } : { direction: "down", text: `${pct}% fewer than ${span}.` };
}

/** The pill on a forecast headline. Never assumed: an absent source says so. */
export function sourceLabel(source?: string | null): string {
  if (!source) return "Source not recorded";
  if (source === "hybrid-trend-fused") return "Hybrid trend-adjusted";
  return describeSource(source).short;
}
```

`src/components/forecast/ForecastHero.tsx`:

```tsx
import { useId, type ReactNode } from "react";
import { fmtNumber } from "@/utils/format";

export type HeroState = "ready" | "loading" | "generating" | "failed" | "unavailable" | "empty";
export interface HeroFact { label: string; value: ReactNode | null; note?: ReactNode }
export interface ForecastHeroProps {
  variant?: "forecast" | "scenario";
  sourceLabel: string;
  badge?: ReactNode;
  meta?: ReactNode;
  state: HeroState;
  stateTitle?: string;
  stateReason?: ReactNode;
  units?: number;
  weeks?: number;
  lede?: ReactNode;
  chart?: ReactNode;
  facts: HeroFact[];
  primaryAction?: ReactNode;
  secondaryAction?: ReactNode;
  status?: ReactNode;
  notice?: ReactNode;
  headingLevel?: 2 | 3;
}

const DEFAULT_TITLE: Record<Exclude<HeroState, "ready">, string> = {
  loading: "Reading the saved forecast…",
  generating: "Your forecast is being made",
  failed: "The forecast could not be loaded",
  unavailable: "Forecast unavailable",
  empty: "No forecast yet",
};

/** The headline forecast (spec §8). Outside the ready state it shows a sentence, never a number. */
export function ForecastHero({
  variant = "forecast", sourceLabel, badge, meta, state, stateTitle, stateReason, units, weeks, lede, chart, facts,
  primaryAction, secondaryAction, status, notice, headingLevel = 3,
}: ForecastHeroProps) {
  const headingId = useId();
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const ready = state === "ready" && typeof units === "number" && Number.isFinite(units) && typeof weeks === "number" && weeks > 0;
  const span = `${weeks} week${weeks === 1 ? "" : "s"}`;
  return (
    <div data-forecast-hero data-state={ready ? "ready" : state} className="min-w-0 rounded-[20px] p-5 surface-glass lg:p-6">
      <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-xs font-medium text-content-muted">
            <span className="rounded-full bg-accent-soft px-2 py-0.5 font-semibold text-accent">{sourceLabel}</span>
            {badge}
            {meta && <span>{meta}</span>}
          </p>
          <Heading id={headingId} className="mt-2 font-heading text-2xl font-semibold leading-tight text-content">
            {ready
              ? <>About <span className="tabular-nums text-accent">{fmtNumber(Math.round(units))} units</span>{variant === "scenario" ? ` in the next ${span} if recent trends hold` : ` will sell in the next ${span}`}</>
              : stateTitle ?? DEFAULT_TITLE[state === "ready" ? "unavailable" : state]}
          </Heading>
          {ready
            ? lede && <div className="mt-1 text-sm text-content-muted">{lede}</div>
            : stateReason && <p role={state === "failed" ? "alert" : undefined} className="mt-1 text-sm text-content-muted">{stateReason}</p>}
          {notice && <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-content">{notice}</div>}
          {status && <div className="mt-3 space-y-2">{status}</div>}
          {ready && chart && <div className="mt-4 min-w-0">{chart}</div>}
        </div>
        <div className="flex min-w-0 flex-col gap-2.5">
          <dl className="contents">
            {facts.map((fact) => (
              <div key={fact.label} className="rounded-xl border border-line bg-surface/50 px-3 py-2.5">
                <dt className="text-xs text-content-subtle">{fact.label}</dt>
                <dd className="mt-0.5 font-heading text-base font-semibold tabular-nums text-content">{ready && fact.value != null ? fact.value : "—"}</dd>
                {fact.note && <dd className="text-xs text-content-muted">{fact.note}</dd>}
              </div>
            ))}
          </dl>
          {(primaryAction || secondaryAction) && <div className="mt-auto flex flex-col gap-2 pt-1">{primaryAction}{secondaryAction}</div>}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/components/charts/forecastAggregate.test.ts src/components/forecast/ForecastHero.test.tsx`
Expected: PASS (5 + 8 tests).

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/components/charts/forecastAggregate.ts frontend/src/components/charts/forecastAggregate.test.ts frontend/src/components/forecast/ForecastHero.tsx frontend/src/components/forecast/ForecastHero.test.tsx
git commit -m "feat(forecast): headline forecast card and aggregation helpers" -- frontend/src/components/charts/forecastAggregate.ts frontend/src/components/charts/forecastAggregate.test.ts frontend/src/components/forecast/ForecastHero.tsx frontend/src/components/forecast/ForecastHero.test.tsx
```

---
### Task 12: Dashboard: predict → act → check

**Files:**
- Create: `src/components/forecast/ChangeLede.tsx`, `src/components/dashboard/TopDecision.tsx`, `src/components/dashboard/StockAtRisk.tsx`
- Modify (in-flight, do not commit): `src/components/dashboard/PlanningBriefDashboard.tsx`, `src/components/dashboard/PlanningBriefDashboard.test.tsx`

**Interfaces:**
- Consumes: `ForecastHero`, `aggregateForecast`, `busiestWeek`, `describeChange`, `sourceLabel`, `weekStartLabel` (Task 11); `StepSection`, `Disclosure` (Task 4); `WinButton` (Task 3); `useRouteIntent` (Task 6).
- Produces:
  - `ChangeLede({ change: ChangeDescription; peak: { date: string } | null })`
  - `TopDecision(props)`: a `Card` region named "Top decision"
  - `StockAtRisk({ count, failed, pending, className })`: a `Card` region named "Stock at risk"
  - Dashboard regions "What we predict" and "What to do about it", and `<details>` rows titled "Stock check" and "Can you trust this forecast?" (both `h2`)

- [ ] **Step 1: Write the failing tests.** Append inside `describe("PlanningBriefDashboard", …)` in `PlanningBriefDashboard.test.tsx`. That file already defines `api`, `happyPath()` and `renderDashboard()`.

```tsx
  it("leads with what we predict, in plain words", async () => {
    renderDashboard();
    const predict = await screen.findByRole("region", { name: "What we predict" });
    expect(await within(predict).findByRole("heading", { level: 3, name: "About 15 units will sell in the next 1 week" })).toBeInTheDocument();
    expect(within(predict).getByText("2 of 6 SKUs")).toBeInTheDocument();
    expect(within(predict).getByText("Not enough recorded history to compare.")).toBeInTheDocument();
    expect(within(predict).getByRole("button", { name: "Plan my next order" })).toBeInTheDocument();
  });

  it("orders the page as predict, act, then two folded checks", async () => {
    renderDashboard();
    const predict = await screen.findByRole("region", { name: "What we predict" });
    const act = screen.getByRole("region", { name: "What to do about it" });
    const stock = screen.getByRole("heading", { level: 2, name: "Stock check" }).closest("details") as HTMLDetailsElement;
    const trust = screen.getByRole("heading", { level: 2, name: "Can you trust this forecast?" }).closest("details") as HTMLDetailsElement;
    const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(predict, act) && follows(act, stock) && follows(stock, trust)).toBe(true);
    expect(stock.open).toBe(false);
    expect(trust.open).toBe(false);
    expect(within(act).getByRole("region", { name: "Top decision" })).toBeInTheDocument();
    expect(within(act).getByRole("region", { name: "Stock at risk" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Headline figures" })).not.toBeInTheDocument();
  });

  it("never shows a predicted number when the saved forecast fails", async () => {
    api.latest.mockRejectedValue(new Error("down"));
    renderDashboard();
    const predict = await screen.findByRole("region", { name: "What we predict" });
    expect(await within(predict).findByRole("heading", { level: 3, name: "The saved forecast could not be loaded" })).toBeInTheDocument();
    expect(within(predict).queryByText(/will sell/)).not.toBeInTheDocument();
  });

  it("refreshes the brief when quick actions asks it to", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[{ pathname: "/workspace", state: { refreshBrief: true } }]}><PlanningBriefDashboard /></MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(api.refresh).toHaveBeenCalled());
  });
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run src/components/dashboard/PlanningBriefDashboard.test.tsx`
Expected: the four new tests FAIL (no "What we predict" region).

- [ ] **Step 3: Implement.**

`src/components/forecast/ChangeLede.tsx`:

```tsx
import { Minus, TrendingDown, TrendingUp } from "@/components/ui/icons";
import { weekStartLabel, type ChangeDescription } from "@/components/charts/forecastAggregate";

/** "8% more than the last 12 recorded weeks. Busiest week: w/c 21 Dec." No colour judgement: more demand is not good or bad by itself. */
export function ChangeLede({ change, peak }: { change: ChangeDescription; peak: { date: string } | null }) {
  const Icon = change.direction === "up" ? TrendingUp : change.direction === "down" ? TrendingDown : change.direction === "flat" ? Minus : null;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className={change.direction ? "inline-flex items-center gap-1 font-semibold text-content" : undefined}>
        {Icon && <Icon size={14} aria-hidden="true" />}{change.text}
      </span>
      {peak && <span>Busiest week: w/c {weekStartLabel(peak.date)}.</span>}
    </p>
  );
}
```

`src/components/dashboard/StockAtRisk.tsx`:

```tsx
import clsx from "clsx";
import { Card } from "@/components/ui/Card";
import { CardLink } from "./CardLink";
import { fmtNumber } from "@/utils/format";

/** Open order decisions whose stock runs out before new stock can arrive. Same count as the former tile. */
export function StockAtRisk({ count, failed, pending, className }: { count: number; failed: boolean; pending: boolean; className?: string }) {
  return (
    <Card as="section" headingLevel={3} title="Stock at risk" description="Products that run out before new stock can arrive." className={clsx("flex flex-col", className)}>
      <p className="t-kpi">{failed ? "Unavailable" : pending ? "Loading…" : fmtNumber(count)}</p>
      <p className="mt-1 text-sm text-content-muted">
        {failed ? "Decisions could not be loaded" : pending ? "Checking open decisions…" : count === 1 ? "item will run out before new stock arrives" : "items will run out before new stock arrives"}
      </p>
      <CardLink to="/workspace/alerts">Open shortage alerts</CardLink>
    </Card>
  );
}
```

`src/components/dashboard/TopDecision.tsx` (moved from the former "Stock actions" card; same copy and states):

```tsx
import clsx from "clsx";
import { Link } from "react-router-dom";
import type { Decision, DecisionTotals } from "@/api/decisions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Check } from "@/components/ui/icons";

interface Props {
  decision?: Decision;
  totals?: DecisionTotals;
  failed: boolean;
  pending: boolean;
  image: string | null;
  formatMoney: (value: number) => string;
  readiness: { history: string; forecast: string; orders: string };
  buyPlanReady: boolean;
  onAccept: (id: string) => void;
  accepting: boolean;
  className?: string;
}

export function TopDecision({ decision, totals, failed, pending, image, formatMoney, readiness, buyPlanReady, onAccept, accepting, className }: Props) {
  const cover = decision?.inputs?.days_of_cover;
  const reasons = decision?.reasons ?? [];
  const description = decision ? "Based on recorded stock, demand and lead-time inputs."
    : failed ? "Order decisions could not be loaded. Use Refresh brief to retry."
    : buyPlanReady ? "See the buy plan for what to make. Decisions appear after Recompute."
    : "Add sales history and stock to prepare your next order.";
  const ordersDue = failed ? "Unavailable" : pending ? "Loading…"
    : `${(totals?.purchase_orders ?? 0).toLocaleString()} · ${(totals?.units_to_order ?? 0).toLocaleString()} units`;
  const atRisk = failed ? "Unavailable" : pending ? "Loading…" : totals?.revenue_protected == null ? "Unavailable" : formatMoney(totals.revenue_protected);
  return (
    <Card as="section" headingLevel={3} title="Top decision" description={description} data-has-decision={Boolean(decision)} className={clsx("flex flex-col", className)}>
      {decision ? (
        <>
          <div className="flex gap-3">
            {image && <img src={image} alt={`${decision.sku_code ?? "Recommended SKU"} product`} className="h-14 w-14 shrink-0 rounded-xl border border-line bg-surface object-cover" />}
            <div className="min-w-0">
              {decision.sku_code && <p className="font-mono text-xs text-content-muted">{decision.sku_code}</p>}
              <p className="font-heading text-lg font-semibold leading-snug text-content">{decision.headline}</p>
              <p className="mt-1 text-xs text-content-muted">
                {typeof cover === "number" ? `${cover.toFixed(0)} days cover` : "Coverage pending"} · Service level target:{" "}
                {typeof decision.inputs.service_level === "number" ? `${Math.round(decision.inputs.service_level * 100)}%` : "Unavailable"}
              </p>
            </div>
          </div>
          <details className="mt-3">
            <summary className="focus-ring cursor-pointer rounded text-xs font-semibold text-accent">Why this is happening</summary>
            {reasons.length
              ? <ul className="mt-2 space-y-1.5">{reasons.map((reason, index) => <li key={`${reason.code}-${index}`} className="text-sm text-content">{reason.text}</li>)}</ul>
              : <p className="mt-2 text-sm text-content-muted">No supporting reasons recorded. Review the decision inputs before acting.</p>}
          </details>
        </>
      ) : (
        <>
          <p className="text-xs text-content-subtle">No order recommendation is shown because Sanket has not produced an auditable action for this industry.</p>
          <dl className="mt-2 grid gap-2">
            {([["Demand history", readiness.history], ["Forecast signal", readiness.forecast], ["Order action", readiness.orders]] as const).map(([label, value]) => (
              <div key={label} className="flex items-center justify-between rounded-xl border border-line px-3 py-2">
                <dt className="text-xs text-content-muted">{label}</dt>
                <dd className="text-sm font-semibold text-content">{value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3">
        <div><dt className="text-xs text-content-subtle">Orders due</dt><dd className="mt-0.5 text-sm font-semibold tabular-nums text-content">{ordersDue}</dd></div>
        <div>
          <dt className="text-xs text-content-subtle">Revenue at risk</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums text-content">{atRisk}</dd>
          {!failed && !pending && totals?.revenue_protected == null && <dd className="text-xs text-content-muted">Needs a unit price for every open order</dd>}
        </div>
      </dl>
      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        <Link to={decision ? "/workspace/decisions" : "/workspace/inventory"} className="btn-secondary px-4 py-2.5 text-sm">{decision ? "Review order" : "Review inventory"}</Link>
        {decision && <Button icon={<Check size={14} />} onClick={() => onAccept(decision.id)} loading={accepting}>Accept recommendation</Button>}
      </div>
    </Card>
  );
}
```

`src/components/dashboard/PlanningBriefDashboard.tsx`: replace the file body. Keep its header comment block and the deep-audit notes inline as shown.

```tsx
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { BestSellers } from "@/components/dashboard/BestSellers";
import { BuyPlanBrief } from "./BuyPlanBrief";
import { DataHealth } from "./DataHealth";
import { InventorySnapshot } from "./InventorySnapshot";
import { StockAtRisk } from "./StockAtRisk";
import { TopDecision } from "./TopDecision";
import { forecastOutlook, weeklyHistory } from "@/components/dashboard/dashboardData";
import { aggregateForecast, busiestWeek, describeChange, sourceLabel, weekStartLabel } from "@/components/charts/forecastAggregate";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { ForecastRunStatus } from "@/components/charts/ForecastRunStatus";
import { ChangeLede } from "@/components/forecast/ChangeLede";
import { ForecastHero, type HeroState } from "@/components/forecast/ForecastHero";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { PageHeader } from "@/components/ui/PageHeader";
import { StepSection } from "@/components/ui/StepSection";
import { WinButton } from "@/components/ui/WinButton";
import { RefreshCw } from "@/components/ui/icons";
import { decisionsApi } from "@/api/decisions";
import { forecastConfidenceApi } from "@/api/forecasts";
import { dataQualityApi } from "@/api/dataQuality";
import { salesAnalyticsApi } from "@/api/salesAnalytics";
import { inventoryApi } from "@/api/inventory";
import { invalidatePlanningData } from "@/api/planningKeys";
import { useBuyPlan } from "@/hooks/useBuyPlan";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import { usePersistedForecast } from "@/hooks/usePersistedForecast";
import { useRouteIntent } from "@/hooks/useRouteIntent";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useAuthStore } from "@/stores/auth";
import { getProductImage, useProductImagesStore } from "@/stores/productImages";
import { getErrorMessage } from "@/utils/errors";
import { describeSource } from "@/utils/forecastPresentation";
import { fmtNumber, fmtRelative } from "@/utils/format";

const RANGE_NOTE = "The range adds the lower and upper estimates across products. It is the sum of per-SKU P10–P90 ranges — not a calibrated portfolio interval. Recorded sales use complete Monday–Sunday UTC weeks.";

function madeOf(source?: string) {
  if (!source) return { value: null, note: "Source not recorded" };
  const described = describeSource(source);
  const value = source === "hybrid-trend-fused" ? "ML model + market trends" : described.isModel ? "Machine-learning model" : "Simple projection";
  return { value, note: described.detail.split(/(?<=\.)\s/)[0] };
}

/** The dashboard in the order a planner works: what we predict, what to do about it, then the checks (spec §6). */
export const PlanningBriefDashboard = () => {
  const industry = useWorkspaceIndustry();
  const navigate = useNavigate();
  const images = useProductImagesStore((state) => state.images);
  const { decodeToken } = useAuthStore();
  const { formatPrice } = useFormattedCurrency();
  const queryClient = useQueryClient();
  const decoded = decodeToken();

  const decisions = useQuery({ queryKey: ["decisions", industry, "open"], queryFn: () => decisionsApi.list({ status: "open", limit: 20 }) });
  const forecast = usePersistedForecast({ horizon: 12, view: "summary" });
  // Weekly, to match the weekly forecast buckets (deep audit F4).
  const history = useQuery({ queryKey: ["dashboard-history", industry, "week"], queryFn: () => salesAnalyticsApi.timeseries("week", 84), retry: false });
  const confidence = useQuery({ queryKey: ["forecast-confidence", industry], queryFn: () => forecastConfidenceApi.list(100), retry: false });
  const quality = useQuery({ queryKey: ["data-quality", industry], queryFn: dataQualityApi.report, retry: false });
  const coverage = useQuery({ queryKey: ["inventory-coverage", industry], queryFn: () => inventoryApi.coverage(), retry: false });
  const accept = useMutation({
    mutationFn: (id: string) => decisionsApi.accept(id),
    onSuccess: () => toast.success("Recommendation accepted and added to the ROI ledger"),
    // e.g. 409 for an expired recommendation: say why, never fail silently.
    onError: (e) => toast.error(getErrorMessage(e, "Could not accept the recommendation")),
    onSettled: () => void invalidatePlanningData(queryClient),
  });
  const buyPlan = useBuyPlan();

  // Every panel derives from the same stock and forecast inputs, so they refresh together (deep audit F9).
  const refreshBrief = () => {
    void invalidatePlanningData(queryClient);
    void queryClient.invalidateQueries({ queryKey: ["dashboard-top-products"] });
    forecast.requestRefresh();
  };
  useRouteIntent("refreshBrief", refreshBrief);

  const buyPlanReady = buyPlan.data?.state === "ready" && Boolean(buyPlan.data.summary);
  const decisionsFailed = decisions.isError;
  const open = decisions.data?.decisions ?? [];
  const primary = open[0];
  const totals = decisions.data?.totals;
  const confidenceSkus = confidence.data?.skus ?? [];
  const confident = confidenceSkus.filter((s) => s.band === "high" || s.band === "moderate").length;
  const lowConfidenceSkus = confidenceSkus.filter((s) => s.band === "low" || s.band === "insufficient").length;
  const coverageSkus = coverage.data?.skus ?? [];
  const leadTimeAssumed = coverageSkus.filter((s) => s.lead_time_assumed).length;
  const lowCover = coverageSkus.filter((s) => s.sku_wide?.status === "critical" || s.sku_wide?.status === "low").length;
  const warnings = quality.data?.issues_found;
  const stockoutRisk = Math.max(totals?.critical ?? 0, open.filter((decision) => {
    const cover = decision.inputs?.days_of_cover;
    return typeof cover === "number" && typeof decision.inputs.lead_time_days === "number" && cover <= decision.inputs.lead_time_days;
  }).length);
  const fmt = (value: number) => formatPrice(value, totals?.currency ?? "INR", { compact: true });

  const historyRows = history.data ? weeklyHistory(history.data) : [];
  const hasHistory = historyRows.some((point) => point.actual !== null);
  const forecastRows = aggregateForecast(forecast.data?.rows ?? []);
  const outlook = forecastOutlook(forecastRows, historyRows);
  const weeks = forecastRows.length;
  const peak = busiestWeek(forecastRows);
  const firstRunGoing = forecast.generating || forecast.waitingForOtherIndustry || forecast.refreshStatus?.status === "pending";
  // Same order as the former Expected demand tile: a failed or running forecast is never shown as missing data.
  const heroState: HeroState = forecastRows.length ? "ready"
    : forecast.isError || forecast.refreshError ? "failed"
    : forecast.isPending ? "loading"
    : firstRunGoing ? "generating"
    : "empty";
  const heroCopy = forecast.isError ? { title: "The saved forecast could not be loaded", reason: "Open Forecasts to retry. No substitute prediction is shown." }
    : forecast.refreshError ? { title: "The forecast could not be generated", reason: `${forecast.refreshError}. No substitute prediction is shown.` }
    : heroState === "generating" ? { title: "Your first forecast is being made", reason: "It appears here when it finishes." }
    : heroState === "loading" ? { title: "Reading the saved forecast…", reason: "Checking for a saved forecast." }
    : { title: "No forecast yet", reason: "Upload sales history to begin." };
  const how = madeOf(forecast.data?.source);
  const productImage = primary ? getProductImage(primary.sku_id, industry, images, primary.sku_code ?? undefined) : null;
  const plannerName = (decoded?.name as string | undefined)?.split(" ")[0] ?? "Sanket";
  const stockSummary = coverage.isError ? "Inventory unavailable" : coverage.isPending ? "Checking stock…"
    : `${fmtNumber(lowCover)} SKU${lowCover === 1 ? "" : "s"} low on cover`;
  const toReview = (warnings ?? 0) + lowConfidenceSkus;
  const trustSummary = quality.isError && confidence.isError ? "Checks unavailable"
    : toReview ? <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-200">{fmtNumber(toReview)} to review</span>
    : "No warnings";

  return (
    <div className="animate-fade-in min-w-0 space-y-5">
      <PageHeader
        title="Dashboard"
        description={<>
          <span className="block font-medium text-content">
            {decisionsFailed ? `Good morning, ${plannerName} — part of your planning brief is unavailable`
              : primary ? `Good morning, ${plannerName} — ${open.length} decision${open.length === 1 ? "" : "s"} need you`
              : `Good morning, ${plannerName} — your planning brief is ready`}
          </span>
          <span className="block" role={decisionsFailed ? "alert" : undefined}>
            {decisionsFailed ? "Decisions could not be loaded — the queue is unknown, not empty. Use Refresh brief to retry."
              : decisions.isPending ? "Loading decisions…"
              : primary ? "Start with the forecast, then the most important action."
              : "No open order decision currently requires approval."}
          </span>
        </>}
        actions={<Button variant="secondary" icon={<RefreshCw size={14} />} onClick={refreshBrief}
          loading={decisions.isFetching || forecast.isFetching || quality.isFetching || coverage.isFetching}>Refresh brief</Button>}
      />

      <StepSection step={1} title="What we predict">
        <ForecastHero
          sourceLabel={sourceLabel(forecast.data?.source)}
          meta={forecast.data?.completed_at ? `Next ${weeks || forecast.data.horizon_weeks} weeks · saved ${fmtRelative(forecast.data.completed_at)}` : undefined}
          state={heroState}
          stateTitle={heroCopy.title}
          stateReason={heroCopy.reason}
          units={outlook.expected}
          weeks={weeks}
          lede={<ChangeLede change={describeChange(outlook.change, weeks, history.isError)} peak={peak} />}
          chart={<ForecastChart rows={forecastRows} history={historyRows} height={260} unitLabel="units / week" compact rangeDescription={RANGE_NOTE} />}
          facts={[
            { label: "Busiest week", value: peak ? `${fmtNumber(Math.round(peak.units))} units` : null, note: peak ? `w/c ${weekStartLabel(peak.date)}` : undefined },
            { label: "How sure we are", value: !confidence.isError && confidenceSkus.length ? `${fmtNumber(confident)} of ${fmtNumber(confidenceSkus.length)} SKUs` : null,
              note: confidence.isError ? "Confidence could not be loaded" : confidenceSkus.length ? "have a confident forecast" : "No confidence scores yet" },
            { label: "How it's made", value: how.value, note: how.note },
          ]}
          primaryAction={<WinButton winLabel="You're ahead of demand" className="w-full" onClick={() => navigate("/workspace/buying-sheet")}>Plan my next order</WinButton>}
          secondaryAction={<Link to="/workspace/forecasts" className="focus-ring inline-flex h-9 items-center justify-center rounded-xl text-sm font-semibold text-accent hover:underline">Open forecasts</Link>}
          status={<>
            <ForecastRunStatus forecast={forecast.data} stale={forecast.stale} refreshing={forecast.refreshing} generating={forecast.generating}
              queued={forecast.refreshStatus?.status === "pending"} waitingForOtherIndustry={forecast.waitingForOtherIndustry} error={forecast.refreshError} />
            {forecast.isError && forecastRows.length > 0 && <p role="alert" className="text-xs text-content-muted">
              Saved forecast could not be reloaded; displaying the last saved result. {getErrorMessage(forecast.error)}
            </p>}
          </>}
        />
      </StepSection>

      <StepSection step={2} title="What to do about it">
        <div className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
          <BuyPlanBrief className="h-full" />
          <TopDecision decision={primary} totals={totals} failed={decisionsFailed} pending={decisions.isPending} image={productImage} formatMoney={fmt}
            readiness={{ history: history.isError ? "Unavailable" : hasHistory ? "Available" : "Needs data", forecast: forecastRows.length ? "Available" : "Needs data", orders: decisionsFailed ? "Unavailable" : "None open" }}
            buyPlanReady={buyPlanReady} onAccept={(id) => accept.mutate(id)} accepting={accept.isPending} className="h-full" />
          <StockAtRisk count={stockoutRisk} failed={decisionsFailed} pending={decisions.isPending} className="h-full md:col-span-2 xl:col-span-1" />
        </div>
      </StepSection>

      <div className="space-y-2">
        <Disclosure title="Stock check" headingLevel={2} summary={stockSummary} persistKey="dashboard.stock">
          <div className="grid min-w-0 gap-4 xl:grid-cols-12">
            <InventorySnapshot skus={coverage.data?.skus} confidence={confidence.data?.skus} unavailable={coverage.isError} className="xl:col-span-8" />
            <BestSellers className="xl:col-span-4" />
          </div>
        </Disclosure>
        <Disclosure title="Can you trust this forecast?" headingLevel={2} summary={trustSummary} persistKey="dashboard.trust">
          <DataHealth warnings={warnings} qualityFailed={quality.isError} confidenceFailed={confidence.isError}
            lowConfidenceSkus={lowConfidenceSkus} criticalIssues={quality.data?.critical ?? 0} leadTimeAssumed={leadTimeAssumed} />
          <p className="mt-4 text-xs leading-relaxed text-content-muted">
            The shaded range on the forecast adds up each product's lower and upper estimate. That is wider than a true portfolio range,
            because it assumes every product lands at its extreme together. Recorded sales use complete Monday–Sunday weeks (UTC).
          </p>
        </Disclosure>
      </div>
    </div>
  );
};
```

- [ ] **Step 4: Run the dashboard tests**

Run: `npx vitest run src/components/dashboard`
Expected: the four new tests pass. Older tests in this file that read the removed tile row ("Headline figures", "Expected demand", "Stockout risk", "Orders due", "Revenue at risk") or the removed "Forecast snapshot"/"Stock actions" regions now fail.

**Re-point each one**, never delete an honesty assertion:

| Old location | New location |
|---|---|
| Expected demand value | hero heading |
| comparison | hero lede |
| Orders due / Revenue at risk | inside the "Top decision" region |
| Stockout risk | the "Stock at risk" region |
| Forecast snapshot chart | the "What we predict" region |
| Stock actions | Top decision |

Every assertion about loading, unavailable, failed or "never 0 for missing data" must survive in its new place. Record each re-pointed test in `verification.md`.

- [ ] **Step 5: Typecheck and lint**

Run: `npm run typecheck && npx eslint src/components/dashboard src/components/forecast`
Expected: clean. `KpiTrendCard` is no longer imported here; leave the component file in place, because other pages use it.

- [ ] **Step 6: Commit the new files only**

```bash
git add -- frontend/src/components/forecast/ChangeLede.tsx frontend/src/components/dashboard/TopDecision.tsx frontend/src/components/dashboard/StockAtRisk.tsx
git commit -m "feat(dashboard): top decision and stock-at-risk cards for the act step" -- frontend/src/components/forecast/ChangeLede.tsx frontend/src/components/dashboard/TopDecision.tsx frontend/src/components/dashboard/StockAtRisk.tsx
```
Add `PlanningBriefDashboard.tsx` and its test to "Uncommitted edits".

---

### Task 13: One Forecasts area, and the Standard tab

**Files:**
- Create: `src/pages/ForecastsArea.tsx`, `src/pages/ForecastsArea.test.tsx`
- Modify: `src/pages/Forecasts.tsx`, `src/pages/Forecasts.test.tsx`, `src/pages/HybridRoute.test.tsx` (all clean), `e2e/design-harness.tsx` (clean), `src/App.tsx` (in-flight, do not commit)

**Interfaces:**
- Consumes: `ForecastHero`, `ChangeLede`, the aggregation helpers, `StepSection`, `Disclosure`, `WinButton`.
- Produces: `ForecastsArea({ tab?: "standard" | "hybrid" })` (default `"standard"`), with `PageHeader` h1 "Forecasts" and `nav[aria-label="Forecast type"]`. The Standard tab regions are "The answer", "Product by product" and "Settings and fine print".

- [ ] **Step 1: Write the failing tests.**

`src/pages/ForecastsArea.test.tsx`:

```tsx
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";

vi.mock("./Forecasts", () => ({ ForecastsPage: () => <p>standard body</p> }));
vi.mock("./HybridForecasts", () => ({ HybridForecastsPage: () => <p>hybrid body</p> }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

import { ForecastsArea } from "./ForecastsArea";

it("shows one Forecasts page with the standard tab current", () => {
  render(<MemoryRouter initialEntries={["/workspace/forecasts"]}><ForecastsArea tab="standard" /></MemoryRouter>);
  expect(screen.getByRole("heading", { level: 1, name: "Forecasts" })).toBeInTheDocument();
  const tabs = screen.getByRole("navigation", { name: "Forecast type" });
  expect(within(tabs).getByRole("link", { name: "Standard forecast" })).toHaveAttribute("aria-current", "page");
  expect(within(tabs).getByRole("link", { name: /Hybrid/ })).toHaveAttribute("href", "/workspace/forecasts/hybrid");
  expect(screen.getByText("standard body")).toBeInTheDocument();
});

it("marks the hybrid tab as a scenario", () => {
  render(<MemoryRouter initialEntries={["/workspace/forecasts/hybrid"]}><ForecastsArea tab="hybrid" /></MemoryRouter>);
  const hybrid = within(screen.getByRole("navigation", { name: "Forecast type" })).getByRole("link", { name: /Hybrid/ });
  expect(hybrid).toHaveAttribute("aria-current", "page");
  expect(hybrid).toHaveTextContent("Scenario");
  expect(screen.getByText("hybrid body")).toBeInTheDocument();
});
```

Add to `src/pages/Forecasts.test.tsx`. Mock `@/api/salesAnalytics` (`timeseries`) if the file does not already, and use the file's existing helpers and fixtures for a saved forecast:

```tsx
it("answers first: a headline forecast, then each product, then folded settings", async () => {
  // render the page the way the file's other tests do, with a saved forecast that has rows
  const answer = await screen.findByRole("region", { name: "The answer" });
  expect(within(answer).getByRole("heading", { level: 3 })).toHaveTextContent(/^About .* units will sell in the next \d+ weeks?$/);
  expect(screen.getByRole("region", { name: "Product by product" })).toBeInTheDocument();
  const settings = screen.getByRole("region", { name: "Settings and fine print" });
  for (const title of ["Forecast settings", "How to read the range"]) {
    expect((within(settings).getByText(title).closest("details") as HTMLDetailsElement).open).toBe(false);
  }
});
```

Rewrite these existing tests to their new homes:
- **"opens run details in a drawer with the model detail and uncertainty guide":** open the "How to read the range" disclosure (set `details.open = true` and fire `toggle`), then assert the same model detail and the `QuantileGuide` labels.
- **"shows unrecorded coverage as unavailable, not as a value, and labels provenance":** assert that the hero eyebrow contains "coverage not recorded" and that no "Not forecast" number is shown.
- **"chooses the horizon from a single-choice control that marks the recommendation":** the control now lives inside "Forecast settings". Query it there.
- **"lists omitted SKUs in a table":** the table now sits inside "SKUs not forecast (n)".

Update `src/pages/HybridRoute.test.tsx`. Instead of a "Hybrid Forecasts" heading, assert the h1 "Forecasts" and that the "Hybrid" tab link has `aria-current="page"`.

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run src/pages/ForecastsArea.test.tsx src/pages/Forecasts.test.tsx src/pages/HybridRoute.test.tsx`
Expected: FAIL (module missing; no "The answer" region).

- [ ] **Step 3: Implement.**

`src/pages/ForecastsArea.tsx`:

```tsx
import clsx from "clsx";
import { NavLink } from "react-router-dom";
import { PageHeader } from "@/components/ui/PageHeader";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { industryDisplay } from "@/utils/colors";
import { ForecastsPage } from "./Forecasts";
import { HybridForecastsPage } from "./HybridForecasts";

const TABS = [
  { to: "/workspace/forecasts", label: "Standard forecast", end: true, tag: null },
  { to: "/workspace/forecasts/hybrid", label: "Hybrid", end: false, tag: "Scenario" },
] as const;

/** One Forecasts area (spec §7). Each tab is its own address, so the tabs are links, not ARIA tabs. */
export function ForecastsArea({ tab = "standard" }: { tab?: "standard" | "hybrid" }) {
  const industry = useWorkspaceIndustry();
  return (
    <div className="min-w-0 space-y-5 animate-fade-in" data-industry={industry}>
      <PageHeader eyebrow={industryDisplay[industry]} title="Forecasts"
        description="What your customers are likely to buy next, overall and product by product." />
      <nav aria-label="Forecast type" className="inline-flex gap-1 rounded-xl p-1 surface-glass">
        {TABS.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end}
            className={({ isActive }) => clsx(
              "focus-ring inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-colors duration-fast ease-standard",
              isActive ? "bg-surface text-content shadow-sm" : "text-content-muted hover:text-content",
            )}>
            {item.label}
            {item.tag && <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200">{item.tag}</span>}
          </NavLink>
        ))}
      </nav>
      {tab === "standard" ? <ForecastsPage /> : <HybridForecastsPage />}
    </div>
  );
}
```

`src/pages/Forecasts.tsx`:
1. In `ForecastMethods`, delete the `<PageHeader … />` line in the error branch. The area owns the page header now.
2. Replace the whole `ChronosForecastPage` component with the version below. Keep `INDUSTRY_HORIZON_HINT`, `HORIZON_PRESETS`, `QuantileGuide`, `ForecastsPage` and `ForecastMethods`. Delete `INDUSTRY_ICONS` if it ends up unused. Update the imports to match. Add: `useNavigate`, `salesAnalyticsApi`, `forecastConfidenceApi` (from `@/api/forecasts`), `weeklyHistory` and `forecastOutlook` (from `@/components/dashboard/dashboardData`), the aggregation helpers, `ForecastChart`, `ForecastHero` and `HeroState`, `ChangeLede`, `StepSection`, `Disclosure`, `WinButton`, `fmtNumber` and `fmtRelative`. Remove what becomes unused (`Drawer`, `MetricTile`, `Section`, `PageHeader`, `ChevronDown`, `Layers`, `Clock`, `AlertCircle`, `BarChart2`, `UnavailableState`, `ErrorState` if unused).

```tsx
const RANGE_NOTE = "The range adds the lower and upper estimates across products. It is the sum of per-SKU P10–P90 ranges — not a calibrated portfolio interval. Recorded sales use complete Monday–Sunday UTC weeks.";

const ChronosForecastPage = () => {
  const industry = useWorkspaceIndustry();
  const navigate = useNavigate();
  const displayName = industryDisplay[industry];
  const presets = HORIZON_PRESETS[industry];
  const recommendedWeeks = presets.find((p) => p.recommended)?.weeks ?? presets[1].weeks;
  const [horizon, setHorizon] = useState(recommendedWeeks);
  // The portfolio summary carries every run fact this page shows; the board loads its SKUs itself.
  const run = usePersistedForecast({ horizon, view: "summary" });
  const history = useQuery({ queryKey: ["dashboard-history", industry, "week"], queryFn: () => salesAnalyticsApi.timeseries("week", 84), retry: false });
  const confidence = useQuery({ queryKey: ["forecast-confidence", industry], queryFn: () => forecastConfidenceApi.list(100), retry: false });
  const result = run.data;
  const source = describeSource(result?.source);
  const runError = run.isError ? getErrorMessage(run.error, "Saved forecast could not be loaded.") : null;
  const omitted = result?.omitted ?? [];
  const skuLookup = useMemo(() => new Map(Object.entries(result?.sku_labels ?? {})), [result?.sku_labels]);
  const actualHorizon = result?.horizon_weeks;
  const rows = aggregateForecast(result?.rows ?? []);
  const historyRows = history.data ? weeklyHistory(history.data) : [];
  const outlook = forecastOutlook(rows, historyRows);
  const peak = busiestWeek(rows);
  const confidenceSkus = confidence.data?.skus ?? [];
  const confident = confidenceSkus.filter((s) => s.band === "high" || s.band === "moderate").length;
  const heroState: HeroState = rows.length ? "ready" : runError || run.refreshError ? "failed" : run.isPending ? "loading"
    : run.generating || run.waitingForOtherIndustry ? "generating" : "empty";
  const coverageText = result?.omitted_count == null ? "coverage not recorded" : `${fmtCompact(result.omitted_count)} not`;

  return (
    <div className="space-y-5" data-industry={industry}>
      {result && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" size="sm" icon={<Download size={14} aria-hidden="true" />} onClick={() => exportApi.forecastXlsx(industry).catch(() => toast.error("Export failed"))}>Excel</Button>
          <Button variant="secondary" size="sm" icon={<Download size={14} aria-hidden="true" />} onClick={() => exportApi.signalsCsv(industry).catch(() => toast.error("Export failed"))}>Signals CSV</Button>
        </div>
      )}

      <StepSection step={1} title="The answer">
        <ForecastHero
          sourceLabel={sourceLabel(result?.source)}
          meta={result ? `${actualHorizon} weeks · saved ${fmtRelative(result.completed_at)} · ${fmtCompact(result.total_skus)} SKUs forecast, ${coverageText}` : undefined}
          state={heroState}
          stateTitle={runError ? "The saved forecast could not be loaded" : run.refreshError ? "The forecast could not be generated"
            : heroState === "generating" ? "Your forecast is being made" : heroState === "loading" ? "Reading the saved forecast…" : "No forecast to display"}
          stateReason={runError ?? run.refreshError ?? (heroState === "empty" ? "Import sufficient sales history, then use Refresh forecast to generate a real forecast." : undefined)}
          units={outlook.expected}
          weeks={rows.length}
          lede={<ChangeLede change={describeChange(outlook.change, rows.length, history.isError)} peak={peak} />}
          chart={<ForecastChart rows={rows} history={historyRows} height={260} unitLabel="units / week" compact rangeDescription={RANGE_NOTE} />}
          facts={[
            { label: "Busiest week", value: peak ? `${fmtNumber(Math.round(peak.units))} units` : null, note: peak ? `w/c ${weekStartLabel(peak.date)}` : undefined },
            { label: "How sure we are", value: !confidence.isError && confidenceSkus.length ? `${fmtNumber(confident)} of ${fmtNumber(confidenceSkus.length)} SKUs` : null,
              note: confidence.isError ? "Confidence could not be loaded" : confidenceSkus.length ? "have a confident forecast" : "No confidence scores yet" },
            { label: "Horizon", value: actualHorizon ? `${actualHorizon} weeks` : null,
              note: actualHorizon === recommendedWeeks ? `recommended for ${displayName}` : `${recommendedWeeks} weeks recommended for ${displayName}` },
          ]}
          primaryAction={<WinButton winLabel="You're ahead of demand" className="w-full" onClick={() => navigate("/workspace/buying-sheet")}>Plan my next order</WinButton>}
          status={<>
            <ForecastRunStatus forecast={result} stale={run.stale} refreshing={run.refreshing} generating={run.generating}
              queued={run.refreshStatus?.status === "pending"} waitingForOtherIndustry={run.waitingForOtherIndustry} error={run.refreshError} />
            {(run.refreshError || runError) && <Button variant="secondary" size="sm" onClick={() => { void run.refetch(); run.requestRefresh(); }}>Retry forecast</Button>}
          </>}
        />
      </StepSection>

      {result && (
        <StepSection step={2} title="Product by product">
          <ForecastBoard onRefreshForecast={() => run.requestRefresh()} />
        </StepSection>
      )}

      <StepSection step={3} title="Settings and fine print">
        <div className="space-y-2">
          <Disclosure title="Forecast settings" summary={`${horizon} weeks · ${result ? source.short : "Chronos zero-shot (pretrained model)"}`} persistKey="forecasts.settings">
            <div className="space-y-5">
              <div>
                <p className="t-label mb-2">Forecast horizon</p>
                <SegmentedControl label="Forecast horizon" value={String(horizon)} onChange={(v) => setHorizon(Number(v))}
                  options={presets.map(({ label, weeks, recommended }) => ({ value: String(weeks), label: recommended ? `${label} · recommended` : label }))} />
                <p className="mt-2 text-xs text-content-subtle">{INDUSTRY_HORIZON_HINT[industry]}</p>
              </div>
              <div>
                <p className="t-label mb-2">Model</p>
                <p className="max-w-xl text-xs text-content-muted">{describeSource(result?.source ?? "chronos_zero_shot").detail}</p>
              </div>
              <Button icon={run.refreshing ? <RefreshCw size={14} className="animate-spin" aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                loading={run.refreshing} onClick={() => run.requestRefresh()}>
                {run.refreshing ? "Refreshing…" : "Refresh forecast"}
              </Button>
            </div>
          </Disclosure>
          {result && (
            <Disclosure title="How sure is each SKU?" summary="Confidence by SKU" persistKey="forecasts.confidence">
              <ForecastConfidencePanel />
            </Disclosure>
          )}
          {omitted.length > 0 && (
            <Disclosure title={`SKUs not forecast (${omitted.length})`} summary="And why" persistKey="forecasts.omitted">
              <Table caption="SKUs not forecast" density="compact" rowKey={(o) => o.sku_id} data={omitted}
                columns={[{ key: "sku", header: "SKU", rowHeader: true, render: (o) => <span className="font-mono">{skuLookup.get(o.sku_id)?.code ?? o.sku_id}</span> },
                  { key: "why", header: "Reason", render: (o) => omissionReason(o) }]} />
            </Disclosure>
          )}
          <Disclosure title="How to read the range" summary="Model, history used, what the shading means" persistKey="forecasts.range">
            <div className="space-y-4 text-sm text-content-muted">
              <p>{source.detail}</p>
              {result?.history_end && <p>History used: complete weeks before {result.history_end} (weeks start Monday, UTC).</p>}
              <p>Chronos has not been shown to beat simple baselines on every SKU. Validate forecasts against your own sales before relying on them.</p>
              <p>{result?.source === "hybrid-trend-fused"
                ? "Trend-adjusted forecast from a completed Hybrid run."
                : <>No external signals are applied to this forecast. Trend and signal adjustment happen only in the <Link to="/workspace/forecasts/hybrid" className="font-medium text-accent underline underline-offset-2">Hybrid tab</Link>.</>}</p>
              <QuantileGuide />
            </div>
          </Disclosure>
        </div>
      </StepSection>
    </div>
  );
};
```

`src/App.tsx`: replace the two lazy imports `ForecastsPage` and `HybridForecastsPage` with

```tsx
const ForecastsArea = lazy(() => import("@/pages/ForecastsArea").then((m) => ({ default: m.ForecastsArea })));
```

and change the two routes to render `<ForecastsArea tab="standard" />` and `<ForecastsArea tab="hybrid" />` inside the same `ErrorBoundary`/`Suspense` wrappers.

`e2e/design-harness.tsx`: add `ForecastsArea: ["ForecastsArea", "ForecastsArea"],` to `screens`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pages/ForecastsArea.test.tsx src/pages/Forecasts.test.tsx src/pages/HybridRoute.test.tsx src/config/navigation.test.ts`
Expected: PASS. The navigation route-coverage test still passes, because the route paths are unchanged.

- [ ] **Step 5: Typecheck and lint**

Run: `npm run typecheck && npx eslint src/pages/Forecasts.tsx src/pages/ForecastsArea.tsx`
Expected: clean.

- [ ] **Step 6: Commit** (`App.tsx` stays uncommitted)

```bash
git add -- frontend/src/pages/ForecastsArea.tsx frontend/src/pages/ForecastsArea.test.tsx frontend/src/pages/Forecasts.tsx frontend/src/pages/Forecasts.test.tsx frontend/src/pages/HybridRoute.test.tsx frontend/e2e/design-harness.tsx
git commit -m "feat(forecast): one Forecasts page that answers first" -- frontend/src/pages/ForecastsArea.tsx frontend/src/pages/ForecastsArea.test.tsx frontend/src/pages/Forecasts.tsx frontend/src/pages/Forecasts.test.tsx frontend/src/pages/HybridRoute.test.tsx frontend/e2e/design-harness.tsx
```

---

### Task 14: Hybrid tab, plus the two remaining quick-action intents

**Files:**
- Modify: `src/pages/HybridForecasts.tsx`, `src/pages/HybridForecasts.test.tsx` (clean), `src/pages/Integrations.tsx` (in-flight, do not commit), and the Integrations test file if it exists (check its status first)

**Interfaces:**
- Consumes: `ForecastHero` (`variant="scenario"`), `StepSection`, `Disclosure`, `useRouteIntent`.
- Produces: Hybrid tab regions "The answer", "What the trends changed and why", "Product by product" and "Settings and fine print". Router state `{autoRun:true}` starts one run. `{openConnector:"csv_upload"}` opens the upload connector on Integrations.

- [ ] **Step 1: Write the failing tests.** In `HybridForecasts.test.tsx`, reuse the file's mocks; it already mocks `hybridForecastApi`.

```tsx
it("answers first with the scenario total, and keeps the scenario warning visible", async () => {
  // render as the file's other tests do, with a saved run
  const answer = await screen.findByRole("region", { name: "The answer" });
  expect(within(answer).getByRole("heading", { level: 3 })).toHaveTextContent(/^About .* units in the next \d+ weeks? if recent trends hold$/);
  expect(within(answer).getByText("Scenario · not validated")).toBeInTheDocument();
  expect(within(answer).getByText(/Not validated to improve accuracy; no shortage alerts are raised\./)).toBeVisible();
  expect(screen.getByRole("region", { name: "What the trends changed and why" })).toBeInTheDocument();
});

it("starts a run when quick actions asks for one", async () => {
  // render with MemoryRouter initialEntries={[{ pathname: "/workspace/forecasts/hybrid", state: { autoRun: true } }]}
  await waitFor(() => expect(/* the file's create mock */).toHaveBeenCalledTimes(1));
});
```

Update the existing test **"keeps the detail in a collapsed section"**. "How to read these forecasts" stays folded (a closed `details`); the trend explanation is now an open region.

For Integrations, add a test where `/workspace/integrations` is rendered with state `{ openConnector: "csv_upload" }` and the catalogue mock contains a `csv_upload` connector. Assert that its upload panel opens. If the file's catalogue mock lacks `csv_upload`, assert the toast text "File upload isn't available in this workspace's connector list." instead.

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run src/pages/HybridForecasts.test.tsx`
Expected: the new tests FAIL.

- [ ] **Step 3: Implement.**

In `HybridForecasts.tsx`, keep every hook, the WebSocket and polling logic, `finishRun`, `STAGE_LABEL` and the stale-queue timer unchanged.
- Add `useRouteIntent("autoRun", () => start.mutate());` after `start` is defined.
- Replace the returned JSX with the version below.
- Import `StepSection`, `Disclosure`, `ForecastHero` and `HeroState`, `useRouteIntent`, and `fmtRelative` from `@/utils/format`. Remove `PageHeader` and `Section` if they become unused.

```tsx
  const scenarios = result?.scenarios;
  const base = scenarios?.base;
  const signed = (fraction: number) => `${fraction >= 0 ? "+" : ""}${(fraction * 100).toFixed(1)}%`;
  const heroState: HeroState = result && base ? "ready" : saved.isLoading ? "loading" : saved.isError ? "failed" : busy ? "generating" : "empty";

  return (
    <div className="space-y-5" data-industry={industry}>
      <StepSection step={1} title="The answer">
        <ForecastHero
          variant="scenario"
          sourceLabel="Hybrid trend-adjusted"
          badge={<span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-200">Scenario · not validated</span>}
          meta={run ? `${run.horizon_weeks} weeks · ${run.completed_at ? `run ${fmtRelative(run.completed_at)}` : "run time not recorded"} · ${fmtNumber(run.series_count)} SKUs` : undefined}
          state={heroState}
          stateTitle={heroState === "failed" ? "The saved scenario could not be loaded" : heroState === "loading" ? "Loading the saved scenario…" : heroState === "generating" ? "Running the scenario…" : "No hybrid projections yet"}
          stateReason={heroState === "empty"
            ? "Explore how assumed signal adjustments change the baseline: P10/P50/P90 bands, signal adjustment and scenario review. These scenarios have not demonstrated improved forecast accuracy."
            : undefined}
          units={base?.horizon_total}
          weeks={run?.horizon_weeks}
          lede={result && scenarios && <p>
            Trends move the baseline by {signed(result.explanation.median_shift_pct)}.
            {scenarios.pessimistic && scenarios.optimistic && <> Low scenario {fmtNumber(Math.round(scenarios.pessimistic.horizon_total))} · high scenario {fmtNumber(Math.round(scenarios.optimistic.horizon_total))}.</>}
          </p>}
          notice={<>
            <span className="block">Scenario only: recent signals adjust the baseline using hand-set assumptions. Not validated to improve accuracy; no shortage alerts are raised.</span>
            <span className="mt-1 block">Advice on the product cards still comes from your normal forecast.</span>
          </>}
          facts={[
            { label: "Trend shift", value: result ? signed(result.explanation.median_shift_pct) : null, note: "applied equally to every SKU" },
            { label: "Range change", value: result ? signed(result.explanation.band_change_pct) : null, note: "how much wider the likely range is" },
            { label: "Horizon", value: run ? `${run.horizon_weeks} weeks` : null },
          ]}
          primaryAction={<Button icon={<Play size={14} aria-hidden="true" />} loading={busy} onClick={() => start.mutate()} className="w-full justify-center">Run scenario</Button>}
          status={<>
            {busy && (
              <div role="status" aria-live="polite" className="rounded-xl border border-line p-4">
                {/* the existing stage label, progress bar, "Running in the background…" text and stale-queue warning, unchanged */}
              </div>
            )}
            {saved.isError && !busy && <ErrorState title="The saved scenario could not be loaded" retryLabel="Retry scenario" onRetry={() => void saved.refetch()} />}
          </>}
        />
      </StepSection>

      {run && result && !busy && (
        <>
          <StepSection step={2} title="What the trends changed and why">
            <div className="space-y-6 rounded-2xl p-5 surface-glass">
              {/* the existing ForecastChangeExplanation, TrendPanel and three scenario MetricTiles, unchanged */}
            </div>
          </StepSection>
          <StepSection step={3} title="Product by product">
            <ForecastBoard source="hybrid" />
            {/* the existing alerts_generated > 0 block, unchanged */}
          </StepSection>
        </>
      )}

      <StepSection step={run && result && !busy ? 4 : 2} title="Settings and fine print">
        <div className="space-y-2">
          <Disclosure title="Scenario setup" summary={`${horizon} weeks · ${industry}`} persistKey="hybrid.setup">
            {/* the existing FilterBar with the horizon Input, the industry Input and the disabled "Generate shortage alerts"
                checkbox. Remove its `actions` prop: Run scenario now lives in the hero. */}
          </Disclosure>
          <Disclosure title="How to read these forecasts" summary="What P10, P50 and P90 mean" persistKey="hybrid.read">
            <ForecastExplainer />
          </Disclosure>
        </div>
      </StepSection>
    </div>
  );
```

The `{/* … unchanged */}` comments mark where you **move** the existing JSX blocks verbatim. They are not placeholders for new code. The blocks to move are the busy progress panel, the change explanation with `TrendPanel` and the scenario `MetricTile`s, the alerts block, and the `FilterBar`.

In `Integrations.tsx`, inside the page component after the `catalog` query, add:

```tsx
useRouteIntent<string>("openConnector", (key) => {
  const connector = catalog.data?.groups.flatMap((group) => group.connectors).find((item) => item.key === key);
  if (connector) setSelected(connector);
  else toast.error("File upload isn't available in this workspace's connector list.");
}, catalog.isSuccess || catalog.isError);
```

(Import `useRouteIntent`. `toast` is already imported in this file; if not, import it from `react-hot-toast`.)

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pages/HybridForecasts.test.tsx src/pages/Integrations.test.tsx src/pages/HybridRoute.test.tsx`
Expected: PASS. Existing honesty tests ("labels hybrid output as scenario-only and disables operational alerts", "reports a failed load instead of claiming no run exists") must still pass. If their exact copy changed, update the expected text to the new copy without weakening what is asserted.

- [ ] **Step 5: Commit** the clean files:

```bash
git add -- frontend/src/pages/HybridForecasts.tsx frontend/src/pages/HybridForecasts.test.tsx
git commit -m "feat(forecast): hybrid tab answers first and stays labelled a scenario" -- frontend/src/pages/HybridForecasts.tsx frontend/src/pages/HybridForecasts.test.tsx
```
Add `Integrations.tsx` (and its test, if in-flight) to "Uncommitted edits".

---

### Task 15: Glass sweep of hand-rolled page panels

**Files:**
- Create: `src/styles/glass-sweep.test.ts`
- Modify: every file the test lists. On 16 Nov there were about 67 occurrences of `rounded-2xl border border-line bg-surface`.

**Interfaces:**
- Consumes: `.surface-glass` (Task 1).

- [ ] **Step 1: Write the failing test** at `src/styles/glass-sweep.test.ts`:

```ts
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const PANEL = /rounded-2xl border border-line bg-surface(?=[\s"'`])/;
// Solid on purpose (spec §4.3): data tables and the client's buying matrix.
const SOLID_ON_PURPOSE = [/[\\/]components[\\/]ui[\\/]Table\.tsx$/, /[\\/]components[\\/]buying[\\/]/];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

it("draws page panels on frosted glass, not hand-rolled solid boxes", () => {
  const offenders = sources("src")
    .filter((file) => !SOLID_ON_PURPOSE.some((rule) => rule.test(file)))
    .filter((file) => PANEL.test(readFileSync(file, "utf8")));
  expect(offenders).toEqual([]);
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run src/styles/glass-sweep.test.ts`
Expected: FAIL, listing the offending files.

- [ ] **Step 3: Sweep.** In each listed file, replace `rounded-2xl border border-line bg-surface` with `rounded-2xl surface-glass`, and drop any `shadow-sm` that sits next to it.
  - **Exception:** where the element is a data table region, a form control, or a chart plot area, keep it solid and add its file to `SOLID_ON_PURPOSE` with a comment saying why.
  - Also convert `DataChat.tsx` (both variants) and the two `rounded-2xl border border-line bg-surface p-4` `details` panels you may still find in pages.
  - Do not touch `src/components/buying/**` (the client's matrix keeps its palette).

- [ ] **Step 4: Run the sweep test and the whole suite**

Run: `npx vitest run src/styles/glass-sweep.test.ts && npm test -- --reporter=dot 2>&1 | tail -30`
Expected: the sweep passes. The suite shows no new failures against the Task 0 baseline. Where a test asserted the old class string, update it to `surface-glass`.

- [ ] **Step 5: Commit** the new test and the swept files that are clean; list the in-flight ones under "Uncommitted edits":

```bash
git status --short -- <each swept file>   # decide committable vs in-flight per file
git add -- frontend/src/styles/glass-sweep.test.ts <clean swept files>
git commit -m "feat(design): frosted glass for page panels across the app" -- frontend/src/styles/glass-sweep.test.ts <clean swept files>
```

---

### Task 16: End-to-end checks

**Files:**
- Modify (in-flight, do not commit): `e2e/planning-fixture.ts`, `e2e/premium-minimal.spec.ts`
- Create: `e2e/quick-actions.spec.ts`

**Interfaces:**
- Consumes: the harness at `/e2e/review.html?screen=…&fixture=…`, the regions named in Tasks 12–13, and the dialog from Task 8.

- [ ] **Step 1: Teach the fixture to search.** In `e2e/planning-fixture.ts`, inside `installPlanningFixture`'s adapter, add this branch right after `if (url.endsWith("/why")) data = reviewWhy;`. It must come **before** the `/\/products\/[^/]+$/` branch, which would otherwise swallow `/products/search`.

```ts
    else if (url.includes("/products/search")) {
      const q = String(config.params?.q ?? "").toLowerCase();
      const productName = (id: string) => products.find((p) => p.id === id)?.name ?? "";
      data = {
        skus: skus.filter((s) => s.sku_code.toLowerCase().includes(q) || productName(s.product_id).toLowerCase().includes(q)).slice(0, 5)
          .map((s) => ({ id: s.id, sku_code: s.sku_code, product_id: s.product_id, product_name: productName(s.product_id), is_active: true })),
        products: products.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 5)
          .map((p) => ({ id: p.id, name: p.name, external_id: p.external_id, category: p.category, sku_count: skus.filter((s) => s.product_id === p.id).length })),
      };
    }
```

- [ ] **Step 2: Replace the old dashboard grid checks.** In `e2e/premium-minimal.spec.ts`:
  - delete `CARDS`, `TILES`, `dashboardEdges`, `GRID_CASES`, and the two test loops "dashboard cards line up on one 8/4 grid…" and "dashboard cards stack in reading order…"
  - keep `near`
  - add:

```ts
async function dashboardSections(page: Page, width: number, query = "&fixture=planning") {
  await page.setViewportSize({ width, height: 941 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/e2e/review.html?screen=Dashboard${query}`);
  await expect(page.getByRole("region", { name: "What we predict" })).toBeVisible();
  if (!query.includes("fixture=unavailable")) await expect(page.getByRole("region", { name: "Buy plan" }).getByText(/units to make/)).toBeVisible();
  await page.evaluate(async () => { await document.fonts.ready; });
  const box = async (name: string) => {
    const b = await page.getByRole("region", { name, exact: true }).boundingBox();
    if (!b) throw new Error(`${name} is not on the page`);
    return { left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height };
  };
  const [predict, act, plan, decision, risk] = await Promise.all(["What we predict", "What to do about it", "Buy plan", "Top decision", "Stock at risk"].map(box));
  return { predict, act, plan, decision, risk };
}

for (const width of [1280, 1440, 1672]) {
  test(`dashboard leads with the forecast and lines up the three actions at ${width}px`, async ({ page }) => {
    const { predict, act, plan, decision, risk } = await dashboardSections(page, width);
    near(predict.left, act.left, "sections share a left edge");
    near(predict.right, act.right, "sections share a right edge");
    expect(predict.bottom).toBeLessThanOrEqual(act.top);
    for (const [card, name] of [[decision, "Top decision"], [risk, "Stock at risk"]] as const) {
      near(card.top, plan.top, `${name} top`);
      near(card.bottom, plan.bottom, `${name} bottom`);
    }
    near(plan.left, act.left, "Buy plan left edge");
    near(risk.right, act.right, "Stock at risk right edge");
    for (const title of ["Stock check", "Can you trust this forecast?"]) {
      expect(await page.locator("details", { has: page.getByRole("heading", { name: title }) }).evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false);
    }
  });
}

for (const width of [390, 768]) {
  test(`dashboard stacks in order without sideways scroll at ${width}px`, async ({ page }) => {
    const { predict, plan, decision, risk } = await dashboardSections(page, width);
    expect(predict.bottom).toBeLessThanOrEqual(plan.top);
    expect(plan.top).toBeLessThanOrEqual(decision.top);
    expect(decision.top).toBeLessThanOrEqual(risk.top);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test("an unavailable forecast never shows a number in the headline", async ({ page }) => {
  await dashboardSections(page, 1440, "&fixture=unavailable");
  await expect(page.getByRole("region", { name: "What we predict" }).getByRole("heading", { level: 3 })).not.toHaveText(/\d/);
});
```

Any other test in this file that targets the removed cards or tiles (for example, the one at about line 264 using `screen=Dashboard&fixture=planning`) must be re-pointed to the new regions in the same way as Task 12 Step 4.

- [ ] **Step 3: Add** `e2e/quick-actions.spec.ts`:

```ts
import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 941 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/e2e/review.html?screen=Dashboard&fixture=planning");
  await expect(page.getByRole("region", { name: "What we predict" })).toBeVisible();
});

test("Ctrl K opens quick actions and Enter follows the active page", async ({ page }) => {
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Quick actions" });
  await expect(dialog).toBeVisible();
  await page.keyboard.type("shortage");
  await expect(dialog.getByRole("option", { name: /Shortage alerts/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
});

test("searching finds SKUs by their product's name", async ({ page }) => {
  await page.getByRole("button", { name: "Search or jump to" }).click();
  await page.keyboard.type("linen");
  const dialog = page.getByRole("dialog", { name: "Quick actions" });
  await expect(dialog.getByRole("group", { name: "SKUs" }).getByRole("option")).toHaveCount(3);
  await expect(dialog.getByRole("group", { name: "Products" }).getByRole("option", { name: /Review linen shirt/ })).toBeVisible();
});

test("Escape closes quick actions and returns focus to the search box", async ({ page }) => {
  const trigger = page.getByRole("button", { name: "Search or jump to" });
  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Quick actions" })).toBeHidden();
  await expect(trigger).toBeFocused();
});
```

- [ ] **Step 4: Run the specs.** Playwright starts `npm run dev` on :5173 unless one is already running there. Check who owns :5173 first: `netstat -ano | grep :5173`. If another session's Vite holds it, set `E2E_BASE_URL` to your own server's URL.

Run: `cd frontend && npx playwright test e2e/premium-minimal.spec.ts e2e/quick-actions.spec.ts e2e/forecast.spec.ts e2e/sku-board.spec.ts`
Expected: the new tests pass. Known pre-existing failures (the palette assertions, and the billing specs if run) stay listed in `verification.md`. Restore any tracked PNGs under older `docs/audit/*` folders that the design specs overwrite: `git diff --stat -- docs/audit` must show only this work's folder.

- [ ] **Step 5: Commit** the new spec only:

```bash
git add -- frontend/e2e/quick-actions.spec.ts
git commit -m "test(e2e): quick actions keyboard and search" -- frontend/e2e/quick-actions.spec.ts
```

---

### Task 17: `DESIGN.md`

**Files:**
- Modify (in-flight, do not commit): `frontend/DESIGN.md`

- [ ] **Step 1: Write the failing check.** Add to `src/styles/glass-contrast.test.ts`:

```ts
it("documents the glass system and the forecast-first composition in DESIGN.md", () => {
  const doc = readFileSync("DESIGN.md", "utf8");
  for (const phrase of ["Subtle frost", "surface-glass", "Quick actions", "What we predict", "Standard forecast", "WinButton", "Disclosure"]) {
    expect(doc, phrase).toContain(phrase);
  }
  expect(doc).not.toContain("8/4 split");
});
```

Run: `npx vitest run src/styles/glass-contrast.test.ts`
Expected: FAIL.

- [ ] **Step 2: Rewrite the sections.**

**"Visual direction":** replace the first paragraph with:

> Graphite and cobalt on **Subtle frost** (chosen 16 November 2026). A static app wash of four soft light fields (cobalt, mint, violet, sky at 45% in light, 22% in dark) sits behind the shell. Navigation, the top bar, cards, tiles, dialogs, drawers and popovers are frosted glass (`surface-glass`, or `surface-glass-strong` for overlays), so the wash seeps through subtly. Data tables, form controls and chart plots stay solid so numbers you compare sit on a predictable surface. Without blur support, or when someone asks for reduced transparency, every glass surface becomes opaque. Text tokens keep at least 4.5:1 on worst-case glass in both themes (`glass-contrast.test.ts`). The old "no gradients / flat panels" constraint is lifted only for this app wash; nothing else uses decorative gradients or glows.

**"Composition":**
- Replace the first paragraph (rail and header) with the new shell: the grouped nav per spec §5.1–5.2, the floating glass top bar with breadcrumbs from `src/config/navigation.ts`, the small "Search or jump to…" box with its Ctrl K / ⌘K label, and **Quick actions** (pages, actions, SKU and product search).
- Replace the dashboard paragraph (the one starting "The dashboard follows the user's redesign of 8 November 2026") with the predict → act → check order of spec §6, ending with the Playwright widths 390, 768, 1280, 1440 and 1672px.
- Replace the "Forecasts and Hybrid Forecasts share one SKU board" paragraph's first sentence with the one Forecasts area (Standard forecast | Hybrid · Scenario) of spec §7. Keep the board description that follows.

**"Motion and accessibility":** add:

> The WinButton (the page's one primary CTA) slides its label up into a win message and turns green on hover and keyboard focus (280ms). Touch devices keep the label; reduced motion swaps without movement; the accessible name never changes.

**Components table:** add rows for `ForecastHero`, `WinButton`, `Disclosure`, `StepSection`, `QuickActions` and `navigation.ts`, with one-line notes taken from this plan's Interfaces blocks.

- [ ] **Step 3: Run the check**

Run: `npx vitest run src/styles`
Expected: PASS (and baseline-only failures elsewhere in `src/styles`, if any).

- [ ] **Step 4: Commit** the test file only if it has no other uncommitted hunks (it is new from Task 1, so it is committable):

```bash
git commit -m "test(design): DESIGN.md records the glass system and forecast-first layout" -- frontend/src/styles/glass-contrast.test.ts
```
Add `DESIGN.md` to "Uncommitted edits".

---

### Task 18: Live walk, verification, review, report

**Files:**
- Modify: `docs/audit/2026-11-16-forecast-first-glass/verification.md`
- Create: screenshots in `docs/audit/2026-11-16-forecast-first-glass/`

- [ ] **Step 1: Run the full checks (AGENTS.md §7)**

Run: `cd frontend && npm run typecheck && npm run lint && npm test -- --reporter=dot 2>&1 | tail -40`
Run: `cd backend && uv run pytest tests/test_catalog_search.py tests/test_catalogue_pagination.py -q`
Expected: typecheck and lint clean. Vitest shows no failures beyond the Task 0 baseline. Paste the real output into `verification.md`.

- [ ] **Step 2: Live walk on real data**
  - Start the dev stack with the `sanket-dev-stack` launch entry, or `sanket-dev-stack-alt` if :5173 is taken. Check port ownership before trusting anything you see.
  - Sign in to the **sample-ethnicwear** workspace (or the user's Swecha workspace). Do not enter real credentials yourself; ask the user to sign in if needed.
  - Walk each screen in light **and** dark, at 1440px and 390px:
    - the dashboard
    - Forecasts (Standard and Hybrid)
    - quick actions: Ctrl K, a real SKU search, Upload sales data, Run hybrid forecast
    - the nav groups and the collapsed rail pop-out
    - one page each from Catalog, Inventory and Analytics, to confirm the glass sweep
  - Check that scrolling the dashboard and Forecasts stays smooth.
  - Save screenshots named `<screen>-<theme>-<width>.png` in the audit folder.
  - Record anything that looks wrong as a finding. Fix findings under systematic debugging, then re-walk.

- [ ] **Step 3: Review.** Invoke `superpowers:requesting-code-review` on the whole diff, both committed and uncommitted. Address the findings that hold up, using `superpowers:receiving-code-review`.

- [ ] **Step 4: Verify before claiming done.** Invoke `superpowers:verification-before-completion`. Re-run Step 1, and finish `verification.md`:
  - the task log
  - the uncommitted edits list (every in-flight file you changed)
  - adaptations
  - the improvements log (every improvement you made under the standing mandate)
  - screenshot links
  - anything not verified, and why

- [ ] **Step 5: Commit the evidence**

```bash
git add -- docs/audit/2026-11-16-forecast-first-glass
git commit -m "docs(audit): verification and live evidence for the forecast-first glass redesign" -- docs/audit/2026-11-16-forecast-first-glass
```

- [ ] **Step 6: Report to the user**
  - what shipped (by screen)
  - the improvements you made on your own, with why
  - what is committed vs left uncommitted for their review
  - test results with real numbers
  - anything not done or not verified
  - the open product question that remains: Decisions vs the Buying sheet's "what to buy"

---

## Self-review against the spec

| Spec section | Task(s) |
|---|---|
| §3 Improve as you build | Standing mandate section; logged in Tasks 0 and 18 |
| §4 Glass tokens, wash, surfaces, fallbacks, contrast | 1, 2, 15 |
| §4.5 `DESIGN.md` | 17 |
| §5.1 Navigation config | 5 |
| §5.2 Sidebar | 10 |
| §5.3 Top bar, theme store | 6, 9 |
| §5.4 Quick actions and intents | 6, 8, 9, 12 (refreshBrief), 14 (autoRun, openConnector) |
| §6 Dashboard | 11, 12 |
| §7 Forecasts area, Standard tab, Hybrid tab | 13, 14 |
| §8 `ForecastHero` | 11 |
| §9 `WinButton`, `Disclosure` | 3, 4 |
| §10 Backend search | 7 |
| §11 Motion and accessibility | 3, 4, 8, 10 (tests) |
| §12 Testing and verification | each task, plus 16 and 18 |
| §13 Working-tree rules | Global Constraints, the working tree section, every commit step |

**Refinements to the spec, made while planning:**
- Export buttons sit in a toolbar row at the top of the Standard tab, not in the page header. The page header is shared by both tabs, and only the Standard tab has exports.
- The hero headline is `h3` under each numbered section's `h2`, so the heading outline does not skip a level.
