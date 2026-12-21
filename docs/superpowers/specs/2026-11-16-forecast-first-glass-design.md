# Forecast-first glass redesign — design spec

**Date:** 16 November 2026
**Branch:** `design/premium-minimal-pass-2` (build in place; see §13)
**Status:** design approved by the user in chat on 16 Nov 2026, through three mockups
**Mockups (approved):** `docs/audit/2026-11-16-forecast-first-glass/mockups/`
`glass-direction.html` (option A chosen), `nav-and-quick-actions.html`, `forecasts-page.html`
**Implementation plan:** `docs/superpowers/plans/2026-11-16-forecast-first-glass.md`

---

## 1. Why

Clients buy Sanket for its forecasting: demand forecasting, hybrid (trend-adjusted)
forecasts and the supply-chain plan that follows from them. Everything else is
optional. Today the app does not show that. The dashboard opens on four KPI tiles,
the forecast is one card among six, and Forecasts and Hybrid Forecasts are two
separate pages listed below Buying sheet and Decisions.

This pass makes the forecast the main attraction and lifts the whole look:

1. Elevate the design using current best practice.
2. Build hierarchy and group elements by relationship.
3. Add delight: the main primary button changes its text to a "win" on hover, with animation.
4. Use frosted glass so the background seeps through subtly. Panels layered on top are frosted too.
5. Base the hierarchy on the order of operations, and fold unimportant content into accordions.
6. Calm the left nav: fold related pages into one area, label the groups, and give every item an icon.
7. Replace a big search bar with a small search box in the top bar, labelled with its
   Ctrl K / ⌘K shortcut, which opens a quick actions modal.

## 2. Decisions the user made

| Question | Answer |
|---|---|
| Scope | Shell + Dashboard + Forecasts (Forecasts and Hybrid merged into one area with tabs) |
| Glass strength | **A · Subtle frost**: soft cobalt and mint light behind everything; every panel frosted |
| Quick actions content | Jump to pages, run actions, search SKUs and products. **No AI in the modal**: the Sanket AI panel stays where it is |
| Folded nav (mockup 2) | Approved as shown |
| Quick actions modal (mockup 2) | Approved as shown |
| Merged Forecasts page (mockup 3) | Approved as shown |
| Builder | Claude Fable, in a new session, from the hand-off prompt |
| Improve as you go | Standing approval, see §3 |

**One technical change after approval:** SKU/product search is one new endpoint,
`GET /api/v1/products/search` (§10), not a `q` filter on two list endpoints. That
means one request per keystroke instead of two, and each SKU result carries its
product name, which `SkuOut` does not have. The existing list endpoints stay as they are.

## 3. Standing mandate: improve as you build

The user's instruction, 16 Nov 2026: *while redesigning, if you find or feel you can
add or improve a feature, go ahead and implement it.*

This is standing approval. The builder does not stop to ask before an improvement
that falls inside the guardrails below. The guardrails come from `AGENTS.md`, which
binds every agent in this repo; the user's instruction does not lift them.

1. **Same discipline.** An improvement still starts with a failing test
   (`superpowers:test-driven-development`). It still fails honestly: no invented or
   placeholder figures, and missing data is shown as unavailable. Icons come only from
   `src/components/ui/icons.tsx`. RLS is never bypassed. No live payment keys.
2. **Stay on the product's centre.** Prefer improvements that make forecasting, the
   buy plan, or the surfaces this pass redesigns clearer, faster, more trustworthy or
   more delightful. Examples: a broken state you notice, a confusing label, a missing
   empty state, a quick action that would save a step, a page panel the glass sweep missed.
3. **Ask the user first** (these stay gated, as in `AGENTS.md` §3A):
   - database migrations or schema changes
   - new runtime dependencies
   - changes to auth, tenancy, RBAC or billing
   - removing a page or feature
   - changing what a business number means or how it is calculated
   - anything that sends messages or email, or calls a new external service
4. **One improvement, one unit.** Each improvement gets its own tests and, where its
   files are committable (§13), its own commit, so it can be reverted on its own.
5. **Finish the task in hand first.** Do improvements between plan tasks, never in the
   middle of one.
6. **Log every improvement** in the "Improvements log" section of
   `docs/audit/2026-11-16-forecast-first-glass/verification.md`: what, why, files,
   tests and evidence. List them in the final report to the user.

## 4. Visual system: subtle frost

### 4.1 Tokens (`src/styles/index.css`)

Light (`:root`):

