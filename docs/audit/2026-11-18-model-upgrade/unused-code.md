# Unused code review

Reviewed 18 November 2026 against the working tree. The frontend trace starts at
`frontend/src/main.tsx` and follows both static imports and the lazy routes in
`App.tsx`. The Python trace includes `app.main`, `app.workers.forecast_worker`,
`sanket_ml.inference.api`, package initializers, and the registry. Checked
module and symbol names with `rg` in application code, tests, E2E, scripts,
Alembic, and CI. In particular, the E2E design harness loads pages by filename
via `import.meta.glob`, and the Alembic scripts import migration helpers lazily.

Recommendations are pending the plan's cleanup decision. “Keep offline” includes
developer tooling, migrations, and intentionally retained analysis code.

## Execution record, 30 November 2026

A fresh import-graph and symbol trace was run and the user approved the deletion.
Every **Delete** item below was removed except `components/auth/RoleGuard.tsx`,
which `pages/ReleaseAdmin.tsx` now uses. `ml/sanket_ml/inference/ranker.py` was
already gone. **Keep offline** and **Wire in** items are unchanged.

The same pass also removed:

- `frontend/src/styles/landing.css`, which no page loads, plus its single
  assertion in `typography-contract.test.ts`.
- Unused exports: `SkeletonRow`, `industryAccent`, `industryGradient`,
  `signalStatusColor`, `gxpStatusColor`, `districtTier`, `hashStr` and the
  inventory CSV column constants.
- `readinessApi` and its response types in `api/onboarding.ts`, whose only
  user was `ReadinessPanel`. The backend `/onboarding/readiness` endpoint is
  unchanged.
- Unused backend symbols: `TokenExpiredError`, `RefreshTokenInvalidError`,
  `DatabaseError`, `needs_rehash`, `constant_time_compare`, `UserCreate` and
  `webhooks.dispatch_event`. Also 23 unused imports in backend tests.
- `design-system/design.md/`, a vendored copy of the external DESIGN.md format
  project, and `archive/`, the retired PRISMA Firebase, Cloud Run and CI config.
- `frontend/vite.config.js`, `vite.config.d.ts` and a Vite timestamp bundle.
  These are build output from `tsc -b`, and they are now gitignored.
- The `dowhy`, `econml`, `gymnasium` and `ray[rllib]` ML dependencies, which
  only the deleted modules used. `statsmodels` was declared explicitly in their
  place. `anomaly_detector.py` imports it, and until now it had only arrived
  through `dowhy` and `econml`.

Left in place on purpose:

- The usage quota alerts and daily rollup in `services/usage.py`, which are not
  yet wired and relate to the admin console's usage work.
- The event payload models in `realtime/events.py`.
- The unused `prefect` and `polars` ML dependencies.
- `frontend/review/`.
- The PDF report generators under `scripts/`, which still describe some of the
  removed ML modules.

## Backend and ML

