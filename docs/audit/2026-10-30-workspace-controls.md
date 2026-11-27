# Workspace controls and chart choices

Approved by the user on 30 October 2026. Implementation follows the manual brainstorming, writing-plans, test-driven development, executing-plans and verification workflows in AGENTS.md. Superpowers was not available to invoke.

## Delivered behavior

- Workspace industry and company identity appears in the header, with a compact mobile layout. The sidebar no longer duplicates it.
- Profile contains the theme toggle and notifications, with an active-warning indicator on the avatar. Alert sources, failure states and theme persistence remain connected to their existing implementations. Escape closes the notification disclosure before the profile and restores focus; selecting an alert closes both.
- Shared native dropdowns use one CSS arrow, vertically centered labels, consistent arrow clearance and keyboard selection.
- Workspace headings use DM Sans, normal letter spacing and 1.4 line height. Landing display typography remains DM Serif Display.
- Sales trends and shared forecasts offer line, area and bar views. Bar/area forecasts use a zero baseline; interval information and sales-history gaps remain available.
- Identified branch/location comparisons offer bar, pie and donut views. Negative values and zero totals use bars; mixed currencies compare item counts. Up to six distinct slices use matching label markers; larger sets group smaller categories while retaining exact rows. No branch names or business data are fabricated.
- Preferences persist per chart family in this browser, synchronize between matching controls and remain usable when storage is blocked or full.

## Verification evidence

New behavior tests were observed failing before implementation. Browser checks caught and drove fixes for duplicate arrows, the nonzero forecast bar baseline, and repeated category colors. The storage quota regression was also observed failing before its fix.

- Final focused Vitest run: 4 files, 13 tests passed.
- Playwright: 8 passed, covering 375px and 1280px in light/dark mode, header/profile placement, mobile navigation, Escape/focus, source-unavailable notifications, dropdowns, actual chart marks, six distinct slice colors and reload persistence.
- `npm run typecheck`: passed.
- `npm run lint`: passed without warnings after separating the preference hook from its component.
- `npm test`: 119 files passed, 631 tests passed (498.45s). The final focused run also verified the small changes made during review.
- `npm run build`: passed; Vite reported bundle chunks above its 500 kB advisory threshold.
- `uv run pytest`: **1 failed, 1433 passed, 6 warnings**, in 1021.24s. The failure was `tests/test_allocation.py::test_never_exceeds_supply_or_need` at line 52: `hypothesis.errors.FailedHealthCheck: Input generation is slow: Hypothesis only generated 3 valid inputs after 3.09 seconds`. This was a generation-speed health check, not an allocation invariant assertion. `uv run pytest tests/test_allocation.py -q --tb=short` passed all 9 tests in 4.68s. No test settings were weakened or backend code changed.

Screenshots in [workspace-controls](./2026-10-30-workspace-controls/) use explicitly isolated synthetic test fixtures or honest unavailable states. They are visual acceptance evidence, not a claim that production data sources are healthy. Visual review also used the in-app Browser.

The exact failed backend test was also rerun with the recorded Hypothesis seed (`131082964435885741314142807953281820909`): **1 passed in 0.61s**. The full-suite timing failure remains reported above; the reruns do not replace that result.

Existing unrelated working-tree changes were preserved. No dependencies or backend source files were changed by this task. The focused diff was reviewed for behavior, accessibility, data integrity, scope and whitespace.