| Token | Value |
|---|---|
| `--wash-canvas` | `#EEF1F6` |
| `--wash-opacity` | `0.45` |
| `--glass-bg` | `rgb(255 255 255 / 0.70)` |
| `--glass-bg-strong` | `rgb(255 255 255 / 0.84)` (modals, popovers, drawers) |
| `--glass-border` | `rgb(255 255 255 / 0.65)` |
| `--glass-edge` | `rgb(21 23 28 / 0.06)` (outer hairline, so panels never melt into a pale wash) |
| `--glass-highlight` | `inset 0 1px 0 rgb(255 255 255 / 0.70)` |
| `--glass-shadow` | `0 8px 28px -14px rgb(30 40 80 / 0.28)` |
| `--glass-blur` | `18px` |
| `--glass-saturate` | `170%` |

Dark (`.dark`): `--wash-canvas` `#0F1115`, `--wash-opacity` `0.22`,
`--glass-bg` `rgb(23 26 32 / 0.62)`, `--glass-bg-strong` `rgb(23 26 32 / 0.84)`,
`--glass-border` `rgb(255 255 255 / 0.08)`, `--glass-edge` `rgb(0 0 0 / 0.35)`,
`--glass-highlight` `inset 0 1px 0 rgb(255 255 255 / 0.05)`,
`--glass-shadow` `0 10px 30px -14px rgb(0 0 0 / 0.6)`.

### 4.2 The wash

`.app-wash` replaces `.motion-bg` in `AppShell`. It is a `position: fixed; inset: 0`,
`pointer-events: none`, `aria-hidden` layer behind everything. It holds four static
radial light fields at `--wash-opacity`:

- cobalt `#6F8BFF` at 18% 12%
- mint `#5ED6C3` at 88% 18%
- violet `#9C8CFF` at 70% 92%
- sky `#7FD0FF` at 30% 85%

It never animates. `body` and the shell background become `--wash-canvas`.

### 4.3 Surfaces

- `.surface-glass`: `background: var(--glass-bg)`,
  `backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate))` plus the
  `-webkit-` prefix, a 1px `--glass-border` border, and box-shadow
  `var(--glass-highlight), 0 0 0 1px var(--glass-edge), var(--glass-shadow)`.
- `.surface-glass-strong`: the same, on `--glass-bg-strong`.
- Tailwind exposes both as `bg-glass` / `bg-glass-strong` utilities, or the plan uses
  the classes directly. No raw `rgba` in page components.

**Where glass goes:**
- the sidebar, as a floating panel with a 10px inset on `lg+`
- the top bar, as a floating bar
- `Card`, `MetricTile`, `Section` (only where it draws a panel), the `DataChat` panel
- `Modal`, `Drawer`, `ConfirmDialog`, the profile and notifications popovers, and the
  quick actions modal (these use the strong variant)
- a sweep of page-level panels that hand-roll `rounded-2xl border border-line bg-surface` (plan Task 14)

**Where glass does not go:**
- data tables (the `Table` scroll region stays `--surface`)
- form controls (inputs, selects and textareas stay solid)
- chart plot areas and tooltips
- the Buying sheet's client matrix, which keeps its own palette and vocabulary

The reason is the same everywhere: numbers you compare must sit on a solid, predictable surface.

### 4.4 Fallbacks and accessibility

- `@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))`:
  glass variables fall back to `--surface` (opaque).
- `@media (prefers-reduced-transparency: reduce)`: the same opaque fallback, and the wash is hidden.
- **Contrast.** `--text`, `--text-muted` and `--text-subtle` must each reach **4.5:1**
  against the worst-case blended glass colour (the strongest wash colour at
  `--wash-opacity` over `--wash-canvas`, then `--glass-bg` over that), in both themes.
  A unit test computes this from the token values (plan Task 1). Worked example, light
  theme, `--text-subtle` `#626876` on the cobalt corner ≈ `#E9EDFE` gives **4.79:1**.
  It passes, with little margin. That margin is why the wash stays at 0.45 and option B was rejected.
- **Performance.** Blur is fixed at 18px; there are no animated blurs and the wash is static.
  Scrolling the dashboard and Forecasts page must stay smooth on the sample workspace
  (checked in the live walk).

### 4.5 `DESIGN.md`

Rewrite the visual-direction and composition sections. Glass is now part of the
system, which reverses "static information panels do not lift / shadows identify
floating controls only" and the old "no gradients/orbs" constraint: soft static light
fields are allowed **only** as the app wash. Record the new nav, the top-bar search,
quick actions, the dashboard order and the merged Forecasts page. Remove the
8 November dashboard layout description (the 4 tiles and the 8/4 grid), which this replaces.

## 5. Shell

### 5.1 One navigation config: `src/config/navigation.ts`

