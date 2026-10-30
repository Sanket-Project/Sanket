# Plan 4 verification — Data, Admin, Entry and Industry groups

Branch `design/premium-minimal-pass-2`, commits `53fbb0a..160a17a` (2026-10-30).
Plan: `docs/superpowers/plans/2026-10-30-premium-minimal-pass-2-plan-4-data-admin-entry.md`.
This closes pass 2 of the Premium Minimal redesign.

## Static checks and unit tests

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx vitest run` | 113 files / 562 tests passed (start of Plan 4: 105 / 509) |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run build` | passes; main chunk `index-*.js` 856.75 kB (gzip 222.31 kB) vs 856.42 kB at Plan 3 (+0.33 kB) |

## Playwright

`premium-minimal`, `sales-analytics-design` and `workspace-review-remediation`, run with `E2E_BASE_URL` and `E2E_SKIP_WEBSERVER=1`: **105 passed, 5 failed, 11 skipped.**

All 5 failures are one assertion, `premium-minimal.spec.ts:123`, for the five Onboarding dark-desktop screens: it expects an image named exactly "SANKET". They come from the uncommitted `BrandLogo` rework in the working tree, whose alt text is "Sanket — Supply Chain & Forecasting". At `HEAD`, `OnboardingPage` still uses `LogoMark`, which has that name. The spec needs updating when the rework lands; it was left alone because that work is in flight.

The run overwrote tracked PNGs in older `docs/audit/*` directories. 86 were restored; the 10 already modified before the run were left as they were.

## Harness sweep

23 screens (DataQuality, ImportReview, Integrations, Webhooks, Settings, Profile, Billing, Notifications, Login, ForgotPassword, ResetPassword, AcceptInvite, five Onboarding steps, five industry dashboards, PharmaBatches) at 390, 768, 1280 and 1672 px, light and dark, with `fixture=planning` and on the every-request-503 path: 368 renders.

| Assertion | Result |
|---|---|
| visible `h1` (ImportReview is a panel, excluded) | 0 missing |
| `scrollWidth <= innerWidth` | 0 failures |
| dark class actually applied | 0 failures |
| unavailable path shows the named retry | 0 missing |
| unavailable path: no `.t-kpi` tile reads `0` | 0 failures |
| page errors | 0 |

Captures: `<screen>-<width>-<theme>.png` and `<screen>-…-unavailable.png` in this directory.

Billing's unavailable capture shows "Invalid Date" because the harness pre-seeds a subscription stub holding only `status`. That is a harness artefact, not a product path. For the same reason the Billing sweep asserted `Retry plans`; `Retry subscription` is covered by `Billing.test.tsx`.

## Interaction checks (Chromium, fixture on, 1280 px light)

| Check | Result |
|---|---|
| Data Quality: Review rows | drawer named after the finding, 3 rows |
| Integrations: Disconnect confirm, then Escape | 2 dialogs → 1; the connector dialog stays |
| Webhooks inspector | response body shown through kit tabs by keyboard; Re-deliver offered on a failed delivery |
| Settings: arrow keys | selects the next tab and moves focus (`premium-minimal.spec`) |
| Billing, all sources failing | no "No active subscription" text, no Subscribe button |
| PharmaBatches: QA Release | the confirmation names the lot |
| Hybrid: Industry scope | field top within 0.7 px of the horizon field |

## Defects found by verification

1. **Fixture syntax error (`410bed6`).** An unescaped newline in the digest preview. `tsc` does not cover `e2e/`, and Task 1's preview step had not been run, so it surfaced only at the first browser check.
2. **Settings arrow keys (`e45d1b2`).** The move to kit `Tabs` stopped arrows selecting a section, contradicting the "controls keep their behaviour" guardrail and the plan's own decision. `Tabs` gained optional `activation="automatic"`.
3. **Size test 10× slower (`160a17a`).** About 2s rose to over 20s. Measured: re-render cost unchanged (2 ms vs 3 ms for 66 selects); `getByLabelText` rose from 52 ms to 768 ms per call because Testing Library resolves every `htmlFor` label in jsdom. A test-tool cost with no user-visible effect; the test now uses role queries and the default timeout.

## Honesty sweep (touched files)

No raw hex, `rgba(`, violet/purple/indigo, cyan, glass, `stagger-*`, `tactile-press`, decorative `animate-*`, `KPICard`, `PageLoader`, raw `<select>` or hand-built `<table>`. The only hex left is the multicolour Google mark on Login.

`?? 0` survivors, none showing an inferred business number: `ImportUploader` V2 counts and `SmartImport` `summary()` report what an import endpoint returned; `ImportModal` button label; `DataQuality` dialog text behind a non-null guard; `PharmaDashboard` expiry count only after a successful load (failure shows `ErrorState`); `StepData`/`StepTeam` onboarding metadata.

## Left outside this plan

- `<select>`: `Products.tsx`, `SubscriptionGate.tsx`, `CurrencyMenu.tsx`, `DateRangePill.tsx`. `<table>`: `InventorySnapshot.tsx`.
- `LandingPage.tsx` holds 47 hex or glass matches and has in-flight edits; `LiveConsoleLanding` has none. No landing changes were made.
- ForgotPassword and ResetPassword use `LogoMark` + "SANKET" because `BrandLogo` is not at `HEAD`. Swap them when that rework lands.
- Onboarding's Sign out sits in the rail, which is hidden below `lg`, so it is unreachable on phones.

## Flagged, not changed

- **Billing "Test Standard Checkout (₹500)"** is a payment control on the production page.
- **Regulatory wording:** "FDA 21 CFR Part 11 compliant", "GxP Audit Active" and the `21 CFR Part 11` badge are hard-coded claims, for the owner to judge.
- **`forecastsApi.generate` on every visit:** all five industry dashboards, as well as SkuDetail, can start a workspace run per page view.
- **Display name:** without Firebase, Save name reports success and saves nothing.
- **Webhook inspector** shows attempts as "N / 5" with a hard-coded 5.
- **Email notification toggles** are stored in the browser only. The card now says so; nothing server-side reads them.

## Not verified

Real file imports (SmartImport, ImportUploader, ImportModal) against a live backend; live Razorpay checkout and portal; OAuth and connector connections, sync and disconnect against real services; WhatsApp delivery; webhook delivery and retry; password reset through Firebase; QA release against the audit trail. All screens were exercised with the synthetic fixture, unit mocks or the all-unavailable path, not a real workspace.