| Item | Recommendation | Evidence and reason |
|---|---|---|
| `ml/sanket_ml/causal/` | Delete | DoWhy and EconML implementations have no app, job, or offline driver and currently lack a causal evaluation dataset. |
| `ml/sanket_ml/models/price_elasticity.py` | Keep offline | No caller. Keep for evaluating price-response models when price history arrives. The scenario simulator uses its own assumptions. |
| `ml/sanket_ml/optimization/rl_replenishment.py` | Delete | No caller runs PPO. The current buying workflow has no validated simulation for training it. |
| `ml/sanket_ml/optimization/multi_echelon.py` | Keep offline | No caller. Promote only after evaluating a verified network with real branch and inventory data. |
| `ml/sanket_ml/monitoring/drift.py` | Wire in | Evaluate residual drift from existing forecast-vs-actual pairs on the accuracy surface, with a minimum sample and explicit missing-evidence handling. |
| `ml/sanket_ml/monitoring/metrics.py` | Delete | No imports found. The inference API already owns HTTP metrics. Add only measured metrics there as needed. |
| `ml/sanket_ml/inference/explanations.py` | Keep offline | SHAP requires a fitted LightGBM booster. It can support offline evaluation or a future approved promotion path. |
| `ml/sanket_ml/inference/ranker.py` | Delete | No imports found, and its fixed preferences include dormant wrappers. Segment routing needs measured skill. |
| `ml/sanket_ml/models/meta_learner.py` | Keep offline | No imports found. Candidate for leakage-controlled ensemble evaluation after the base models have usable backtests. |
| `ml/sanket_ml/realtime/progress_publisher.py` | Delete | Only re-exported by its own package. Current jobs already expose persisted state for polling. |
| `ml/sanket_ml/training/pretraining.py` | Keep offline | Only a comment in the legacy TimesFM wrapper mentions it. Keep as research alongside the offline training stack. |
| `app/services/data_quality.py` | Delete | The live router uses the audit service. The only matching module reference found in the service layer is that service's docstring. Update it when removing the legacy implementation. |
| `app/core/firebase.py` | Delete | Live auth, WebSocket, and seeding paths import `firebase_auth.py`. Retain that module and its SDK. |
| `app/core/sql_replay.py` | Keep offline | Alembic 0001, 0011, and 0012 import `exec_sql_script`. Required for migration replay and new databases. |
| `app/services/integrations/v2/valuation.py` | Keep offline | Reconciliation and profitability tests consume it. Keep its valuation semantics available for comparison before proposing a production integration. |
| `ml/sanket_ml/industry/agrocenter.py` | Keep offline | `test_audit_2026_11_16.py` exercises its farm-input planning. The current `train_all.py` entry point does not invoke it. |
| `ml/sanket_ml/industry/fashion.py` | Keep offline | Called by `scripts/train_all.py` for training and markdown analysis. |
| `ml/sanket_ml/industry/electronics.py` | Keep offline | Called by `scripts/train_all.py` for training and replenishment. |
| `ml/sanket_ml/industry/pharma.py` | Keep offline | Called by `scripts/train_all.py` for training and replenishment. |
| `ml/sanket_ml/industry/hardware.py` | Keep offline | The package initializer imports it and tests exercise its planner. |
| `ml/sanket_ml/industry/_planning.py` | Keep offline | Shared by the hardware and agrocenter planners. |
| `ml/sanket_ml/industry/__init__.py` | Keep offline | Exposes the orchestrators used by `scripts/train_all.py`. |
| `ml/sanket_ml/optimization/markdown.py` | Keep offline | The fashion orchestrator calls it on actual markdown inputs. |
| `ml/sanket_ml/optimization/replenishment.py` | Keep offline | Electronics, pharma, hardware, and agrocenter use this optimizer offline. |
| `ml/sanket_ml/optimization/safety_stock.py` | Keep offline | Hardware and agrocenter use it via the shared planning code. |
| `ml/sanket_ml/training/pipeline.py` | Keep offline | Industry orchestrators call it. |
| `ml/sanket_ml/registry.py` | Keep offline | Both training and the zoo benchmark enumerate registered models. |

## Frontend