A single source of truth feeds the sidebar, the breadcrumbs and the quick actions
"Go to" list. It replaces the three hand-written lists, which already disagree: the
breadcrumbs say "Market Trends" and "Analytics" for pages the nav calls
"Trend Analysis" and "Measure".

```ts
export interface NavLeaf { id: string; label: string; to: string; exact?: boolean; keywords?: string[] }
export interface NavEntry extends NavLeaf { icon: AppIcon; badge?: "decisions" | "risk"; children?: NavLeaf[]; industries?: IndustryCode[] }
export interface NavGroup { id: string; label: string | null; placement: "main" | "footer"; entries: NavEntry[] }
export const NAV_GROUPS: NavGroup[];
export const HIDDEN_ROUTES: (NavLeaf & { group: string; parent?: string })[]; // reachable, not in the sidebar
export function navForIndustry(industry: IndustryCode): NavGroup[];
export function breadcrumbsFor(pathname: string): { label: string; href?: string }[];
export function allDestinations(industry: IndustryCode): Destination[]; // for quick actions
```

| Group | Entry (icon) | Children / route |
|---|---|---|
| **Forecasting** | Dashboard (`LayoutDashboard`) | `/workspace` (exact) |
| | Forecasts (`LineChart`) | `/workspace/forecasts`; active on `/workspace/forecasts/*` |
| | Buying sheet (`ShoppingBag`) | `/workspace/buying-sheet` |
| | Decisions (`Target`, badge `decisions`) | `/workspace/decisions` |
| **Stock** | Catalog (`Boxes`) | Products `/workspace/products`, SKUs `/workspace/skus` |
| | Inventory (`Warehouse`, badge `risk`) | Stock levels `/workspace/inventory`, Shortage alerts `/workspace/alerts` |
| **Insights** | Analytics (`BarChart3`) | Sales `/workspace/sales-analytics`, Market trends `/workspace/trends`, ROI `/workspace/roi` |
| **Compliance** (pharma only) | GxP batches (`ShieldCheck`) | `/workspace/pharma/batches` |
| *(footer, no label)* | Data & connections (`Database`) | Data quality `/workspace/data-quality`, Integrations `/workspace/integrations`, WhatsApp digest `/workspace/notifications` |
| | Settings (`Settings`) | `/workspace/settings` |

`HIDDEN_ROUTES` covers pages that exist but have no sidebar entry today:

| Page | Route | Belongs to |
|---|---|---|
| Live sales | `/workspace/live-sales` | Insights › Analytics |
| Financial impact | `/workspace/financial` | Insights › Analytics |
| Webhooks | `/workspace/webhooks` | Data & connections |
| Billing | `/workspace/billing` | Account |
| Profile | `/workspace/profile` | Account |

They appear in breadcrumbs and in quick actions, not in the sidebar.
Detail routes (`products/:id`, `skus/:id`) add a final "Detail" crumb.

A test asserts that every `/workspace` child route in `App.tsx` resolves to a config
entry, a child or a hidden route, so a new page cannot be added without a breadcrumb.

### 5.2 Sidebar

- On `lg+`, a floating glass panel (`m-2.5`, `rounded-2xl`), 244px expanded and 72px
  collapsed (as today). Below `lg` it is the existing drawer, glass-strong, keeping
  today's focus trap, inert handling, Escape and swipe-to-close behaviour.
- **Group labels** are sentence case at 11px semibold `--text-subtle`. That replaces
  the uppercase, widely tracked labels, which `DESIGN.md` already discourages.
- **Leaf entry:** icon (18px) and label. Active state: `--accent` text on an
  `accent-soft` fill, plus the left indicator bar.
- **Parent entry** (has `children`): a button with icon, label, optional badge and a
  chevron, carrying `aria-expanded` and `aria-controls`. Its children render indented
  with a hairline guide. A parent is **open automatically** while the current route is
  one of its children and cannot be closed then. Otherwise it toggles. Open state is
  kept per browser (`localStorage` key `sanket.nav.open`, read and written in try/catch).
- **Badges:** Decisions shows the open-decision count (as today). Inventory shows the
  risk count, which used to sit on Shortage alerts. Same queries as today.
- **Collapsed rail:** icons only. A leaf shows today's tooltip. A parent shows a glass
  pop-out listing its children on hover and on keyboard focus; the pop-out's links are
  focusable, and Escape closes it.
- The footer keeps Data & connections, Settings, the Collapse button (`Ctrl + /`
  shortcut unchanged) and the build stamp.

### 5.3 Top bar

A floating glass bar, 56px tall. In order:

