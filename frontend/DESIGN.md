---
version: 1
name: SANKET Predictive OS — Ink and Cream
reference: User-selected dashboard image, 29 October 2026
---

# Visual direction

Ink and cream, taken from the logo (11 December 2026, replacing graphite and cobalt), on **Subtle frost** (chosen 16 November 2026). A static app wash of four soft warm light fields (45% in light, 12% in dark) sits behind the shell. Navigation, the top bar, cards, tiles, dialogs, drawers and popovers are frosted glass (`surface-glass`, or `surface-glass-strong` for overlays), so the wash seeps through subtly. Data tables, form controls and chart plots stay solid so numbers you compare sit on a predictable surface; a panel that is solid on purpose uses the `surface` class. Without blur support, or when someone asks for reduced transparency, every glass surface becomes opaque. Text tokens keep at least 4.5:1 on worst-case glass in both themes (`glass-contrast.test.ts`), and `glass-sweep.test.ts` stops new hand-rolled solid page panels. The old "no gradients / flat panels" constraint is lifted only for this app wash; nothing else uses decorative gradients or glows. Pages outside the workspace shell (sign-in, onboarding, legal, not found) have no wash and stay solid.

The authoritative implementation is `src/styles/index.css`, consumed by semantic Tailwind colors in `tailwind.config.ts`. Primitive RGB channels feed semantic aliases and opacity-aware utilities; do not duplicate raw colors in page components. Every industry shares the interaction palette while retaining its terminology, features and server-owned scope.

Workspace headings use DM Sans with normal letter spacing and 1.4 line height for readability. Public landing pages retain DM Serif Display. Workspace identity belongs in the header; notifications and appearance controls belong in the profile popover. Single selects use one CSS arrow, shared vertical alignment and native keyboard selection. Trend charts offer line/area/bar; branch and location comparisons offer bar/pie/donut when values can form a meaningful share. Presentation choices persist by chart family in this browser.

Charts must explain themselves without hover. Put the takeaway, dates and units before the plot; keep important values visible. Forecasts use the full card width with labeled past sales, future estimates, a forecast-start marker, regular axis steps and a weekly values disclosure. Explain aggregate bounds separately from individual model intervals. Sales trend plots exclude the unfinished period and show its amount separately. Weekday bars label all seven averages, including zero and missing records. Readiness uses a simple score bar labeled Data readiness, never an accuracy gauge. KPI cards prioritize their figure and comparison over an unexplained sparkline. Category shares carry names, values and percentages beside the chart.

## Tokens

| Role | Light | Dark |
|---|---|---|
| Canvas | #FDF7F0 | #11100E |
| Surface | #FFFDF9 | #1A1815 |
| Secondary surface | #F7F0E7 | #23201C |
| Primary text | #1A1714 | #F6F0E7 |
| Body/label text | #564F46 | #C2B9AD |
| Supporting text | #6C645A | #9E9589 |
| Border | #E7DED2 | #322D27 |
| Primary action | #1A1714 | #F6EDE0 |
| Selected surface | #F1E8DB | #342E26 |
| Recorded chart series | #147D86 | #71C9C8 |
| Expected chart series | #9A6324 | #D9A35F |

Use success, warning and danger colors for evidenced statuses, accompanied by text/icons. Color alone must not communicate risk. Normal-sized text must pass 4.5:1 contrast against its intended surface. Missing data is unavailable, never an inferred zero or a healthy state.

Section colours (`--hue-*`, applied with `.tone-*`) add variety without touching buttons or text: sidebar icons and the selected page's tint are bronze for Forecasting, teal for Stock, plum for Insights, olive for Compliance and slate for Data and Settings. The header's industry icon takes its industry's colour (fashion terracotta, electronics slate, pharma teal, agro olive, hardware bronze) and the company initials are bronze. Red, amber and green stay reserved for evidenced statuses.

## Typography and spacing

