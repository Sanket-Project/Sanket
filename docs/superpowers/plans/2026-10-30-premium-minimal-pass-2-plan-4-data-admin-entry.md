# Premium Minimal Pass 2 — Plan 4: Data, Admin, Entry and Industry groups onto the kit

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move workflow groups 5 (Data), 6 (Admin) and 7 (Entry and industry) onto the shared kit, remove `KPICard`, and fix the data-honesty and accessibility defects found in those screens. This finishes pass 2.

**Architecture:** The review fixture learns these screens first so each can be captured. Each screen task then replaces hand-built tables, selects, tabs, loaders and tiles with kit components, keeps every control's accessible name, and makes a failed source render as an error rather than as an empty or zero state. A failed query must never look like a real answer.

**Tech Stack:** React 18, TypeScript 5.6, Vite 5, Tailwind 3.4, Recharts 2.13, TanStack Query 5, Vitest 2 + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-29-premium-minimal-pass-2-design.md` (§3 rows 5–7, §4, §5, §6). Previous plans: `…-plan-1-kit.md`, `…-plan-2-sales-forecasts.md`, `…-plan-3-catalog-decisions.md`.

## Global Constraints

- No backend, API-contract, schema, auth, tenancy or industry-scope changes. `src/api/*` is consumed as is.
- No new runtime dependency.
- Icons import only from `@/components/ui/icons`. No inline `<svg>` icons (the multicolour Google mark on Login is a brand asset and stays), no emoji used as icons (including toast `icon` options).
- Missing data renders as unavailable ("—" plus a reason), never as 0. Observed zeros render as 0.
- A failed source never renders as an empty state. `ErrorState`/`QueryBoundary` with a named retry instead.
- No delta, trend arrow or percentage unless the API supplies it or it is computed from two real values with a nonzero base.
- Palette: tokens only. No raw hex, no `rgba(...)` literals, no `violet`/`purple`/`indigo` classes in touched files. Status colours use rose/amber/emerald/sky with a `dark:` variant. `cyan-*` becomes `sky-*` or `accent`.
- Every existing control keeps its accessible name. Destructive actions sit behind `ConfirmDialog`.
- No hardcoded demonstration data in production code. Fixtures stay in `e2e/` and are visibly labelled.
- Motion: 140ms feedback (`duration-fast`), 200ms disclosures (`duration-base`); no decorative `animate-*`, `stagger-*`, `tactile-press`, `glass*` in touched files (loading skeletons and a spinning refresh icon while busy excepted).
- Every commit ends with: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- Commit with explicit pathspecs (`git commit -m … -- <paths>`): the index holds unrelated staged work. Never `git add -A`, `git commit -a`, stash or reset.
- Run commands from `frontend/`. Single test: `npx vitest run <path>`. Full suite: `npx vitest run`. Typecheck: `npx tsc --noEmit`.
- Baseline (`6564e5d`): `tsc` clean; Vitest 105 files / 509 tests passing.

## In-flight work this plan must not disturb

The working tree holds the user's uncommitted `BrandLogo` rework: `components/ui/Logo.tsx`, `Logo.test.tsx`, `public/sanket-wordmark.png`, `Sidebar.tsx`, `SubscriptionGate.tsx`, `AcceptInvite.tsx`, `Legal.tsx`, `Login.tsx`, `NotFound.tsx`, `LandingPage.tsx`, `landing/LiveConsoleLanding.tsx`, `onboarding/OnboardingPage.tsx`, `DESIGN.md`.

- `BrandLogo` does not exist at `HEAD`, so a pathspec commit of any of those files would carry the user's edits and produce a commit that does not build.
- For those files, commit **only this plan's hunks**: write the patch with `git diff -U0 -- <file>`, drop the logo hunks, apply with `git apply --cached --unidiff-zero`, then `git commit` the index restricted to that path. The working copy keeps both. `git diff --cached --stat -- <file>` must show no logo lines before committing.
- `LandingPage.tsx`, `LiveConsoleLanding.tsx`, `Legal.tsx` and `NotFound.tsx` get no changes unless a sweep finds a defect. Spec §3 gives the landing page a consistency pass only.
- ForgotPassword and ResetPassword show a letter "P" as the brand. They use `LogoMark` + "SANKET" (present at `HEAD`), matching what the other auth pages had before the rework; swapping to `BrandLogo` belongs with that rework.

## Decisions made while writing this plan

- **Hard-coded "Unavailable" industry tiles stay as tiles.** Sell-through, lead time, planting season and fill rate are each vertical's terminology (spec §3 row 7), but the overview never supplies them. They become `MetricTile value={null}` with a specific reason and no tone. If the API later supplies the KPI, only the `value` changes.
- **Invented chart and hero claims are removed.** "Pre-planting peak visible in weeks 6–10", "Steady industrial demand with project-season ramp", "Component-risk adjusted", "Trend-adjusted", "Weather-adjusted", "Real-time supplier signals", "N AI models active" are hard-coded text, not measurements. `active_models` is a catalogue, per `Settings`. They become neutral copy. **Regulatory wording ("FDA 21 CFR Part 11 compliant", "GxP Audit Active") is left unchanged and flagged**: that is a compliance statement for the owner to judge.
- **A `Drawer` opens over a `Modal`.** `useDialogFocus` keeps a dialog stack, so one Escape closes one surface, and Modal's panel stops the React-tree click bubbling. Import row errors therefore use `Drawer` as the spec asks, including inside the Integrations modal. `ImportModal` keeps inline disclosure, because its errors already sit in a scrolling column of a two-pane dialog; it is a rebuild onto `Modal` focus handling only.
- **Disconnect gains `ConfirmDialog`.** It stops a live data sync and today fires on one click. Spec row 6 says destructive actions sit behind `ConfirmDialog`.
- **Settings tabs move to kit `Tabs`.** Arrow keys now move focus and Enter selects (kit behaviour); the URL `?tab=` is kept through `onChange`.
- **Delivery inspector moves from `Modal` to `Drawer`** with kit `Tabs` (spec: detail views use `Drawer`). Row errors in Data Quality open in a `Drawer`, so "Hide rows" disappears; the Drawer's Close replaces it.
- **Notification preferences stay in the browser**, and the card now says so. Nothing server-side reads them; a backend for them is out of scope.
- **Flagged, not changed:** the "Test Standard Checkout (₹500)" card on Billing is a live payment control in a production page and is a product decision; the industry dashboards call `forecastsApi.generate` on every visit (same issue as SkuDetail); in non-Firebase mode the Save name buttons report success without saving anything.

---

### Task 1: Review fixture for groups 5–7

**Files:**
- Modify: `frontend/e2e/planning-fixture.ts`

- [ ] **Step 1:** Add labelled synthetic responses, before the catch-all `/alerts` branch: `/data-quality/report` with two findings (one with `sample` rows and `autofix`), `/integrations/catalog` with one connected, one error and one available connector, `/webhooks/endpoints`, `/webhooks/deliveries`, `/billing/plans`, `/billing/usage`, a complete `/billing/subscription` and `/billing/config`, complete `/notifications/whatsapp` plus `/notifications/whatsapp/preview`, `/industry/overview`, `/pharma/batches/expiring`, `/planning/config`, `/invites`, `/forecasts/health`.
- [ ] **Step 2:** Confirm the endpoint paths against `src/api/*.ts` before writing each branch.
- [ ] **Step 3:** Run `npx tsc --noEmit`, then open `?screen=Billing&fixture=planning` and `?screen=Webhooks&fixture=planning` in the preview; both show populated pages.
- [ ] **Step 4:** Commit `test(e2e): serve data, admin and industry screens from the review fixture`.

### Task 2: Industry dashboards onto the kit; remove KPICard

**Files:**
- Create: `frontend/src/components/dashboard/IndustryBoundary.tsx`
- Modify: the five files in `frontend/src/pages/industries/`
- Delete: `frontend/src/components/charts/KPICard.tsx`, `KPICard.test.tsx`
- Test: `frontend/src/pages/industries/IndustryTruth.test.tsx`

**Interfaces:**
- Produces: `IndustryBoundary<T>({ query, title, children: (data: T) => ReactNode })`: while data is absent it renders `PageHeader title` above a `QueryBoundary` with `errorTitle="Industry overview unavailable"` and `retryLabel="Retry overview"`; with data it renders `children(data)` (cached data on a failed refresh keeps the QueryBoundary note).
- Produces: `IndustryForecast({ query, title, description, className })`: a `ChartFrame` titled as given, `state` from the query, `onRetry` wired, `emptyReason="No forecast has been generated for this workspace yet."`.

- [ ] **Step 1: Write the failing tests** — append to `IndustryTruth.test.tsx`:

```tsx
const wrap = (node: ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>;

it("keeps a heading and offers a named retry when the overview fails", async () => {
  vi.mocked(industryApi.overview).mockRejectedValue(new Error("Source unavailable"));
  render(wrap(<HardwareDashboard />));
  expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Retry overview" })).toBeInTheDocument();
});

it("shows a never-reported metric as unavailable with a reason, not a tone", async () => {
  render(wrap(<FashionDashboard />));
  await screen.findByRole("heading", { level: 1 });
  expect(screen.getByText("Avg Sell-Through Rate")).toBeInTheDocument();
  expect(screen.getByText("The industry overview does not report sell-through yet.")).toBeInTheDocument();
  expect(screen.queryByText("Unavailable")).not.toBeInTheDocument();
});

it("does not turn missing pharma batch counts into 0%", async () => {
  vi.mocked(industryApi.overview).mockResolvedValue({ industry: "pharma", kpis: { active_skus: 7, batches_total: 10 }, top_categories: [], forecast_horizon_weeks: 16, active_models: [] });
  render(wrap(<PharmaDashboard />));
  await screen.findByRole("heading", { level: 1 });
  expect(screen.queryByText("0%")).not.toBeInTheDocument();
  expect(screen.getAllByText("Not reported").length).toBeGreaterThan(0);
});

it("removes hard-coded behaviour claims from forecast and hero copy", async () => {
  render(wrap(<AgrocenterdDashboard />));
  await screen.findByRole("heading", { level: 1 });
  expect(screen.queryByText(/weeks 6–10|Weather-adjusted|AI models active/)).not.toBeInTheDocument();
});

it("shows a failed forecast as an error with retry, not as an empty chart", async () => {
  vi.mocked(forecastsApi.generate).mockRejectedValue(new Error("ML down"));
  render(wrap(<ElectronicsDashboard />));
  await screen.findByRole("heading", { level: 1 });
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(screen.queryByText("No forecast data yet.")).not.toBeInTheDocument();
});
```

- [ ] **Step 2:** `npx vitest run src/pages/industries/IndustryTruth.test.tsx`. Expected: the five new tests FAIL.
- [ ] **Step 3: Implement.** Replace each `KPICard` with `MetricTile provenance="recorded"`; `value={k.x == null ? null : fmtCompact(k.x)}`, `hint="From the current source report"`, `unavailableReason="Not in the current source report."`. Tones keep their meaning but compare only present numbers (`k.batches_expiring_in_90_days > 10` guarded by `!= null`; the `??  0` on critical count becomes "—"-aware text: `critical == null ? "Critical count not reported" : `${critical} critical (<30d)``). Drop the page-level `animate-fade-in`, `PageLoader`, `EmptyState` overview branch and the blank lines left by removed imports.
- [ ] **Step 4:** Pharma compliance snapshot: `compliancePct(count)` returns `number | null`; null renders "Not reported" with an empty track, `#hex` bar colours become `bg-emerald-500`/`bg-amber-500`/`bg-rose-500`, `transition-all duration-700` becomes `duration-base`. `totalBatches` missing renders `UnavailableState`, not "No batch data yet"; a real 0 keeps "No batch data yet". The rail's expiry timeline shows `ErrorState` when `expiryFailed` instead of an empty list.
- [ ] **Step 5:** Copy: Fashion chart description → "Median forecast with an 80% model interval"; Electronics → "P10/P50/P90 · Weekly resolution"; Agro → "Expected demand with an 80% model interval"; Hardware likewise. Hero subtitles keep the horizon and drop model counts and adjustment claims.
- [ ] **Step 6:** Delete `KPICard.tsx` and its test; `grep -rn KPICard src` must print nothing.
- [ ] **Step 7:** `npx vitest run src/pages/industries src/components/dashboard && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 8:** Commit `feat(industry): dashboards on the kit; retire KPICard and hard-coded claims`.

### Task 3: PharmaBatches

**Files:**
- Modify: `frontend/src/pages/PharmaBatches.tsx`
- Create: `frontend/src/pages/PharmaBatches.test.tsx`

- [ ] **Step 1: Write the failing tests**:

```tsx
it("does not call a failed load zero batches", async () => {
  api.expiringBatches.mockRejectedValue(new Error("down"));
  renderPage();
  expect(await screen.findByRole("button", { name: "Retry batches" })).toBeInTheDocument();
  expect(screen.queryByText(/0 batches/)).not.toBeInTheDocument();
});
it("names the lot in the release confirmation", async () => {
  api.expiringBatches.mockResolvedValue({ count: 1, batches: [batch] });
  renderPage();
  await userEvent.click(await screen.findByRole("button", { name: "QA Release" }));
  expect(within(screen.getByRole("dialog")).getByText(/LOT-1/)).toBeInTheDocument();
});
it("keeps the window radios and refetches", async () => {
  api.expiringBatches.mockResolvedValue({ count: 0, batches: [] });
  renderPage();
  await userEvent.click(await screen.findByRole("radio", { name: "≤ 30d" }));
  await waitFor(() => expect(api.expiringBatches).toHaveBeenCalledWith(30));
});
it("does not offer an industry switch", () => { /* render with fashion */ });
```

- [ ] **Step 2:** Run; expected FAIL.
- [ ] **Step 3: Implement.** Check the industry guard before any data state; replace `Lock` block with `UnavailableState` and copy "This workspace is set up for another industry. A workspace's industry can't be changed." (`pharma` guard text must not say "Switch"). `PageHeader` with the `21 CFR Part 11` badge in `actions` slot alongside `SegmentedControl label="Expiry window"`. `Table` gains `mobile="cards"`, `caption`, `sortValue` on Expiry and Qty, `rowHeader` on Lot, `priority`. `Section` with `QueryBoundary`, `retryLabel="Retry batches"`.
- [ ] **Step 4:** Run, then `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(pharma): batches on the kit with an honest failed state`.

### Task 4: ForecastExplainer and Hybrid label alignment

**Files:**
- Modify: `frontend/src/components/charts/ForecastExplainer.tsx`, `frontend/src/pages/HybridForecasts.tsx:143`
- Create: `frontend/src/components/charts/ForecastExplainer.test.tsx`

- [ ] **Step 1: Test** that the three headings P10/P50/P90 render and that the source holds no `rose-`, `emerald-`, `glass`: read the file with `readFileSync` as `trend-control-tokens.test.ts` does. P10 is not a danger and P90 is not a success, so the three cards share neutral surfaces.
- [ ] **Step 2:** Run; expected FAIL.
- [ ] **Step 3:** Rewrite as `Section`-style neutral cards (`border-line bg-surface-2`), `t-card`/`t-body`, text sizes ≥ 12px, one accent used only on P50. Keep every sentence.
- [ ] **Step 4:** Hybrid: replace the Industry scope `<p>` pair with `<Input label="Industry scope" value={industry} readOnly className="capitalize" />` so the label and field line up with the Horizon input.
- [ ] **Step 5:** `npx vitest run src/components/charts src/pages/HybridForecasts.test.tsx src/pages/HybridRoute.test.tsx`. Expected: PASS.
- [ ] **Step 6:** Commit `fix(forecasts): neutral quantile explainer and aligned Hybrid scope field`.

### Task 5: DataQuality

**Files:**
- Modify: `frontend/src/pages/DataQuality.tsx`
- Test: `frontend/src/pages/DataQuality.test.tsx`

- [ ] **Step 1: Write the failing tests**:

```tsx
it("shows a failed report as an error with retry instead of a permanent loader", async () => {
  api.report.mockRejectedValue(new Error("down"));
  renderPage();
  expect(await screen.findByRole("button", { name: "Retry checks" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
});
it("opens affected rows in a drawer and closes back to the trigger", async () => {
  api.report.mockResolvedValue(reportWithSample);
  renderPage();
  await userEvent.click(await screen.findByRole("button", { name: "Review rows" }));
  const drawer = await screen.findByRole("dialog", { name: "Duplicated sales" });
  expect(within(drawer).getByRole("table")).toHaveTextContent("REVIEW-001");
  await userEvent.click(within(drawer).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
it("labels the score as a heuristic and the counts as recorded", async () => {
  api.report.mockResolvedValue(reportWithSample);
  renderPage();
  expect(await screen.findByText("Heuristic")).toBeInTheDocument();
  expect(screen.getAllByText("Recorded")).toHaveLength(3);
});
```

- [ ] **Step 2:** Run; expected FAIL.
- [ ] **Step 3: Implement.** `PageHeader` with `eyebrow` and the Re-run action; the page header always renders. `QueryBoundary` (`errorTitle="Couldn't run the checks"`, `retryLabel="Retry checks"`). Four `MetricTile`s (`Dataset health` heuristic, hint `grade · N checks · M issues`, tone from score; `Critical`, `Warnings`, `Auto-fixable` recorded). `AISummary` follows the tiles so the outcome comes first. Finding cards keep their actions; `Review rows` opens a `Drawer width="lg"` holding a `Table` built from `Object.keys(sample[0])`, `rowKey` by index. `expanded`, `Eye/ChevronDown` toggle state and the hand-built table go. `scoreTone` returns a tile tone.
- [ ] **Step 4:** Run; expected PASS. The token-bound preview test stays green and unchanged.
- [ ] **Step 5:** Commit `feat(data-quality): outcome first, row review in a drawer, honest failed state`.

### Task 6: SmartImport and ImportUploader

**Files:**
- Modify: `frontend/src/components/integrations/SmartImport.tsx`, `ImportUploader.tsx`
- Test: `SmartImport.test.tsx`, `ImportUploader.test.tsx`

- [ ] **Step 1: Write the failing tests**:

```tsx
// SmartImport
it("summarises the batch outcome above the files", async () => {
  // two files, one imported, one failed
  expect(await screen.findByRole("status", { name: "Import outcome" })).toHaveTextContent("1 of 2 files imported");
});
it("opens excluded rows in a drawer", async () => {
  await userEvent.click(within(card).getByRole("button", { name: "Review 1 excluded row" }));
  expect(within(await screen.findByRole("dialog")).getByText(/Row 5: total row/)).toBeInTheDocument();
});
// ImportUploader
it("shows the import outcome above the file picker", async () => {
  const result = await screen.findByRole("status", { name: "Import result" });
  expect(result.compareDocumentPosition(screen.getByRole("button", { name: "Re-import" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
it("opens source warnings in a drawer", async () => { /* warning_count: 1 */ });
```

- [ ] **Step 2:** Run; expected FAIL.
- [ ] **Step 3: SmartImport.** A `role="status" aria-label="Import outcome"` line above the cards once any file has a result or failed: `N of M files imported · K could not be read`. `Select` for column mapping and size overrides, keeping each `aria-label`. `Table` (compact, `caption="After (first rows)"`, `rowKey` by index) for the preview. Excluded rows become a `Button` named `Review N excluded row(s)` opening a `Drawer`. Status text uses `text-rose-600 dark:text-rose-400` with an icon on `role="alert"` rows.
- [ ] **Step 4: ImportUploader.** Move `result` and `v2Result` above `FileDropzone`. `Select` for every `<select>`, keeping `aria-label`/label text (`Currency of prices`, `Date interpretation`). `Table` for the source preview, keeping "Missing" for null cells and the `Source preview` caption visible. `excluded` and `warnings` disclosures become `Drawer` triggers; the manual sheet/header `details` stays, because the tests and the flow rely on an inline form. `New SKU review`, radio identity and the review-row logic are unchanged.
- [ ] **Step 5:** `npx vitest run src/components/integrations src/pages/Integrations.test.tsx src/pages/onboarding`. All existing assertions stay green.
- [ ] **Step 6:** Commit `feat(import): outcome first, kit controls, row detail in drawers`.

### Task 7: ImportModal

**Files:**
- Modify: `frontend/src/components/ui/ImportModal.tsx`
- Create: `frontend/src/components/ui/ImportModal.test.tsx`

**Interfaces:** `ImportModalProps` unchanged.

- [ ] **Step 1: Write the failing tests**: closes on Escape; dialog is named by the title (`role="dialog"`); the manual/import switch is radios `manualEntry.label` and `Bulk Import (CSV)`; the file input is keyboard-reachable through a labelled control; source contains no `glass-`, `animate-bounce`, `animate-pulse-glow`, `slate-`, `#`-hex or `rgba(`.
- [ ] **Step 2:** Run; expected FAIL (no Escape handling, no dialog role).
- [ ] **Step 3: Implement.** Render inside kit `Modal size="xl"`; the title holds the old title text, the switcher moves to the top of the body as `SegmentedControl label="How to add"`. Replace nonexistent colour classes (`slate-55`, `slate-455`, `slate-655`, `slate-105`, `slate-205`) with tokens. Replace the drop `div` with `FileDropzone` when its props allow (it accepts `file`, `onFile`, `accept`, `hint`), else a `<label>` around the input. `ProgressBar` gets `role="progressbar"`. Stats become `MetricTile provenance="recorded"`. Footer buttons drop inline `background` overrides and use `Button` variants. Result glyphs lose gradients. `Modal` footer owns the buttons. The `**External ID**` literal asterisks become `<strong>`.
- [ ] **Step 4:** `npx vitest run src/components/ui/ImportModal.test.tsx src/pages/Inventory.test.tsx src/pages/Products.test.tsx src/pages/Skus.test.tsx`. Expected: PASS. Note `industryAccent` is no longer used here; drop the unused imports.
- [ ] **Step 5:** Commit `refactor(import): ImportModal on the kit Modal with real focus handling`.

### Task 8: Integrations

**Files:**
- Modify: `frontend/src/pages/Integrations.tsx`
- Test: `frontend/src/pages/Integrations.test.tsx`

- [ ] **Step 1: Write the failing tests** (mock `catalog`): a failed catalogue shows `Retry catalogue` under the "Integrations Hub" heading; header stats are not `0 sources` on failure; `Disconnect` opens a dialog named "Disconnect Tally?" and calls the API only after `Disconnect` is confirmed; status filters are radios (`Connected` by `radio` name); source has no `violet`, `cyan-`.
- [ ] **Step 2:** Run; expected FAIL.
- [ ] **Step 3: Implement.** `QueryBoundary` under the header (`retryLabel="Retry catalogue"`). `FilterBar` holds search, `Select label` (keep `aria-label="Filter integration category"`), `SegmentedControl label="Filter integrations by status"` and Clear filters. Group headings use `Section`. `Badge dot` already pairs text and colour; connector tiles get `focus-ring`. `UploadPanel` kind picker becomes `SegmentedControl label="What are you importing?"`: radio names unchanged. `cyan-*` → `sky-*`; `accent-violet-600` → `accent-[var(--accent)]`. `ConfirmDialog` wraps both Disconnect paths (and Shopify's), `tone="danger"`; `disconnect.onError` toasts. `Meta` keeps the `capitalize` only on the label. `Cancel` of a pending request stays one click: nothing is lost.
- [ ] **Step 4:** Run with `src/pages/Integrations.test.tsx`; the source-level assertions stay. Expected: PASS.
- [ ] **Step 5:** Commit `feat(integrations): kit filters, honest failed catalogue, confirmed disconnect`.

### Task 9: Webhooks

**Files:**
- Modify: `frontend/src/pages/Webhooks.tsx`
- Create: `frontend/src/pages/Webhooks.test.tsx`

- [ ] **Step 1: Write the failing tests**: a failed endpoints load shows `Retry endpoints`, not "No webhook endpoints configured yet."; a failed deliveries load shows `Retry deliveries`, not "No webhook deliveries recorded yet."; clicking a delivery opens a `dialog` named "Delivery inspector" with `tab` role "Request JSON Payload" and "Response Header Body"; failure counts have no `animate-pulse`; the "only be shown once" copy has no literal asterisks; the Copy control has an accessible name and is visible on focus.
- [ ] **Step 2:** Run; expected FAIL.
- [ ] **Step 3: Implement.** `PageHeader` with New Endpoint in `actions`. Two `Section`s, each with `QueryBoundary`. `Table` `mobile="cards"`, `caption`, `rowHeader` on URL/event, `sortValue` on failures, status, attempts, delivered. `Drawer width="lg"` for the inspector; four `MetricTile`-free key/value cells as a `dl`; kit `Tabs`. `<pre>` uses `bg-surface-2 text-content`; response body drops `text-rose-300`, which is invisible on white. `CopyButton`: `aria-label="Copy to clipboard"`, `focus-visible:opacity-100`, clipboard failure toasts. `remove`/`retry` gain `onError`. Modals drop decorative icon tiles and `animate-pulse`.
- [ ] **Step 4:** Run; expected PASS. Commit `feat(webhooks): drawer inspector, kit tables, failed loads stay failed`.

### Task 10: Settings and Profile

**Files:**
- Modify: `frontend/src/pages/Settings.tsx`, `frontend/src/pages/Profile.tsx`
- Create: `frontend/src/pages/Settings.test.tsx`

- [ ] **Step 1: Write the failing tests**: tabs use the `tab` role, named Profile…Notifications; `?tab=industry` selects Industry; clicking a tab updates the URL (assert the panel changes); notification card says "Saved in this browser"; a failed industry context shows `Retry industry` rather than a blank panel.
- [ ] **Step 2:** Run; expected FAIL.
- [ ] **Step 3: Implement.** Kit `Tabs value={activeTab} onChange={setTab}` (the `label` prop keeps "Settings sections"). `Row` label uses `t-label`. Drop `animate-fade-in`, `stagger-*`, `dark:text-content` repeats, `bg-gradient-accent` avatars (flat `bg-accent`). Notification card description "Saved in this browser. Delivery is not configured here." and the "Coming soon" card goes (no future promises). Profile cards use the same `dl`; the quick-link icons drop the repeated `User` placeholder (`Globe`, `Bell`).
- [ ] **Step 4:** Run; expected PASS. Commit `feat(settings): kit tabs and consistent account forms`.

### Task 11: Billing and Notifications

**Files:**
- Modify: `frontend/src/pages/Billing.tsx`, `frontend/src/pages/Notifications.tsx`
- Create: `frontend/src/pages/Billing.test.tsx`, `frontend/src/pages/Notifications.test.tsx`

- [ ] **Step 1: Write the failing tests**:
  - Billing: a failed subscription load shows `Retry subscription`, not "No active subscription"; a null subscription (a real answer) does show "No active subscription"; failed plans show `Retry plans`, and no Subscribe button exists; "Contact sales" is not `text-white` on `bg-surface-2`; the dismiss toast has no emoji; `console.log` is gone from source.
  - Notifications: a failed config shows `Retry digest settings`, not a permanent loader; a failed preview says it is unavailable; the send hour is a labelled combobox `Send at`; "Send me today's digest" stays behind its button with the same name.
- [ ] **Step 2:** Run; expected FAIL.
- [ ] **Step 3: Implement Billing.** `QueryBoundary` per section (subscription, usage, plans). `isServerError` handling unchanged; payment and redirect logic untouched line for line. Usage tiles become `MetricTile provenance="recorded"` with the meter bar in `hint`; `limit` null reads "No limit". Plan cards lose `hover:scale`, `ring-4`, `slate-350`. Enterprise CTA uses `btn-secondary`. `toast(…, { icon })` drops the emoji. `console.log` line removed.
- [ ] **Step 4: Implement Notifications.** `PageHeader` eyebrow; `Select label="Send at"`; a `Toggle`-free pair of labelled checkboxes stays; the amber box drops raw light-only colours through `dark:` pairs already present; `QueryBoundary` for config; the chat bubble uses `bg-surface-3`/`bg-surface` tokens, not WhatsApp hex; Remove button gets `focus-ring`. Save failure keeps the toast.
- [ ] **Step 5:** Run; expected PASS. Commit `feat(admin): billing and digest settings fail honestly on the kit`.

### Task 12: Auth and onboarding consistency

**Files:**
- Create: `frontend/src/components/auth/AuthCard.tsx`
- Modify: `frontend/src/pages/ForgotPassword.tsx`, `ResetPassword.tsx`, `Login.tsx` (hunk commit), `onboarding/OnboardingPage.tsx` (hunk commit), `onboarding/StepCalendar.tsx`, `StepTeam.tsx`, `StepIndustry.tsx`, `StepBaseline.tsx`, `frontend/src/components/ui/Stepper.tsx`, `frontend/src/styles/index.css`
- Create: `frontend/src/pages/AuthPages.test.tsx`, `frontend/src/pages/onboarding/StepCalendar.test.tsx`

**Interfaces:** `AuthCard({ id, children })`: canvas background, skip link, `LogoMark` + "SANKET", `main#id` card.

- [ ] **Step 1: Write the failing tests**: ForgotPassword and ResetPassword show no letter "P" brand, render `Check your email` as `role="status"` (a success is not an alert), and have no `glass`, `#0d1321`, `cyan-`; `getPasswordStrength` no longer uses `yellow-`; StepCalendar's selects are found by label (`Fiscal year starts`, `Planning period`, `Week starts on`, `Review cadence`) and its number inputs likewise; StepCalendar shows an error when saving fails (today it fails silently and the wizard just stops).
- [ ] **Step 2:** Run; expected FAIL.
- [ ] **Step 3: Implement.** `AuthCard` for both pages; orbs go. Login: the narrative panel hex values move to tokens: `from-[rgb(var(--teal-900))]` gradient and a `--mint-50` tint replace `#03363D`/`#022429`/`#021a1d`/`#BDD9D7`, the grid overlay uses `currentColor`. StepCalendar: `Select` + `Input` through `register`; `Field` goes; `toast.error` in the catch. StepTeam: `Select aria-label="Role"`, `Input aria-label="Invitee email" icon`, `create.onError` and `revoke.onError` toast, a failed list shows `ErrorState` instead of "No invites yet". StepIndustry: `LoadingState variant="card"`, `tactile-press` goes. StepBaseline: status tiles gain `dark:` pairs. Stepper: `focus-ring`, no `tactile-press`, drop `tracking` noise. OnboardingPage: `tactile-press` goes and the progress bar gains `aria-label="Setup progress"`.
- [ ] **Step 4:** Run `npx vitest run src/pages/AuthPages.test.tsx src/pages/Login.test.tsx src/pages/onboarding`. Expected: PASS.
- [ ] **Step 5:** Commit in two steps: the non-conflicting paths by pathspec, then Login and OnboardingPage by hunk (see "In-flight work"). Message `feat(entry): auth and onboarding forms on the kit`.

### Task 13: Sweep, DESIGN.md, and the end-of-pass verification

**Files:**
- Modify: `frontend/DESIGN.md` (hunk commit; Components table notes `KPICard` is gone)
- Create: `docs/audit/2026-10-29-premium-minimal-pass-2/plan-4-verification.md`

- [ ] **Step 1: Sweep** every touched file and the spec's §-opening table patterns: raw hex, `rgba(`, `violet|purple|indigo`, `cyan-`, `glass`, `stagger-`, `tactile-press`, `animate-(fade|pulse|bounce|scale|slide)`, `?? 0`, `<select`, `<table`, `KPICard`, `PageLoader`. List every survivor in the verification file with its reason.
- [ ] **Step 2: Static checks.** `npx tsc --noEmit`, `npm run lint`, `npx vitest run`, `npm run build`, with the main chunk size recorded.
- [ ] **Step 3: Harness captures.** For DataQuality, ImportReview, Integrations, Webhooks, Settings, Profile, Billing, Notifications, Login, ForgotPassword, ResetPassword, AcceptInvite, Onboarding{Industry,Data,Calendar,Team,Baseline}, Fashion, Electronics, Pharma, Agriculture, Hardware, PharmaBatches: light and dark at 390, 768, 1280, 1672 with `fixture=planning`, plus the all-503 path. Assert: visible `h1`, `scrollWidth <= innerWidth`, dark class applied, no `.t-kpi` tile reading `0` on the unavailable path, named retry on the unavailable path, no page errors.
- [ ] **Step 4: Interactions.** Data Quality drawer; Integrations disconnect confirm; Webhooks inspector tabs; Settings arrow keys and `?tab=`; Billing unavailable path; ImportModal Escape; Drawer over Modal Escape closes only the Drawer.
- [ ] **Step 5: Playwright.** `premium-minimal.spec.ts`, `sales-analytics-design.spec.ts`, `workspace-review-remediation.spec.ts` with `E2E_BASE_URL` + `E2E_SKIP_WEBSERVER=1`. Restore any tracked older-directory PNG the run overwrites, leaving the ones already modified before this session.
- [ ] **Step 6:** Write the verification file, including "Not verified" and "Flagged, not changed". Commit `docs(audit): Plan 4 verification — data, admin, entry and industry groups`.
- [ ] **Step 7:** Update the `premium-minimal-pass-2` memory.