1. mobile menu button (below `lg`)
2. breadcrumbs from `breadcrumbsFor()`
3. pushed right: **search box** (`button`, 240px on `lg+`; icon-only below `md`) reading
   "Search or jump to…" with a `kbd` of **"Ctrl K"**, or **"⌘K"** on Mac/iOS
   (`/Mac|iPhone|iPad/` against `navigator.platform || navigator.userAgent`)
4. industry badge
5. GxP badge (pharma)
6. avatar with the profile popover (glass-strong)

The standalone "Sign out" ghost button and the role chip move into the profile popover,
which already has Sign out, so the bar is calmer. Theme state moves out of `TopBar`
into `src/stores/theme.ts` (zustand; same `sanket.theme` key), so quick actions can toggle it too.

### 5.4 Quick actions modal: `src/components/layout/QuickActions.tsx`

**Opening and closing**
- Opens from the search box, **Ctrl+K** or **⌘+K** (either modifier on any platform),
  or the store's `open()`. The shortcut is handled once on `window` and calls
  `preventDefault`. Pressing it again closes the modal.
- A glass-strong panel 600px wide (`calc(100vw - 32px)` on phones), 12vh from the top,
  over a `rgb(20 24 40 / 0.18)` scrim. The scrim click closes it.
- `useDialogFocus` handles Escape, the scroll lock and focus restore. The input takes
  focus on open.

**Accessibility (combobox pattern)**
- The dialog: `role="dialog"`, `aria-modal="true"`, `aria-label="Quick actions"`.
- The input: `role="combobox"`, `aria-expanded="true"`, `aria-controls` pointing at the
  listbox, `aria-activedescendant` on the active option, `aria-autocomplete="list"`.
- The list: `role="listbox"`. Each section is `role="group"` with `aria-label`; items are `role="option"` with `aria-selected`.
- ArrowDown/ArrowUp move the active option and wrap. Home/End keep moving the text
  caret, as the ARIA editable-combobox pattern expects. Enter activates. Mouse hover
  sets the active option.
- A polite live region announces the result count after each search
  ("5 results", "Search unavailable").

**Content with an empty query**
- **Actions**
  1. Run hybrid forecast: navigate to `/workspace/forecasts/hybrid` with router state `{ autoRun: true }`
  2. Refresh dashboard brief: navigate to `/workspace` with state `{ refreshBrief: true }`
  3. Upload sales data: navigate to `/workspace/integrations` with state `{ openConnector: "csv_upload" }`
  4. Switch to dark mode / Switch to light mode
  5. Collapse navigation / Expand navigation
  6. Sign out
- **Go to:** every destination from `allDestinations(industry)` in nav order, showing
  icon, label and its group label on the right.

**Content once the query is 2+ characters** (trimmed). Sections appear only when they
have matches, in this order:
1. **SKUs** (≤5)
2. **Products** (≤5)
3. **Go to** (destinations whose label or keywords contain the query, case-insensitive)
4. **Actions** (same rule)

Matched substrings are wrapped in `<mark>`. A one-character query filters Go to and
Actions only; no request is sent.

**Search requests**
- Debounced 200ms. An `AbortController` cancels the previous request.
  `catalogApi.search(q, signal)` calls `GET /api/v1/products/search?q=…&limit=5`.
- A SKU opens `/workspace/skus/:id`; a product opens `/workspace/products/:id`.
- **States (fail honestly):**
  - while loading: a row "Searching SKUs and products…"
  - on error: a row "SKU and product search is unavailable. Pages and actions still work."
    This is never shown as "no matches".
  - with no match from a successful search: "No SKU or product matches "{q}"."

**Router-state intents** are consumed once by the destination page and then cleared
with `navigate(location.pathname, { replace: true, state: null })`:
- The Hybrid tab starts a run as if **Run scenario** were pressed.
- The dashboard runs its Refresh brief handler.
- Integrations selects the `csv_upload` connector once connectors load. If that
  connector is not listed, it shows a toast saying the upload connector is unavailable.

## 6. Dashboard (`PlanningBriefDashboard.tsx`)

The order follows the order of operations: **predict → act → check**.

`PageHeader` keeps the title "Dashboard", the greeting and the decision summary (same
copy and the same failed-decisions alert), plus **Refresh brief** (secondary). The
"View latest insights" link is removed (trends stay one click away in the nav and in quick actions).

Every numbered section is a `<section aria-labelledby>` whose visible `h2` is a small
numbered label ("1 · What we predict").

### Section 1 · What we predict: `ForecastHero` (§8), full width

