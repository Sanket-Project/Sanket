# SANKET Premium Minimal redesign — repository audit

Status: initial source audit complete; visual and interaction audit pending. No application source changed. Existing working-tree edits preserved.

## Scope and evidence

Source of truth: `frontend/src/App.tsx`, layout/auth components, page imports and controls, API adapters, styles, Tailwind configuration, installed dependency listing. This is a source inventory, not a claim that every workflow has been exercised in a browser.

The brief requests Premium Minimal, with lavender, purple and teal accents. That explicit request supersedes the older teal-only palette in `frontend/DESIGN.md`. Preserve its centralized icon imports and truthful data principles. UI UX Pro Max is excluded. Skills used: design-system and ui-styling. Superpowers workflows are followed manually because they are not available to this Codex session.

The supplied attachment directory contains only Pasted text.txt. The selected screenshot is unavailable; the written description is sufficient to propose the direction, but reference fidelity cannot yet be verified.

## Architecture and dependencies

- Vite SPA, React Router nested workspace routes, lazy page loading and per-route error boundaries.
- AppShell owns Sidebar, TopBar, scroll management, SetupBanner, SubscriptionGate, DataChat and the route outlet.
- Installed: React 18.3.1, TypeScript 5.9.3, Vite 5.4.21, Tailwind 3.4.19, Recharts 2.15.4, TanStack Query 5.100.14, Zustand 5.0.13, Framer Motion 11.18.2, Vitest 2.1.9, Playwright 1.61.1. No new dependency is proposed.
- Axios API adapters live in src/api. Bearers come from the auth store; 401 refresh is centralized. Forecast calls go through the backend, not directly to ML. Preserve API contracts, query scoping and invalidation.
- Auth supports Firebase and the existing development-session path. IdentityQueryProvider scopes caches by signed-in identity. OnboardingGate, IndustryRoute, RoleGuard and SubscriptionGate are functional boundaries.
- Roles: owner, admin, analyst, viewer, api_service. Workspace industry comes from verified session state; the header is an identity badge, not a switcher. Do not introduce arbitrary workspace or industry switching.
- Five industry codes: fashion, electronics, pharma, agrocenter, hardware. Pharma batch access is explicitly guarded.

## Screen checklist

This is the original full-workflow release checklist. Checkmarks would certify every listed workflow, including external side effects. Reference styling and the states actually reviewed are recorded separately below. Unchecked rows preserve the limits of live workflow verification; they do not mean that reference styling is absent.

