# Premium Minimal implementation plan

Design approved by the user on 29 October 2026. Execute sequentially, with isolated task scope and diff review after each task. Do not delegate without a separate reason or request.

Each numbered unit is a 2–5 minute task; repeat the screen task once per source file rather than treating a module as one large unchecked change.

1. Add failing browser acceptance tests for the real shell: light surfaces, selected-nav contrast, content gutters, mobile overflow, dark theme and reduced motion. Verify the old design fails for the expected palette/layout reason.
2. Add failing interaction tests for shared controls: accessible input labels without supplied IDs, loading-button busy state, keyboard table activation without nested-action propagation. Run each test to confirm the missing behavior.
3. Introduce primitive/semantic/component tokens and migrate legacy palette bridges. Verify browser palette/contrast assertions and token compilation.
4. Migrate Sidebar styles while retaining focus trap, shortcuts, filtering, counts, pharma guard and collapse. Verify existing Sidebar tests and browser desktop/mobile navigation.
5. Migrate AppShell/TopBar/workspace badge, preserving identity and currency controls. Separate alert loading/unavailable/empty with failing tests before code. Verify notification error handling and header fit at four widths.
6. Refine shared Button/Input/Table/Card/Badge/Modal/EmptyState/Skeleton. Implement only behavior required by task 2 tests; verify focused unit suites and browser controls.
7. Refine planning brief: heading/action hierarchy, forecast visual, compact readiness. Verify existing dashboard tests and captured desktop/mobile states.
8. Refine Sales Analytics and ClientReports: KPI strip, chart palette and readable ranking/calendar/detail sections. Verify existing currency/coverage/filter tests and eight sales browser cases.
9. Refine Forecasts and all chart components individually: actual/forecast/bands semantics, tooltip, status and run controls. Verify forecast/quantile/persisted-run tests.
10. Refine Products, Skus and each detail page individually: identity header, toolbar wrapping, compact table/card hierarchy and semantic surfaces. Verify catalog tests and accessible detail states.
11. Refine Inventory and ShortageAlerts individually: coverage, filter/action groups and readable status. Verify inventory and acknowledgement tests.
12. Refine Decisions, ROI, FinancialImpact and TrendAnalysis individually. Preserve calculations, evidence tiers, action/confirmation and external-interest distinctions. Verify each page's unit suite.
13. Refine Integrations, ImportUploader, SmartImport and ImportModal individually. Preserve every import stage/payload and connector action. Verify import review/token/date/replay and integration tests.
14. Refine DataQuality, Notifications, Webhooks and PharmaBatches individually. Preserve correction confirmations, recipients, delivery and industry access. Verify relevant suites and unavailable/empty browser states.
15. Refine Settings and each mounted settings/AI subflow individually, then Billing and Profile. Preserve role gates, save, review and checkout behavior. Verify corresponding unit tests.
16. Refine Login, recovery, invitation, legal and 404 individually, then onboarding container and each of its five steps. Preserve invitation-only access, progress persistence and legal content. Verify auth/direct-access/onboarding tests.
17. Refine source-only pages and each industry dashboard without mounting new routes. Verify existing source-only page tests; explicitly record lack of production reachability.
18. Audit each component's motion and responsiveness, including portals and data tables. Add regression cases for concrete failures before fixing them. Capture 390/768/1280/1536 widths and both themes.
19. Run frontend typecheck, lint, all unit tests, production build, browser acceptance and relevant existing E2E. Run backend pytest, recording environment blockers or baseline failures honestly.
20. Review final diff systematically for data/auth/API changes, dropped controls, icon violations and CSS escape hatches. Update every screen checklist with implementation and verification evidence; leave unchecked anything not actually verified.

Baseline before implementation: frontend typecheck/lint/build passed; 73 test files, 365 tests passed. Existing React Router warnings and large build chunks are recorded in the audit. Existing user edits must remain intact throughout.

Execution record, 29 October: tasks 1–20 were performed for the reference styling and the states documented in the audit. The user's supplied teal/mint reference superseded the earlier lavender exploration. Final frontend run: 82 files / 387 unit tests passed; typecheck, lint and production build passed. Backend: 1307 passed. Browser evidence and the explicit limits of live workflow certification are recorded in `docs/audit/2026-10-29-premium-minimal-redesign.md`; visual comparison and resolved findings are in root `design-qa.md`. The original full-workflow signoff checklist remains open for operations not actually exercised.