| Field | Source |
|---|---|
| Source pill | `describeSource(forecast.data?.source).short`, e.g. "Chronos zero-shot", or "Hybrid trend-adjusted" when `source === "hybrid-trend-fused"` |
| Eyebrow | "Next {n} weeks · saved {relative time}" |
| Headline | "About **{units} units** will sell in the next {n} weeks". Units = rounded sum of aggregated p50s. Never shown without rows. |
| Lede | change vs the same number of recorded weeks: "▲ 8% more than the last 12 recorded weeks" / "▼ … fewer" / "About the same as the last 12 recorded weeks" (\|change\| < 1%) / "Not enough recorded history to compare" / "Recorded history unavailable to compare". Then "Busiest week: w/c 22 Dec." |
| Chart | the existing `ForecastChart` (compact, 260px), history plus the aggregated portfolio, with the existing range description |
| Fact: Busiest week | max p50 week value and "w/c {date}" |
| Fact: How sure we are | "{confident} of {total} SKUs", where confident = band `high` or `moderate`, with the note "have a confident forecast". If the confidence query failed: "Unavailable" and "Confidence could not be loaded". |
| Fact: How it's made | `describeSource().detail`, first sentence |
| Primary | `WinButton` **Plan my next order** → `/workspace/buying-sheet` |
| Secondary | link **Open forecasts** → `/workspace/forecasts` |
| Status slot | the existing `ForecastRunStatus` and the error copy |

States mirror today's `demandTile` ordering exactly: rows → failed load → generation
failed → loading → generating → no forecast. In every non-ready state the headline is
a sentence ("No forecast yet: upload sales history to begin"), never a number, and the
facts show "—" with a reason.

### Section 2 · What to do about it: three equal cards

The grid is 12 columns: each card spans 4 on `xl`, 2 per row on `md`, and they stack on phones.

1. **Buy plan:** the existing `BuyPlanBrief`, compact: units to make, the demand split bar and legend, and a link to the Buying sheet.
2. **Top decision:** extracted from today's "Stock actions" card into
   `components/dashboard/TopDecision.tsx`:
   - product image (when known), SKU code and headline
   - cover days and service level
   - "Why this is happening" (reasons) inside a disclosure
   - facts: **Orders due** (`totals.purchase_orders`, units) and **Revenue at risk**
     (`totals.revenue_protected`, same unavailable rules)
   - **Accept recommendation** and **Review order** buttons
   - when no decision exists: today's "Decision readiness" content and buttons
3. **Stock at risk:** the `stockoutRisk` count (same calculation) and
   "items will run out before new stock arrives", with a link to Shortage alerts.
   Loading and unavailable states match today's tile.

### Section 3 · Folded: two `Disclosure`s (§9), closed by default

| Disclosure | Summary line when closed | Content |
|---|---|---|
| **Stock check** | "{n} SKUs low on cover" from coverage, or "Inventory unavailable" | `InventorySnapshot` and `BestSellers` side by side (`xl` 8/4) |
| **Can you trust this forecast?** | a warning badge with `warnings` plus low-confidence count, or "No warnings" | `DataHealth` (unchanged links: data warnings, low-confidence SKUs, critical issues, assumed lead times) and the range explanation text |

**Removed:**
- the four-tile row (`KpiTrendCard` usage on this page)
- the 8/4 card grid
- the "Stock actions" card as a whole (its content moves into Top decision)

**Moved:** Expected demand → hero headline; change → hero lede; Orders due and Revenue
at risk → Top decision; Stockout risk → Stock at risk.

## 7. Forecasts page: one area, two tabs

### 7.1 Routes and page shell

Both routes stay. In `App.tsx`, `forecasts` renders `<ForecastsArea tab="standard" />`
and `forecasts/hybrid` renders `<ForecastsArea tab="hybrid" />`. `ForecastsArea`
(`src/pages/ForecastsArea.tsx`) renders:

- a `PageHeader`: industry eyebrow, title **"Forecasts"**, and the export actions
  (Excel, Signals CSV) on the standard tab when a result exists
- **route tabs**: a `nav aria-label="Forecast type"` holding two `NavLink`s styled as a
  glass segmented control with `aria-current="page"`. They are links, not WAI-ARIA
  tabs, because each is its own address. The labels are "Standard forecast" and
  "Hybrid" with a small amber **Scenario** tag.
- the tab body

### 7.2 Standard tab (from today's `Forecasts.tsx`)

When the average-sales projection is available, a compact `SegmentedControl` labelled
"Method", with options Chronos model and Average-sales projection, sits above the hero.
That is today's behaviour, moved.