DM Sans for UI/body, DM Serif Display for headings (single weight 400, so never request a bolder heading weight), DM Mono selectively for IDs and aligned data. Page titles are 28px, panel headings 15–18px, body 14px, labels/helper text 12px. Use tabular figures for comparisons. Avoid long uppercase labels and very small tracking-heavy copy.

Use the 4/8/12/16/20/24/32px spacing rhythm. Cards use 20px padding, compact cards 16px, forms 40px controls with larger mobile hit areas, and 12px panel corners. Controls use 8px corners, overlays 16px and the dashboard hero 20px. Static information panels do not lift on hover. Glass panels carry one soft shadow and a hairline edge so they never melt into the wash; nothing else adds decorative shadows.

## Composition

The workspace shell floats on the wash. The left nav (`src/config/navigation.ts`, the one source for the sidebar, breadcrumbs and quick actions) folds 16 links into labelled groups, forecasting first: **Forecasting** (Dashboard, Forecasts, Buying sheet, Decisions), **Stock** (Catalog › Products, SKUs; Inventory › Stock levels, Shortage alerts), **Insights** (Analytics › Sales, Market trends, ROI), **Compliance** (GxP batches, pharma only), and an unlabelled footer (Data & connections › Data quality, Integrations, WhatsApp digest; Settings). Group labels are sentence case, 11px semibold. A folded group opens like an accordion, stays open while you are on one of its pages and is remembered per browser (`sanket.nav.open`). The Decisions badge counts open decisions; the Inventory badge carries the shortage-risk count. On `lg+` the nav is a floating glass panel (244px, 72px collapsed); the collapsed rail shows a group's pages in a glass pop-out on hover and keyboard focus. Below `lg` it is the glass-strong drawer with its focus trap, inert page and swipe-to-close. The floating glass top bar (56px) holds the breadcrumbs, the company name and initials in the centre, the industry badge, the GxP badge and the avatar; Sign out, the role and the theme live in the profile popover. **Quick actions** (Ctrl/⌘K anywhere) is a glass-strong combobox dialog: actions (Run hybrid forecast, Refresh dashboard brief, Upload sales data, Download forecast (Excel), theme, collapse navigation, Sign out), every page to go to, and SKU and product search through `GET /products/search` (debounced 200ms, abortable, 2+ characters). Search failure says "SKU and product search is unavailable. Pages and actions still work." and is never shown as no matches. Actions hand off through one-shot router state (`useRouteIntent`). There is no AI in quick actions; the Sanket AI panel stays where it is.

