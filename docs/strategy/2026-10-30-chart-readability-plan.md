# Chart readability redesign

User approved the design on 30 October 2026. Preserve existing work, chart preferences, honest source states and all data semantics. No new dependencies or backend contract changes.

Execute each small step in RED → GREEN → review order (2–5 minutes each):

1. Forecast reading context: test visible recorded/estimated periods, units, date range and readable range explanation; implement context and a labeled forecast-start boundary. Verify shared forecast tests.
2. Forecast layout: test dashboard full-width plot and summary placement in browser; move summary above plot, increase plotting room and replace technical introductory copy. Verify populated desktop/mobile screenshots.
3. Forecast exact values: test accessible disclosure of dated recorded, expected and range values, retaining missing vs zero; implement the table and clear tooltip names. Verify unit and browser tests across chart types.
4. Weekday comparison: test seven visible values, horizontal layout, zero/missing handling; implement labeled horizontal bars. Verify weekday and dashboard tests.
5. Readiness: update tests to require Data readiness, a simple score bar and factual explanation; remove speedometer and retain loading/error/no-score behavior. Verify dashboard tests.
6. KPI cards: test no unexplained sparkline and no lost comparison; simplify cards so the primary figure has room. Verify KPI and sales tests.
7. Branch comparison: test inline names/values/shares, meaningful pie labels, signed bars and exact values; simplify ranked views while retaining category choices and full-category denominators. Verify branch tests.
8. Sales trend: test visible takeaway, period/units, latest completed value and explicit partial-period label; move interpretation above chart and label partial data. Verify sales tests and populated browser journeys.
9. Final review: manually follow requesting-code-review and verification-before-completion. Run typecheck, lint, full frontend tests, production build, focused Playwright checks and backend pytest. Report actual outputs, including any failures. Capture light/dark desktop/mobile evidence under docs/audit/.