**Chronos view:**
1. **The answer.** `ForecastRunStatus`, retry and errors as today. Then `ForecastHero`:
   - source pill from `describeSource`
   - eyebrow "{h} weeks · saved {time} · {total} SKUs forecast, {omitted} not"
   - headline and lede as on the dashboard, using the same `aggregateForecast`, now
     moved to `src/components/charts/forecastAggregate.ts`, and weekly history
   - facts: Busiest week, How sure we are, Horizon ("12 weeks", "recommended for {industry}")
   - primary `WinButton` **Plan my next order**
2. **Product by product.** The existing `ForecastBoard`, unchanged inside.
3. **Settings and fine print**, as `Disclosure`s, closed:
   - **Forecast settings:** the horizon presets, the model text and **Refresh forecast**. Today's `details` content.
   - **How sure is each SKU?** `ForecastConfidencePanel`.
   - **SKUs not forecast ({n}):** the omissions table. Rendered only when n > 0.
   - **How to read the range:** today's Run details drawer content (model detail,
     history used, `QuantileGuide`); the validation note "Chronos has not been shown to
     beat simple baselines on every SKU. Validate forecasts against your own sales before
     relying on them."; and the no-external-signals note linking to the Hybrid tab. The
     drawer is removed.

The four `MetricTile`s fold into the hero: SKUs forecast and not forecast go to the
eyebrow, Horizon to a fact, Model to the source pill. **Average-sales projection view:**
unchanged content, glass via the kit.

### 7.3 Hybrid tab (from today's `HybridForecasts.tsx`)

1. **The answer.** `ForecastHero` with `variant="scenario"`:
   - source pill "Hybrid trend-adjusted"
   - an amber badge **"Scenario · not validated"**
   - eyebrow "{h} weeks · run {time} · {series_count} SKUs"
   - headline: "About **{base.horizon_total} units** in the next {h} weeks if recent
     trends hold". The latest-run endpoint returns a summary without per-SKU
     `series` (`HybridSummary`), so the total comes from `scenarios.base.horizon_total`
     and the hero has **no chart**.
   - lede: "Trends move the baseline by {median_shift_pct}%" with sign, then
     "Low scenario {pessimistic.horizon_total} · high scenario {optimistic.horizon_total}"
   - a second notice line: "Advice on the product cards still comes from your normal forecast."
   - a notice line, always visible and never folded: "Scenario only: recent signals
     adjust the baseline using hand-set assumptions. Not validated to improve accuracy;
     no shortage alerts are raised."
   - facts: Trend shift, Range change (`band_change_pct`), Horizon
   - primary: **Run scenario** (plain primary `Button`, not `WinButton`). Today's
     run/progress/stale-queue status block sits in the status slot.
   - when there is no saved run: today's `UnavailableState` copy, in the hero
2. **What the trends changed and why.** `ForecastChangeExplanation`, `TrendPanel` and the scenario `MetricTile`s, as today.
3. **Product by product.** `ForecastBoard source="hybrid"`.
4. **Folded:** "Scenario setup" (horizon input, industry scope, the disabled alerts
   checkbox) and "How to read these forecasts" (`ForecastExplainer`).

The `autoRun` router state (§5.4) triggers the same mutation as Run scenario, once.

**Honesty rule for both tabs:** the source pill comes only from the saved run's
`source`/`data_source` fields. If they are absent it reads "Source not recorded";
it never defaults to a model name.

## 8. `ForecastHero` (`src/components/forecast/ForecastHero.tsx`)

```ts
interface ForecastHeroProps {
  variant?: "forecast" | "scenario";
  sourceLabel: string;                 // never assumed; "Source not recorded" when absent
  badge?: ReactNode;                   // e.g. Scenario · not validated
  meta?: ReactNode;                    // eyebrow trailing text
  state: "ready" | "loading" | "generating" | "failed" | "unavailable" | "empty";
  stateTitle?: string;                 // sentence shown instead of the headline when not ready
  stateReason?: string;
  units?: number; weeks?: number;      // required when state === "ready"
  lede?: ReactNode;
  chart?: ReactNode;                   // ForecastChart element
  facts: { label: string; value: ReactNode; note?: ReactNode }[]; // value null → "—" + note
  primaryAction?: ReactNode; secondaryAction?: ReactNode;
  status?: ReactNode; notice?: ReactNode;
  headingLevel?: 2 | 3;               // default 3
}
```

- Layout on `lg+`: two columns (`1fr` | `220px` facts and actions); stacked below that.
- The hero sits inside a numbered section whose `h2` names it ("What we predict",
  "The answer"), so the headline is an `h3` on both pages.
- Headline wording by variant: `forecast` → "About N units will sell in the next W
  weeks"; `scenario` → "About N units in the next W weeks if recent trends hold".
