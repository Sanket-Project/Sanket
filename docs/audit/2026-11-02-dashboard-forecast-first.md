# Dashboard revision: forecast first

The user explicitly requested removal of the Sales (before returns) and
Items sold cards, with Forecast snapshot and Best selling products first,
then Fashion planning.

Implemented that arrangement: forecast and best sellers share the first
row on wide screens and stack in that order on mobile. The industry planning
card follows alongside inventory. Stockout risk and orders due now sit inside
planning. Removed the obsolete dashboard date selector, daily sales query,
and related imports/state. Weekly forecast history and the independent
best-seller period remain intact.

## Verification

- RED: 3 failed, 21 passed. Failures matched the remaining sales cards, the
  missing planning-metrics group, and the old section order.
- GREEN: all 24 dashboard tests passed (17.41 seconds), covering the revised
  order, removed cards/query, best-seller periods, recommendation acceptance,
  warning links, loading and unavailable states.
- Browser checks: 15 passed (27.8 seconds). Included dashboard charts in
  light/dark at 390 and 1280px, unavailable-service screens, and responsive
  composition at 390, 768, 1280, 1672 and 1680px. Large-screen assertions
  verify forecast and best sellers share the top row. No page overflow.
- Visually inspected desktop light/dark and mobile screenshots. All values
  use the isolated design-review fixtures, not customer data.
- Compared task changes against snapshots taken before this revision.
  Confirmed forecast rendering, aggregation and recommendation mutation
  stayed intact apart from layout indentation.
- Full frontend verification: typecheck and lint passed; 123 test files and
  all 685 tests passed (420.04 seconds).
- Full backend pytest: 1,433 passed, 1 failed, 5 warnings (741.02 seconds).
  The same existing allocation property test failed its Hypothesis
  `FailedHealthCheck` for slow input generation, before an allocation
  assertion. The allocation implementation and tests were not changed.
- Reran all 9 allocation tests with the exact new reported seed
  `198916865517862119681836329060861292300`: all 9 passed in 0.55 seconds.
  This supports a timing-sensitive generation issue, but the full backend
  run remains recorded as a failure. Did not suppress the health check.
- Scoped `git diff --check` passed.

## Commands

```text
frontend: npm test -- src/components/dashboard/PlanningBriefDashboard.test.tsx
frontend: npm run typecheck
frontend: npm run lint
frontend: npm test
backend: uv run pytest
backend: uv run pytest tests/test_allocation.py --hypothesis-seed=198916865517862119681836329060861292300
frontend: npx playwright test e2e/chart-readability.spec.ts e2e/premium-minimal.spec.ts --grep "dashboard|reference planning composition" --workers=2
```

Browser tests used `E2E_SKIP_WEBSERVER=1`,
`E2E_BASE_URL=http://127.0.0.1:5173`, and
`EVIDENCE_DIR=../docs/audit/2026-11-02-dashboard-forecast-first`.
Screenshots are in `docs/audit/2026-11-02-dashboard-forecast-first/`.