The dashboard (16 November 2026) follows the order of operations: predict, act, check. **1 · What we predict** is one full-width glass hero (`ForecastHero`, 20px radius): the source pill from the saved run ("Source not recorded" when absent), "About N units will sell in the next W weeks", the change against the same number of recorded weeks and the busiest week, the compact forecast chart, three facts (Busiest week, How sure we are, How it's made) and the one primary action, **Plan my next order** (`WinButton`), with Open forecasts beside it. Outside the ready state the headline is a sentence, never a number. **2 · What to do about it** holds three equal cards on a 12-column grid (each 4 on `xl`, two per row on `md`, stacked on phones): Buy plan, Top decision (the most important open decision with Orders due and Revenue at risk, or decision readiness when none is open) and Stock at risk. Then two closed `Disclosure` rows, each saying what it holds: **Stock check** (Inventory snapshot and Best selling products) and **Can you trust this forecast?** (Data health and the range explanation). Numbered steps and folds are h2; their cards are h3. The four-tile row and the 8 November grid are gone; their figures moved into the hero, Top decision and Stock at risk. Playwright checks section order, shared edges and closed folds at 390, 768, 1280, 1440 and 1672px. Catalog and inventory pages prioritize toolbars and working tables/grids. Decisions prioritize evidence and actions. Imports prioritize review, mapping and outcomes. Settings and onboarding prioritize aligned forms and progress. Preserve workflow-specific composition instead of turning every page into identical cards.

Complex tables scroll in their own region. The page itself must fit 390/768/1280/1536px widths. Dense navigation and filter controls wrap or scroll within their own boundary.

Forecasts is one area with two route tabs, **Standard forecast** and **Hybrid** (tagged Scenario); both addresses still work. Each tab answers first: the Standard tab leads with the headline forecast and **Plan my next order**, then "Product by product", then folded settings and fine print (forecast settings, confidence by SKU, SKUs not forecast, how to read the range, including the validation note); the Hybrid tab leads with the scenario total, an always-visible "Scenario · not validated" notice and **Run scenario**, then what the trends changed and why, then the board. Both tabs share one SKU board: a summary strip of what needs doing, then Good, Mid and Low sections of compact cards, ranked by 90-day sales speed (top 20%, next 50%, bottom 30%). A card holds the name, code, trend, a 52px chart, the advice and "Why this advice?". The working, warehouse split and full chart belong in the pop-up, never on the card. Group state is an icon and a word, never colour alone. Inside a group, SKUs that need action come first. Hybrid's adjustment applies equally to every SKU, so it appears once at the top of the page, never on a card. Sales Analytics and Inventory show warehouse views only when the source data names two or more warehouses, and use `locations.kind` to choose the word warehouse, store or location.

The Buying sheet leads with the buy plan, not the table (8 November 2026): a plan panel with the horizon toggle, the units to make in large type, one demand bar split into covered by stock, already on order and to make (each with exact units in a legend), and three facts: sold out but still selling, running low, and estimated cost. Cost appears only when every size that needs units has a unit cost in one currency; otherwise the panel says what is missing. A "Buy first" list shows up to six sold-out sizes, most-sold first, and opens each one in the table. A one-line key explains Net to Produce and the red and amber flags. Every article header says how many units it needs. The numbers come from the server's `summary`, so the dashboard's Buy plan card, with the same demand split, always matches the sheet. The client's matrix, its green page palette and its vocabulary stay as they are.

## Chart contract

Use `--chart-actual` for recorded demand and `--chart-forecast` for expected demand, with a dashed predicted line and a labeled P10–P90 band. Preserve null gaps and observed zeros. Provide units, dates, contextual tooltips and exact tabular values where supported. A model interval is nominal, not a measured accuracy claim. Summed SKU quantiles are not calibrated portfolio quantiles; keep that explanation available.

## Icons and logo

Import every UI icon through `src/components/ui/icons.tsx`; never directly from lucide-react or react-iconly. Iconly owns generic interface vocabulary at 1.5px; lucide owns supply-chain concepts and the complete status ladder. Use numeric sizes and currentColor. Add new symbols centrally.

Use `BrandLogo` from `src/components/ui/Logo.tsx` for full branding. It draws
the supplied logo inline as vectors, with no background of its own: ink on light
surfaces, cream in dark mode, and cream with `onDark` where a layout is dark in
both themes. Pass `tagline` (Predict • Optimize • Supply) only at 40px high or
more. Use `LogoMark` (the “A” with its triangle) for compact square contexts such
as the collapsed sidebar and favicon where the wordmark cannot remain legible.

## Motion and accessibility

Use 120–180ms feedback and restrained 180–240ms disclosures. Respect reduced motion for CSS animation, transitions, smooth scrolling and JS consumers. Avoid perpetual decorative motion and intermediate animated business values. Keep visible focus, associated labels/descriptions, busy announcements, keyboard table activation, tab navigation, Escape handling and mobile drawer focus restoration.

The WinButton (the page's one primary CTA) slides its label up into a win message and turns green on hover and keyboard focus (280ms). Touch devices keep the label; reduced motion swaps without movement; the accessible name never changes. White on the win green #0E8053 is about 5:1.

## Reference and artwork

The source image is `C:/Users/admin/Downloads/ChatGPT Image Oct 29, 2026, 02_26_03 PM.png`. Its records, products and numbers are visual examples, not production data. Original generated planning artwork remains in `public/images/planning-hero.png` and `.webp`, but the dashboard no longer renders it. It was decorative, not a representation of a customer's actual stock. Catalog imagery must come from existing product image sources.

Design-review fixtures live only in `e2e/` and are visibly labeled. The production application never imports or mounts them.

## Components

Use the shared kit before writing page-local UI. All live in `src/components/ui/` unless noted.

| Need | Use | Notes |
|---|---|---|
| A KPI | `MetricTile` | `provenance` is required: recorded, estimated, forecast or heuristic. `null` shows "—" plus a reason and drops the tone. |
| A retry inside an error | `ErrorState` / `QueryBoundary` | Pass `retryLabel` when the page names what is retried ("Retry sales"). |
| A table | `DataTable` (`Table`) | `sortValue` per column, `loading`, `density`, `maxHeight`, `mobile="cards"` with column `priority`, `selection` only where bulk actions exist, `caption`. `expandedRow` for per-row disclosure; `selection.allLabel` names the select-all box, which toggles only the visible rows. |
| Filters | `FilterBar` + `Select` / `SegmentedControl` | Native select. Segmented control for 2–5 views. |
| Views on one page | `Tabs` | WAI-ARIA tabs; arrow keys move focus, Enter selects. `activation="automatic"` selects on arrow keys too. |
| Grouping without a card | `Section` | Heading, hairline divider, actions. |
| Loading, error, unavailable | `LoadingState`, `ErrorState`, `UnavailableState`, `QueryBoundary` | Never render 0 for missing data, and never show a failed source as an empty state. QueryBoundary: cached data stays on a failed refresh with a stale note; a disabled (idle) query renders `idle`, not an error. |
| Detail or history panel | `Drawer` | Shares focus handling with `Modal` (`useDialogFocus`). Dialogs stack, so a `Drawer` or `ConfirmDialog` can open over a `Modal`; one Escape closes one surface. |
| A chart | `components/charts/kit`: `ChartFrame`, `ChartTooltip`, `ChartLegend`, `ChartStats`, `AXIS_PROPS`, `GRID_PROPS`, `formatDateTick`, `formatCompact`, `useCurrencyTick` | Tooltip order: actual, expected, range, lower, upper. Currency axes use `useCurrencyTick(currency)` so ticks match the app's money display. |
| Type | `.t-page .t-section .t-card .t-kpi .t-label .t-body .t-table` | Instead of `text-[Npx]`. |
| Motion | `duration-fast` (140ms), `duration-base` (200ms), `ease-standard` | Reduced motion is handled globally. |
| The headline forecast | `ForecastHero` (`components/forecast/`) | `state` ready/loading/generating/failed/unavailable/empty; never a number unless ready. `variant="scenario"` words it as conditional. Source pill never assumed. |
| The page's one primary action | `WinButton` | `winLabel` is decorative (aria-hidden); the label stays the accessible name. Used on the dashboard and Standard forecast heroes only. |
| Secondary content | `Disclosure` | Native `details` glass row with a summary line; `persistKey` remembers open state per browser (`sanket.disclosure.*`), in try/catch. |
| A numbered step | `StepSection` | A `section` named by its h2 ("1 · What we predict"); the number is aria-hidden. |
| Ctrl/⌘K | `QuickActions` (`components/layout/`) | Mounted once in `AppShell`; combobox + listbox; opened from `SearchTrigger` or the shortcut. |
| Nav, breadcrumbs, destinations | `src/config/navigation.ts` | `navForIndustry`, `breadcrumbsFor`, `allDestinations`. A test fails if a workspace route has no entry. |
| A glass panel | `.surface-glass` / `.surface-glass-strong` | Page panels and overlays. A deliberately solid panel uses `.surface`. |