- `chart` is optional; the Hybrid hero has none (§7.3).
- Units are tabular-figured and `--accent` coloured.
- The whole hero is one glass card with 20px padding and a 20px radius (the dashboard
  hero radius in `DESIGN.md`).

## 9. Small kit additions

- **`WinButton`** (`src/components/ui/WinButton.tsx`). Props: `ButtonProps` plus
  `winLabel: string`.
  - Renders `.btn-primary .btn-win`. Inside are the label span and an `aria-hidden`
    win span: a `Check` icon plus `winLabel`, e.g. "You're ahead of demand".
  - On `:hover` and `:focus-visible` (only under `@media (hover: hover)` for hover):
    the label slides up and out (`translateY(-110%)`, 280ms
    `cubic-bezier(.2,.8,.2,1)`) and the win label slides in. The background moves to a
    win gradient `#0E8053 → #0A6844` with white text in both themes, and the button
    lifts 1px. White on `#0E8053` is about 5:1. The mockup's lighter `#1FA971` was only
    about 3:1, so it is not used.
  - With `prefers-reduced-motion`, the swap happens without transform or transition.
  - The accessible name is always the label.
  - Used exactly twice: the dashboard hero and the Standard tab hero.
- **`Disclosure`** (`src/components/ui/Disclosure.tsx`): a `<details>`/`<summary>` glass row.
  - Shows title, an optional summary line or badge on the right, and a rotating chevron.
  - Takes an optional `persistKey`: open state is saved in `localStorage` under
    `sanket.disclosure.{key}`, with every access in try/catch, and it renders correctly without storage.
  - Children render in a padded body. Keyboard and screen-reader behaviour come from native `details`.

## 10. Backend: `GET /api/v1/products/search`

Lives in `app/routers/products.py`, declared **before** `GET /products/{product_id}`,
with the same dependencies as `list_products`
(`ActiveIndustry`, `TenantId`, gated router).

```
GET /api/v1/products/search?q=kurt&limit=5
200 {
  "skus":     [{ "id", "sku_code", "product_id", "product_name", "is_active" }],
  "products": [{ "id", "name", "external_id", "category", "sku_count" }]
}
```

**Parameters**
- `q`: `str`, stripped, 2–64 characters after stripping (422 otherwise)
- `limit`: 1–20 per group, default 5

**Matching**
- Case-insensitive `ILIKE`. `\`, `%` and `_` in `q` are escaped and the query uses `ESCAPE '\'`.
- SKUs match on `skus.sku_code`, `skus.external_id`, or the parent `products.name`.
- Products match on `products.name` or `products.external_id`.

**Ordering**
1. exact case-insensitive match on code (SKUs) or name (products)
2. then prefix match
3. then alphabetical by code or name
4. then by id

**Scope**
- Filtered by `tenant_id` and the active industry, exactly like the list endpoints, inside `db.session(str(tenant_id))`, so RLS applies.
- Inactive SKUs are included and flagged.

**Schemas:** `CatalogSearchSku`, `CatalogSearchProduct` and `CatalogSearchOut` in `app/schemas/product.py`.

**Tests** (`tests/test_catalog_search.py`, testcontainers, so Docker Desktop must be running):
- matches by code, by product name and by external id
- case-insensitive
- `%`/`_` taken literally
- `q` shorter than 2 characters (after strip) → 422
- limit cap
- another tenant's rows are never returned
- another industry's rows are never returned
- product `sku_count` is correct

**Frontend:** `catalogApi.search(q, signal)` with the types, in `src/api/products.ts`.

## 11. Motion and accessibility

- Durations follow `DESIGN.md`: 140ms feedback, 200–280ms disclosures and swaps. No perpetual motion.
- Reduced motion is respected everywhere, through the global rule plus the `WinButton` rule.
- Focus is visible on glass. `focus-ring` stays `--accent-ring` at 3px.
- Every new interactive element has a name, every disclosure is native, and the
  combobox follows the ARIA pattern above.
- Mobile at 390px: no horizontal page scroll. The top bar keeps its search icon button.

## 12. Testing and verification

**Before any change, record the baseline:**
- `cd frontend && npm run typecheck && npm run lint && npm test`
- `cd backend && uv run pytest tests/test_catalogue_pagination.py`

Note which tests are already red. Known: 16 palette assertions in `premium-minimal`
fail since the uncommitted cobalt swap; three billing e2e specs are red on main.
Do not chase failures that predate the work.

