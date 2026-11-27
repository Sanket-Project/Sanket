# Prompt for Sanket’s production rollout and admin dashboard

Act as Sanket’s principal ML architect, release engineer, and product designer. Complete the remaining production-readiness work and build a functional admin dashboard. Deliver working code, deployment changes where needed, and verification evidence.

## Starting point

Work in the existing Sanket repository. Read `AGENTS.md`, `README.md`, `frontend/DESIGN.md`, the operations runbooks, and `docs/audit/2026-11-19-forecast-to-working-capital/README.md`. Inspect the current worktree and preserve existing changes. Follow the repository’s design approval, test-first, code-review, and verification workflows.

The four roadmap weeks are implemented locally. Reuse the pinned Chronos‑2 and Timestral benchmark, stockout reconstruction, tenant-scoped LightGBM and conformal pipeline, signed artifact boundary, replenishment and PO draft flow, and CSV Working Capital Audit. Production rollout and tenant model activation are pending. The M5 and Swecha evaluations are offline evidence. Each tenant needs its own release evidence.

## Admin dashboard

Build an authenticated, workspace-scoped admin area with clear navigation and working controls. Reuse Sanket’s existing authorization, tenant context, audit trail, job queue, and data APIs where they fit. Enforce access on the server for every read and action. If cross-tenant operations are required, design them for a separately authorized platform-operator role and apply least privilege. Cover both allowed and denied access in tests.

- **Release overview.** Show environment, service and worker health, queue backlog, recent failures, active model and fallback, and data freshness. Give operators the time and scope of each observation. Label unavailable data clearly.
- **Tenant and industry detail.** Show history and availability readiness, active and candidate artifact versions, checkpoint revisions, evaluation dates and sample sizes, empirical coverage versus nominal, pinball loss, and simulated inventory cost versus baseline. Show the gate result and the reason for each failed requirement. Provide a way to inspect forecast and recommendation lineage.
- **Operations.** Wire scoped controls to queue training and evaluation, inspect progress and failures, retry eligible jobs, and promote or roll back a model. Use the current signed artifact boundary and require server-side gate checks for promotion. Keep refreshes and operations idempotent. Audit actions with actor, scope, time, reason, and the previous and new state.
- **Audit monitoring.** Show permitted audit job metadata, failures, and resource use. Keep customer CSV contents, secrets, and sensitive diagnostics out of the dashboard and operational logs. Show modeled operational and financial figures with their assumptions, date range, and currency.

## Astryx UI/UX requirement

Use [Meta’s official Astryx repository](https://github.com/meta/astryx.git) for **all UI/UX design changes and implementations**, including the admin dashboard. Start with upstream Astryx templates, components, tokens, accessibility patterns, and CLI documentation. Use real Astryx components for the new admin UI and apply Sanket’s visual conventions from `frontend/DESIGN.md`.

Sanket currently uses React 18. Verify the requirements of the Astryx release you intend to use. The upstream project currently requires React 19 or later. Include the compatible React upgrade in the approved design when needed, pin the selected Astryx and peer dependency versions, and verify the existing application flows after the upgrade. Preserve the repository’s existing instructions if an initialization tool writes agent guidance. Keep the exact Astryx Git URL in the root `README.md`, and record the chosen version and setup steps for future UI work.

## Release and verification

1. Inspect the actual deployment target, CI/CD path, database roles, Redis and workers, private ML service, artifact storage, secrets, and monitoring. Fix concrete release blockers in the existing stack. Use managed secrets and an application DB role subject to RLS. Use the migration role only for migrations.
2. Make builds and rollout reproducible. Pin deployable artifacts, verify migrations against staging data and rehearse backup restoration, verify service readiness and worker recovery, and write the canary and rollback procedures. Keep Timestral configurable under the terms applicable to the deployment and prove the Chronos‑2 fallback works.
3. Run a representative staging tenant through historical assessment, signed candidate evaluation, authorized promotion, forecast refresh, planner decisions, PO draft, and the CSV audit. Evaluate on separate chronological fit, calibration, and holdout windows. Report measured coverage and simulated stockout and holding costs on matched cohorts. Expose native and calibrated forecasts distinctly. Preserve the promotion gate and record failed or insufficient evidence.
4. Run frontend typecheck, lint, unit tests and production build, backend and ML suites, and browser E2E for the admin and tenant flows. Exercise cross-tenant denials, duplicate and interrupted jobs, invalid or stale artifacts, model outages, and rollback. Record performance against agreed bounds for model latency, queue backlog, and upload sizes.
5. Use the authorized staging environment. Roll out to production only with an approved target and live-change authorization. Record the deployed version and post-deploy smoke checks when applicable. If credentials, eligible tenant data, or release authorization are missing, complete the independent work and identify the exact remaining blocker.

Write the release evidence under `docs/audit/`. Finish with the admin entry point and permitted roles, verified commands and results, deployed or staged version, rollback procedure, promotion outcomes, and outstanding production gates.
