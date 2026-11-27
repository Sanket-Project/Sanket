# SANKET Premium Minimal — proposed design specification

Status: approved by the user on 29 October 2026 under AGENTS.md §3A. Implementation and verification are tracked separately.

## Reference supplied during implementation

The user subsequently supplied `C:/Users/admin/Downloads/ChatGPT Image Oct 29, 2026, 02_26_03 PM.png` and explicitly requested its design principles across the entire project. This is the current visual authority, superseding the earlier lavender/purple palette proposal below. Preserve the implementation work on accessibility, shared components and functionality.

Reference rules: white navigation and panels; near-white cool canvas; deep teal actions and mint active navigation; navy typography; very fine gray borders, soft corners and minimal shadows; compact horizontal metrics; large clear actual-versus-forecast plot; contextual right-side summaries; illustration confined to the dashboard hero; readable tables; status communicated with labeled semantic colors. The screenshot's numbers, product identities, inventory rows and implied search/workspace-switch capabilities are not data or permission to fabricate behavior. Use only existing APIs and honest unavailable states.

Target tokens: canvas #F8FAFC, surface #FFFFFF, text #10283F, muted #536B82, border #E3EBEF, accent #06484B, mint selection #E0F3EF, recorded series #123548, expected series #0A998D. Dark companion: canvas #101D25, surface #182A33, text #EAF3F3, accent #8AD5CA.

## Direction and tradeoffs

Recommended: a light navigation rail, white surfaces on a very pale neutral-lavender canvas, dark navy text, purple for selection and primary actions, teal for recorded business series. This closely follows the written Option 2 direction, reduces the current visual weight of the sidebar, and preserves SANKET's forecast-curve mark.

Alternative: retain the dark teal sidebar with a light content canvas. It retains stronger continuity with the current brand, but places more visual emphasis on navigation and less on the analytics. The recommended light rail gives data priority. Preserve the existing dark-mode preference with an equivalent semantic palette.

No new dependency, route, schema, auth behavior or API contract is proposed. The work updates existing components rather than replacing functioning controls with a new UI framework.

## Token contract

Use primitive → semantic → component tokens. Keep existing Tailwind semantic aliases during migration. Industry attributes must not override the global interaction palette.

| Purpose | Light proposal | Use |
|---|---|---|
| Canvas | #F7F7FB | Quiet application background |
| Surface | #FFFFFF | Rail, panels, forms |
| Secondary surface | #F2F3F8 | Header rows, subdued groupings |
| Text | #202438 | Titles and primary values |
| Muted text | #596174 | Body, labels and axes |
| Subtle text | #667085 | Supporting readable copy |
| Border | #E3E5EE | Thin panel and field boundaries |
| Strong border | #C8CCDB | Hover and input structure |
| Primary | #6B4BD1 | Primary actions, selected controls |
| Primary hover | #5637B6 | Pointer and pressed states |
| Primary soft | #F0EBFC | Active navigation and selection |
| Recorded-series teal | #147D78 | Historical/recorded data |
| Forecast-series purple | #7453CF | Forecast line with explicit legend |
| Success | #18724F | Confirmed success with icon/text |
| Warning | #936018 | Attention with icon/text |
| Danger | #BA354C | Error and destructive intent |

Validate contrast in the browser before promoting tokens; color is never the only signifier. Forecast confidence uses shaded quantile bands and labels, not a success badge. Suggested dark foundation: canvas #151722, surface #1D2030, text #F1F2F8, muted #BCC1D2, accent #BFA8FF, teal #69CBC1; verify all chart and overlay contrast.

Retain installed typography: IBM Plex Sans for UI, Space Grotesk for titles, IBM Plex Mono selectively for IDs and aligned data. Page headings 28/34 semibold, section headings 18/26 semibold, panel headings 15/22 semibold, body 14/22, helper/axes 12/18, KPI values 30/36 with tabular numbers. Avoid large blocks of tightly tracked uppercase metadata.