**Unit (Vitest, failing first):**
- `navigation.test.ts`: route coverage against `App.tsx`, unique ids, breadcrumbs per route, pharma-only entry
- `glass-contrast.test.ts`: worst-case contrast for three text tokens × two themes
- `Sidebar.test.tsx`: group labels, auto-open of the active parent, toggling, badges on parents, collapsed pop-out keyboard access, the mobile drawer still trapping focus
- `TopBar.test.tsx`: platform shortcut label, opening quick actions, Sign out inside the popover
- `QuickActions.test.tsx`:
  - Ctrl+K and ⌘K open and toggle
  - Escape closes and restores focus
  - arrow keys and `aria-activedescendant`
  - Enter navigates
  - a 1-character query sends no request
  - debounce and abort behaviour
  - loading, error and no-match copy
  - each action's effect (navigate with the right state, theme toggles, sign out)
- `WinButton.test.tsx`: accessible name unchanged, win label `aria-hidden`
- `Disclosure.test.tsx`: persistence, and behaviour when storage throws
- `ForecastHero.test.tsx`: every state, headline wording, never a number when not ready, source fallback text
- updated: `PlanningBriefDashboard.test.tsx`, `Forecasts.test.tsx`, `HybridForecasts.test.tsx`, `HybridRoute.test.tsx`, `AppShell.test.tsx`

**Backend:** `tests/test_catalog_search.py` (§10).

**E2E (Playwright):**
- Replace the "dashboard cards line up on one 8/4 grid" and "stack in reading order"
  tests in `e2e/premium-minimal.spec.ts` with **dashboard sections** tests:
  - the hero spans the content width
  - sections appear in order (1, 2, then the two disclosures)
  - the three action cards share top and bottom edges within 1px at 1280/1440/1672px
    and stack at 390/768px
  - the disclosures are closed by default
  - no horizontal scroll at 390px
- Add `e2e/quick-actions.spec.ts`: keyboard open, page navigation, SKU search against the fixture backend.

**Live walk:** on the `sample-ethnicwear` workspace, in light and dark themes, at 1440px and 390px:
- dashboard, Forecasts (both tabs), quick actions (including a real SKU search), the nav groups, and the collapsed rail
- screenshots go to `docs/audit/2026-11-16-forecast-first-glass/`

**Write-up:** `verification.md` in the same folder records the commands run and their
real output, before/after screenshots, and the Improvements log (§3).

## 13. Working-tree rules (this checkout)

- The checkout carries **~400 uncommitted changes** from earlier sessions, and the
  user's own **staged** `backups/backend.env.before-timeout` deletion.
- Never `git add -A`, `git commit -a`, stash, reset, checkout files or switch branches.
- Commit only with an explicit pathspec, `git commit -m "…" -- <paths>`, after checking `git diff --cached --name-only`.
- **Commit:**
  - files this work creates (new components, config, tests, the backend search, the e2e spec)
  - files with no in-flight edits (check with `git diff --stat -- <file>` before the first edit)
  - this spec, the plan and the audit folder
- **Leave uncommitted:** edits to files that already had in-flight changes (for
  example `App.tsx`, `AppShell.tsx`, `Sidebar.tsx`, `TopBar.tsx`,
  `PlanningBriefDashboard*.tsx`, `index.css`, `tailwind.config.ts`, `DESIGN.md`). The
  user reviews them in the diff. This is the pattern the last two dashboard passes used.
- **Dev stack:** default ports :5173/:8000/:8001 via the `sanket-dev-stack` launch entry.
  Check port ownership before trusting a live result. The `sanket-dev-stack-alt` entry
  (:5180/:8020/:8002) is there if :5173 is taken.

## 14. Out of scope

- The Sanket AI panel stays on non-dashboard pages, unchanged apart from glass.
- Restructuring other pages (Products, SKUs, Inventory, Analytics, Data pages) beyond
  the glass sweep, unless the improve-as-you-go mandate (§3) picks something up.
- New business metrics.
- Changes to forecast calculations, the hybrid fusion, or Decisions logic.
- Merging the Decisions and Buying sheet "what to buy" answers. That is an open product
  question with the user; both still appear, in Top decision and Buy plan.

## 15. Risks

| Risk | Mitigation |
|---|---|
| Glass hurts readability of dense numbers | Solid tables, inputs and charts; contrast test; opaque fallbacks |
| `backdrop-filter` cost on long pages | Fixed 18px blur, a static wash, and a live scroll check. If scrolling stutters, drop blur on `Card` below `lg` first. |
| Folding hides something a user relies on | Every closed disclosure states what it holds in its summary line; nothing is deleted, only moved |
| Many in-flight edits in the same files | Read each file fresh before editing; never overwrite another session's change; pathspec commits |
