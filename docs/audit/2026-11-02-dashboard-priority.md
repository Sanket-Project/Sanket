# Dashboard card priority verification

The approved layout puts four key metrics first (sales, items sold, stockout
risk, orders due), followed by stock actions beside inventory, then a
full-width forecast and best-selling products. Removed the sales-record
metric, busiest-day chart, standalone readiness card, and embedded assistant
from the dashboard. Data-warning links and the revenue-at-risk estimate now
sit with the stock action.

The user approved the design in
`docs/strategy/2026-11-02-dashboard-card-priority.md` before implementation.
The existing dirty working tree was preserved; task review compared the
changed files against snapshots taken immediately before implementation.

## Verification

- RED: dashboard/readiness Vitest run reported 7 failed, 21 passed. Failures
  matched the old overview, old reading order, missing stock-action region,
  and orders due not yet being a headline card.
- Targeted Playwright dashboard tests: 6 passed (23.1 seconds). Verified
  card order, four overview metrics, removed secondary cards, retained warning
  links, readable forecasts, chart controls, no horizontal overflow, and
  unavailable service states at 390 and 1280px, including dark mode.
- Targeted responsive composition tests: 5 passed (20.8 seconds) at 390,
  768, 1280, 1672 and 1680px. Stock actions and inventory appear in the first
  viewport on large screens. No browser page errors were reported.
- Visual inspection: in-app Browser, plus saved mobile, desktop and
  unavailable-state screenshots. Used the existing isolated design fixture;
  all displayed values are synthetic review data, not customer data.
- Scoped diff review: forecast rendering/explanations, aggregation, and
  recommendation mutation were preserved. Removed widget implementations
  remain available. `git diff --check` passed for task files.
- Frontend typecheck and lint passed. Full Vitest: 123 test files passed,
  686 tests passed (412.77 seconds).
- Full backend pytest: 1,433 passed, 1 failed, 5 warnings (665.95 seconds).
  The failure was `tests/test_allocation.py::test_never_exceeds_supply_or_need`:
  `hypothesis.errors.FailedHealthCheck: Input generation is slow` (1 valid
  input after 1.51 seconds). It occurred during generation, before an allocation
  assertion. The test and allocation service were not changed by this task.
- Investigated that failure by reading the strategy and rerunning the entire
  allocation file with the exact reported Hypothesis seed:
  `130708999719976941065477342944684541005`. All 9 tests passed in 1.05 seconds.
  This supports a timing-sensitive test-generation failure; it does not turn
  the original full-suite run into a clean pass. No backend code or test
  health-check settings were changed.

## Commands

```text
frontend: npm run typecheck
frontend: npm run lint
frontend: npm test
backend: uv run pytest
backend: uv run pytest tests/test_allocation.py --hypothesis-seed=130708999719976941065477342944684541005
frontend: npx playwright test e2e/chart-readability.spec.ts --grep dashboard --workers=2
frontend: npx playwright test e2e/premium-minimal.spec.ts --grep "reference planning composition" --workers=2
```

Browser tests used `E2E_SKIP_WEBSERVER=1` and
`E2E_BASE_URL=http://127.0.0.1:5173`; composition screenshots used
`EVIDENCE_DIR=../docs/audit/2026-11-02-dashboard-priority`.

Screenshots are in `docs/audit/2026-11-02-dashboard-priority/`.