| Item | Recommendation | Evidence and reason |
|---|---|---|
| `pages/LandingPage.tsx` | Keep offline | Root routes to login or workspace. The E2E design harness opens this page directly. Decide whether it should be public before deleting or routing it. |
| `pages/landing/LiveConsoleLanding.tsx` | Keep offline | The landing page and its source-level tests consume it. Review data claims if publishing. |
| `pages/landing/sections/ConnectorGrid.tsx` | Keep offline | Landing-page child with a component test. |
| `pages/landing/sections/ForecastEngine.tsx` | Keep offline | Landing-page child with a component test. |
| `pages/landing/sections/IndustryTabs.tsx` | Keep offline | Landing-page child with a component test. |
| `pages/landing/sections/ModuleGrid.tsx` | Keep offline | Landing-page child with a component test. |
| `pages/landing/sections/SecurityTenancy.tsx` | Keep offline | Landing-page child. Review copy against existing tenant controls if publishing. |
| `pages/landing/sections/SignalGrid.tsx` | Keep offline | Landing-page child with a component test. Review signal availability if publishing. |
| `pages/landing/sections/WhatItDoes.tsx` | Keep offline | Landing-page child. |
| `pages/industries/FashionDashboard.tsx` | Keep offline | Design harness and IndustryTruth coverage. The existing workspace dashboard is the primary entry point. |
| `pages/industries/ElectronicsDashboard.tsx` | Keep offline | Design harness and IndustryTruth coverage. |
| `pages/industries/PharmaDashboard.tsx` | Keep offline | Design harness and IndustryTruth coverage. Keep the separately routed expiry and batches flow. |
| `pages/industries/HardwareDashboard.tsx` | Keep offline | Design harness and IndustryTruth coverage. |
| `pages/industries/AgrocenterdDashboard.tsx` | Keep offline | Design harness and IndustryTruth coverage. A future rename also needs the harness lookup updated. |
| `components/alerts/ShortageAlertBanner.tsx` | Wire in | Use the existing shortage-alert query on a relevant inventory surface and follow existing acknowledgement permissions. |
| `components/auth/IndustryPicker.tsx` | Delete | No consumers found. Workspace industry is assigned once under the industry-scoped design. |
| `components/auth/RoleGuard.tsx` | Delete | No consumers found. Use existing workspace capability checks on specific controls. |
| `components/charts/CategoryBar.tsx` | Delete | No consumers found. Current category views already have chart components. |
| `components/dashboard/SalesKpiRow.tsx` | Delete | No consumers found. Review the user's pending changes to this component before removing it. |
| `components/dashboard/ConfidenceGauge.tsx` | Keep offline | Chart readability tests and pending working-tree edits. A future accuracy panel needs measured error and coverage from the existing accuracy API. |
| `components/dashboard/ExpiryTimeline.tsx` | Keep offline | Pharma design dashboard consumes it. |
| `components/dashboard/IndustryHero.tsx` | Keep offline | All five design dashboards consume it. |
| `components/dashboard/InsightCallout.tsx` | Keep offline | Pharma design dashboard consumes it. |
| `components/dashboard/RankedCategories.tsx` | Keep offline | Four design dashboards consume it. |
| `components/dashboard/WeekdayActivity.tsx` | Keep offline | Chart readability tests and pending working-tree edits. Consider reuse only with measured sales and a supported time bucket. |
| `components/dashboard/WhatsAppStatus.tsx` | Delete | Tests and a dashboard mock reference it. The Notifications route owns the settings and delivery status. |
| `components/dashboard/IndustryBoundary.tsx` | Keep offline | Five design dashboards use it for query state. Any future route also needs the authenticated workspace industry guard. |
| `components/onboarding/ReadinessPanel.tsx` | Delete | No consumers found. Onboarding already has readiness handling. |
| `components/realtime/EventFeed.tsx` | Delete | No consumers found. Live Sales and Notifications already surface relevant updates. |
| `components/layout/CurrencyMenu.tsx` | Delete | Test-only reference. Preserve the current currency settings and formatting behavior. |
| `components/ai/ScenarioAssistant.tsx` | Keep offline | Interactive tests exercise it. Wire-in needs an approved interaction design and real scenario assumptions. |
| `utils/whatsAppReadiness.ts` | Delete | Only the unused WhatsApp card and its test reference it. Remove with the card if approved. |

The [industry-scoped workspace design](../../superpowers/specs/2026-08-31-industry-scoped-workspace-design.md)
requires one authoritative industry per workspace and a matching server-side
gate. If a vertical dashboard is needed, reuse the useful sections inside the
existing workspace or use the existing `IndustryRoute` pattern, as used for
pharma batches.

**Decision requested**. Should the SPA offer a public landing page? The
recommendation is to retain the design-harness preview and current login entry
until there is an explicit public-page decision.