| Done | Route / surface | Source | Preserve / review |
|---|---|---|---|
| [ ] | Global shell | components/layout/* | Collapse, mobile drawer focus trap, inert background, search shortcut, breadcrumbs, currency, theme, alerts, profile, AI chat |
| [ ] | /login | pages/Login.tsx | Invitation-only sign in, Google when Firebase is enabled, development workspace field, errors and recovery; preserve absence of public signup |
| [ ] | /forgot-password | pages/ForgotPassword.tsx | Request, validation, confirmation |
| [ ] | /reset-password | pages/ResetPassword.tsx | Token and password validation, completion |
| [ ] | /accept-invite | pages/AcceptInvite.tsx | Public invitation acceptance, invalid invite state |
| [ ] | /terms; /privacy | pages/Legal.tsx | Both legal documents and return navigation |
| [ ] | /onboarding | pages/onboarding/* | Industry, data, calendar, team, baseline; resume, skip, back, save and completion |
| [ ] | /workspace | pages/Dashboard.tsx; components/dashboard/PlanningBriefDashboard.tsx | Planning brief, readiness, forecast snapshot, actions and source availability |
| [ ] | /workspace/products | pages/Products.tsx | Search/filter, views, creation/editing, import/export, cleanup and deletion |
| [ ] | /workspace/products/:id | pages/detail/ProductDetail.tsx | Product attributes, related SKUs and edit flows |
| [ ] | /workspace/skus | pages/Skus.tsx | Catalog search/filter, creation/editing, import/export and confirmations |
| [ ] | /workspace/skus/:id | pages/detail/SkuDetail.tsx | Attributes, stock context, per-SKU forecast and actions |
| [ ] | /workspace/inventory | pages/Inventory.tsx | Location/SKU coverage, stock editing/import, filters, sorting, export, delete confirmation |
| [ ] | /workspace/trends | pages/TrendAnalysis.tsx | Company sales versus external interest, district and refresh controls |
| [ ] | /workspace/forecasts | pages/Forecasts.tsx; components/charts/* | Run controls, persisted results, horizons, quantiles, locations, status, exports and period projection distinction |
| [ ] | /workspace/forecasts/hybrid | App.tsx redirect | Preserve redirect to forecasts |
| [ ] | /workspace/alerts | pages/ShortageAlerts.tsx | Severity/status filters, risk context and acknowledgement actions |
| [ ] | /workspace/sales-analytics | pages/SalesAnalytics.tsx | Revenue/units, date range, day/week/month, rankings, calendar, real branch data, deletion confirmation |
| [ ] | /workspace/live-sales | pages/LiveSales.tsx | Connected store state, real feed and refresh; do not fabricate live events |
| [ ] | /workspace/financial | pages/FinancialImpact.tsx | Revenue risk, inventory costs, loading and unavailable values |
| [ ] | /workspace/decisions | pages/Decisions.tsx | Status, recommendation inputs, approvals, actions and history |
| [ ] | /workspace/roi | pages/ROIDashboard.tsx | Evidence tiers, financial assumptions and actual versus estimated impact |
| [ ] | /workspace/data-quality | pages/DataQuality.tsx | Readiness, validation findings, AI explanation and correction/destructive actions |
| [ ] | /workspace/notifications | pages/Notifications.tsx | WhatsApp digest config, recipients, send and remove actions |
| [ ] | /workspace/pharma/batches | pages/PharmaBatches.tsx | Pharma guard, batch states, expiry and compliance vocabulary |
| [ ] | /workspace/billing | pages/Billing.tsx | Plans, subscription gates, Razorpay checkout and confirmation dialogs |
| [ ] | /workspace/webhooks | pages/Webhooks.tsx | Endpoint forms, secrets, delivery status and deletion |
| [ ] | /workspace/integrations | pages/Integrations.tsx | Category/status search, connected/attention/available, configuration, sync, disconnect, tokens and uploads |
| [ ] | /workspace/settings | pages/Settings.tsx | Profile, workspace, industry, network, notification tabs; FocusProfileCard, NetworkCard and AI settings where mounted |
| [ ] | /workspace/profile | pages/Profile.tsx | Account/identity details and existing actions |
| [ ] | Unmatched route | pages/NotFound.tsx | Recovery links, public and authenticated contexts |
| [ ] | Import subflows | components/integrations/ImportUploader.tsx, SmartImport.tsx; ui/ImportModal.tsx | Upload, sheets/header selection, mapping, dates, currency, identity rules, review, preview token, confirm, rejected rows, duplicate/replay outcomes |
| [ ] | AI subflows | components/ai/* | Chat, summaries, reports, scenario helper, supplier/email review, onboarding helper, preferences and format help; retain each existing mount point |
| [ ] | Global states | ErrorBoundary; auth gates; ui/Skeleton, EmptyState, Spinner; App PageFallback | Loading, unavailable, denied, empty, retry and subscription states |

Root `/` currently redirects to login. The following source-only surfaces have no production import/route found in the current source search: ForecastAccuracy, HybridForecasts, WhatIfScenario, Signals, the five pages/industries dashboards, and LandingPage (which imports LiveConsoleLanding and its sections). Include them in the styling inventory, but do not make them public routes or claim them as reachable workflows. Verify reachability again before implementation in case concurrent work changes it.

## UI and API preservation map

- Catalog: products/skus adapters, cataloguePagination, product images store, import/export and planning invalidation.
- Planning: forecasts, hybridForecast, forecastAccuracy, periodProjection, scenarios, locations, decisions and planningKeys. Quantiles and projections retain their exact meanings.
- Analytics: salesAnalytics, inventory, trends, financial, roi, dataQuality and shortageAlerts. Dates, currency, units and source coverage must remain visible.
- Integrations already expose analyze, column mapping, plan preview/confirm and v2 preview/confirm adapters. Redesign those existing paths; do not collapse distinct payloads into a speculative universal import API.
- Account/operations: auth, onboarding, industry, billing, notifications, communications, webhooks, ai and aiInteractive. Preserve server authority and explicit user review before outbound actions.

## Design debt observed in source

1. Semantic CSS variables coexist with hardcoded slate/white/gradient page treatments and inline colors. A root palette change will not fully migrate pages.
2. Sidebar desktop classes and CSS force dark teal independently of the token palette.
3. Global violet class remapping with !important will defeat the requested lavender accent unless removed as each consumer is migrated.
4. Shared Card applies hover elevation to all cards, including noninteractive content. Reserve hover affordances for actionable surfaces.
5. Heading weights, sizes, caps labels, corner radii and spacing differ across modules.
6. TopBar treats absent alert results as healthy in its final branch. Add a failing regression test before separating loading/error/empty/success states.
7. Reduced-motion CSS currently suppresses animation; transitions and Framer Motion consumers also require verification.
8. Search currently filters navigation; avoid presenting it as product/data search without real supporting behavior.

## Baseline validation status (before implementation)

Installed dependencies resolved with `npm ls --depth=0 --prefix frontend` (exit 0). Baseline `npm run typecheck` and `npm run lint` both exited 0. Baseline `npm test` exited 0: 73 test files and 365 tests passed, duration 164.53 seconds. React Router future-flag warnings were emitted. Baseline `npm run build` exited 0: 3485 modules transformed, Vite build completed in 44.21 seconds. Vite warned about chunks exceeding 500 kB; main index was 854.42 kB and csvImport 980.69 kB before gzip. Browser workflow tests and viewport captures have not run. Backend tests are deferred to implementation validation; no backend code changed. No redesign screen is marked complete.

Source inventory counts (excluding test files): 52 page/section TSX files, 73 component TSX files and 33 API adapter/helper TS files. These counts include source-only surfaces and do not imply that all files are routes or have received visual review.

DirectAccess.test.tsx and Login.tsx confirm the active entry is invitation-only: old signup URLs do not expose account creation. IndustryPicker and sandbox methods exist in source but must not be promoted into the public sign-in experience as part of visual redesign.

## Reference implementation and final verification

The user's later dashboard image superseded the original lavender exploration. Applied white surfaces, navy text, teal actions, mint selection, fine borders, compact reusable panels and a forecast-led dashboard. UI UX Pro Max was not used. Followed the repository's planning, test-first implementation, systematic debugging and completion workflows manually, using design-system, ui-styling and image-to-code/reference QA guidance.

### Screen coverage

| Implementation / review | Evidence and limits |
|---|---|
| Shared shell and controls | Light desktop rail, mobile drawer, focus restoration, real navigation finder, account/notification Escape, unavailable alerts, opacity-aware theme tokens, reduced motion, accessible inputs/buttons/table rows and loading indicators. Shell widths: 390/768/1280/1536. |
| Dashboard | New original hero; existing refresh/generation actions; four metrics; actual/forecast chart; planning summary; real stock-coverage snapshot; readiness and next action; system readiness; optional AI summary retained. Populated isolated fixtures at 390/768/1280/1672/1680; existing dashboard unit tests. |
| Sales analytics | Imported and transaction views, white summary panels, shared hierarchy and existing calendars/rankings/branch semantics. Eight light/dark desktop/mobile populated browser cases plus existing currency/history tests. |
| Catalog, stock and planning | Products, SKUs, both details, Inventory, Forecasts, Decisions, ShortageAlerts, TrendAnalysis, ROI, FinancialImpact and DataQuality migrated/reviewed individually. Actual controls and service adapters retained; unit regression suites plus unavailable-state captures. |
| Account and operations | Integrations, Notifications, Settings, Profile, Billing, Webhooks, LiveSales and PharmaBatches migrated/reviewed. Keyboard settings tabs and dark foreground checks added. Captures exercise unavailable sources; live external side effects were not performed. |
| Public and onboarding | Login, recovery, invitation, legal documents, 404 and all five onboarding steps. Invitation-only access retained; logo corrected; public forms and route behavior covered by existing tests and captured states. |
| Source-only surfaces | ForecastAccuracy, HybridForecasts, WhatIfScenario, Signals, five industry dashboards and LandingPage rendered in the isolated harness. No new production routes. Removed unsupported source-only health scores, growth stories and trend narratives; preserved API-backed values and honest errors. |
| Import and AI subflows | Shared form/surface/overlay styling; corrected ImportModal theme foreground. Existing mapping, preview, confirmation, currency/date/replay, AI and settings tests remain green. Not every multi-step success modal or live delivery flow has visual end-to-end certification. |

The browser harness covers **45 screen/state surfaces**, including ten source-only surfaces; this is not a count of production routes. Every one has a light mobile and dark desktop unavailable-source capture. The full workflow checkboxes above intentionally remain open where production interaction signoff was not performed.

### Check results

| Command / check | Actual result |
|---|---|
| `cd frontend; npm run typecheck` | Exit 0. |
| `cd frontend; npm run lint` | Exit 0. |
| `cd frontend; npm test` | **82 files, 387 tests passed**, 227.56 seconds. React Router future-flag warnings remain. |
| `cd frontend; npm run build` | Exit 0; 3488 modules; final build 35.41 seconds. Existing >500 kB chunk warning remains: index about 854.47 kB, csvImport about 980.60 kB before gzip. |
| Browser verification | 116 unique cases verified across full and targeted runs. The last full 115-case run had 114 passes and one screenshot-file write error after its UI assertions. All eight sales cases then passed using this audit's `sales/` directory. All four populated reference widths passed after density fixes, followed by the exact 1672px reference case passing. |
| `cd backend; uv run pytest` | **1307 passed, 5 warnings**, 709.23 seconds. No backend implementation changes made by this redesign. |
| Diff and boundaries | Frontend `git diff --check` clean. No new direct runtime icon imports outside the central icon module. Production `dist` contains no review fixture identifiers or harness modules. Auth/tenant/API ownership preserved. Existing user changes in adapters/types/backend were not reverted or attributed to this redesign. |

Two full browser runs encountered Windows `UNKNOWN: unknown error, open ...png` while overwriting prior-day sales screenshot paths, on different files; application assertions had passed. Those files had ordinary Archive attributes. The responsible external file handle was not identified. The screenshot destination was moved to the current audit folder, preserving prior audit artifacts; all eight cases passed there in 13.5 seconds. This was an artifact-writing failure, not evidence of a product UI regression.

### Review artifacts and implementation files

- Final visual gate: project-root `design-qa.md`, including same-viewport full and focused comparisons, iteration history and deliberate differences.
- Design contract: `frontend/DESIGN.md`; primitive/semantic theme implementation: `frontend/src/styles/index.css` and `frontend/tailwind.config.ts`.
- New shared pieces: `PageHeader.tsx`, `NavigationSearch.tsx`, `PlanningHero.tsx`, `InventorySnapshot.tsx`, with focused behavior tests.
- Dashboard, chart, sales, shell, shared-control, account, public, onboarding, source-only and industry source changes are listed in `frontend-working-tree-files.txt` beside the screenshots. That inventory includes pre-existing working-tree changes and is not an authorship claim.
- Browser-only review code lives in `frontend/e2e/`. Production source never imports the fixtures, harness or synthetic review records.

### Decorative image record

Mode: new raster generation through the built-in image tool, using the supplied reference's cream/mint studio art direction. Generation brief: an original wide premium planning scene with cream architectural surfaces, a translucent mint arch, green plants, parcels and folded fabric; daylight, soft shadows, left-side quiet space for real application copy; no text, charts, logos or people. The illustration is decorative and does not depict actual stock or establish a business signal.

Original output: `frontend/public/images/planning-hero.png`, 1698 × 926. Runtime asset: `frontend/public/images/planning-hero.webp`, 1200 pixels wide, 41,858 bytes. Existing SANKET logo and typography retained. The whole reference screenshot is not used as a background or interactive UI substitute.

### Remaining verification limits

No live checkout, payment, connector authorization/sync, message sending, invitation email, or destructive customer-data action was executed. Browser coverage isolates the actual components from authentication and real records; it does not certify complete authenticated production journeys or every success-state dialog. The visual implementation and reviewed states pass; those broader release checks remain explicitly unverified.
