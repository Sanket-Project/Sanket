# Chart readability redesign — 30 October 2026

The user approved this design after reviewing the populated dashboard's readability problems. The manual workflows in AGENTS.md were followed: approved brainstorming, writing a plan, RED → GREEN implementation, sequential task verification, code review and verification before completion. Superpowers was not available to invoke.

## Changes

- Forecasts now use the full width of the forecast card, with the total above a 320px plot on the dashboard. Visible labels distinguish past sales, future estimates, units and the exact forecast-start date. Axis steps are regular and the range remains visible. Single-point line charts have markers. A dated weekly table preserves zero, missing history, point estimates and lower/upper bounds without requiring hover.
- The shaded-range explanation uses ordinary language. Portfolio bounds have their own explanation and are not presented as calibrated 80% coverage. Technical details remain accessible in one disclosure.
- Sales charts lead with their takeaway, date range, latest completed value and a separately labeled unfinished-period amount. The current bucket is excluded from the trend plot, preventing an unfinished period from looking like a collapse. When no completed periods exist, the chart explains this while keeping the unfinished amount visible. A single completed value is shown even when there is no comparison baseline.
- Every weekday has a visible average beside a horizontal bar. Zero remains zero; missing weekdays say No records. No minimum-height bar is used to turn zero into a positive value.
- Data readiness replaces the confidence speedometer with a simple score bar, its band, an explicit distinction from forecast accuracy and access to reasons. Unavailable and not-scored states do not invent scores.
- KPI cards retain values, notes and period comparisons without unexplained miniature sparklines that squeeze the primary amount.
- Branch/location charts retain ranked comparisons, exact amounts, source periods, signed values and valid shares. Pie/donut views have names, values and percentages next to the plot. Saved chart choices remain available. No branch identities or business signals are fabricated.

## Verification

New tests were observed failing before implementation. Browser tests drove fixes for constrained plot width, insufficient plot height, uneven axis steps and the misleading partial-period drop. Unit tests covered zero/missing weekdays, readiness, the weekly values table, aggregate-range wording, visible category labels and missing comparison baselines.

- Backend: `uv run pytest` — **1434 passed, 5 warnings**, 1106.13s.
- Focused dashboard/forecast/KPI tests: **43 passed**.
- Focused shared forecast/dashboard/imported report/SKU tests after wording changes: **43 passed**.
- Final sales-page regression run, including unfinished-only and one-completed-period cases: **28 passed**.
- Final browser regression run after the last source changes: **14 passed** (41.2s), including the existing header/profile/dropdown suite and new chart journeys.
- Final chart browser run after partial-period handling: **6 passed** at 390px/1280px, dashboard light/dark and populated sales views.
- Complete frontend rerun: **120 files passed, 638 tests passed**, 343.12s. The additional one-completed-period regression brought the sales file to 28 tests and passed in its focused run.
- Final `npm run typecheck` and `npm run lint`: **passed**. Production compilation identified optional `earlier`/`latest` values in the single-period edge case; an explicit presence guard was added and verified. The final sales regression run passed **28 tests**.
- Final `npm run build`: **passed**, Vite build completed in 42.41s. Vite retained its advisory warning about bundle chunks above 500 kB.

An initial full frontend run caught an obsolete imported-report copy assertion. It was updated to the approved explicit share wording and verified with the focused imported-report tests; a complete frontend rerun was started afterward.

## Evidence and scope

Screenshots are in [2026-10-30-chart-readability](./2026-10-30-chart-readability/). They use explicitly synthetic, isolated browser fixtures and do not claim production data-source health. Manual visual review used the in-app Browser as well as rendered desktop/mobile screenshots. The implementation was reviewed for data meaning, accessible names, missing-vs-zero behavior, responsive width and preservation of existing work.

No dependencies, backend source, forecast calculations, backend API contracts, tenant isolation or authentication settings were changed. Existing uncommitted changes were preserved.