Spacing: 4/8/12/16/20/24/32 px. Panel padding 20–24 px, compact table cells 12–16 px, 44–48 px rows, 36–40 px desktop fields, at least 44 px touch hit areas. Radius: 8 px controls, 12 px panels, 16 px overlays. Fine borders provide structure; soft shadows are reserved for floating UI. Static cards do not lift on hover.

## Shell and page composition

- Light 244–248 px desktop rail, existing collapsed mode retained. Keep Plan, Stock, Measure and Data groupings and the pharma-only section. Preserve every existing account/settings destination. Navigation search retains its accurate name and keyboard shortcut.
- 64 px header with workspace identity, breadcrumb, currency, theme, alerts and account controls. Responsive controls wrap or collapse without hiding core actions.
- Content uses a broad working area with 24–32 px desktop gutters, 16 px mobile gutters and a maximum near the existing 1480 px. Use min-width:0 consistently; avoid viewport-wide descendants inside the shell.
- Dashboard: concise planning brief and next action first; compact KPIs; forecast and explanation side by side; readiness below. Do not duplicate readiness in equally prominent cards.
- Sales: aligned KPI strip, sales time series as the main visual, rankings beside it, calendar/period comparison below, source-specific location detail only when supported.
- Forecasts: selection and generation toolbar, large quantile chart, readable confidence explanation, location table and run details. Preserve actuals/forecast/projection distinctions.
- Inventory/catalog: compact summary and toolbar above a working table/grid. Product/SKU details use an identity header and related stock/forecast sections. Keep bulk and destructive controls contextual.
- Decisions: prioritized queue and expanded evidence/action detail. Status, rationale and confirmation stay next to the action.
- Trends/ROI/financial: distinguish external interest from company sales and estimated impact from realized results. Expose assumptions beside comparisons.
- Import: clear staged review using existing backend paths; show detected structure, editable mapping where supported, blocking findings, accepted/rejected counts and confirmation outcome. Display actual processing progress only when available.
- Integrations: attention queue, connected sources and available catalog with consistent status vocabulary. Settings/digest/billing use aligned forms with clear save outcomes rather than analytics card layouts.
- Auth/onboarding: focused forms, quiet brand treatment and explicit progress, retaining recovery, invitation acceptance and Google sign-in where enabled. Preserve the current invitation-only access model; source-only signup or sandbox capabilities do not authorize new public entry points.
- Source-only pages receive compatible styling without new routes or navigation.

## Reusable component work

Refine Button, Card, Input, Badge, Table, Modal, ConfirmDialog, SearchableSelect, FileDropzone, Stepper, Skeleton, EmptyState and Spinner. Introduce shared PageHeader, FilterBar, chart frame/tooltip/legend and status/availability treatments only where repeated consumers justify them. Preserve controlled component APIs and existing accessibility behavior.

Charts: units and date scope in headings; consistent axis formatting; no fabricated growth, missing-to-zero conversion or unexplained truncated axes; solid recorded line, dashed forecast line, labeled P10–P90 band and P50. Sparse real data stays sparse. Tooltips must show original context and currency. Keep supported drilldowns and exports.

Motion: 120–180 ms hover/focus feedback, 180–240 ms overlay or disclosure transitions, small opacity/position page entrances. Never animate numeric business results into intermediate false values. Reduced motion disables transform entrances, smooth scrolling and unnecessary chart interpolation, including Framer Motion consumers.

## Acceptance gates

Every row of the audit checklist must be addressed individually, with real loading/error/empty/success states. Check 390, 768, 1280 and 1536 px widths and dark mode. Tables may scroll within a labeled region; the entire page must not overflow. Verify keyboard focus, Escape and focus restoration for overlays and mobile navigation.

For each implementation task: write a meaningful failing test, observe the intended failure, implement the smallest change, then verify the task and review its diff. CSS changes require visual evidence as well as relevant regression tests; do not substitute class-name snapshot tests for behavior. Break approved work into 2–5 minute tasks with verification before changing source.

Final gates: frontend typecheck, lint, unit tests and production build; relevant Playwright flows; backend `uv run pytest`; systematic diff review. Record pre-existing failures separately from introduced regressions. Do not mark the entire redesign complete while any screen or necessary workflow remains unverified.
