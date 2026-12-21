# Security remediation evidence

Implementation began 2026-10-28; final verification below ran 2026-10-29.
Approved design: `2026-10-28-production-readiness-design.md`, workstream C.
No live credential was displayed or rotated. No production database or deployment
was changed. All database verification used disposable testcontainers.

## Changes

- Migration 0040 makes `public.bypass_rls()` return false regardless of the
  caller's `app.bypass_rls` value. Existing policies remain valid, but a custom
  session setting is no longer an authorization override.
- Exact pre-tenant lookups return a tenant identifier only. Ambiguous identities
  return no identifier. A separate exact-email existence check prevents legacy
  duplicate emails from being misinterpreted as an available account.
- Definer functions have a fixed `pg_catalog,public` search path, qualified table
  names and `row_security=on`. Their owner is NOLOGIN, NOSUPERUSER, NOBYPASSRLS,
  NOINHERIT, has only the necessary column SELECT privileges and receives no
  permanent schema CREATE privilege. PUBLIC execute access is revoked.
- Application code has no membership in the function owner. Login, invite,
  billing, push-ingest and Shopify webhook flows resolve the verified key first,
  then use a normal tenant-scoped transaction for customer rows.
- Scheduler discovery is a separate capability granted to `sanket_scheduler`.
  Discovery returns tenant IDs only; Shopify polling, webhook retry, WhatsApp
  digest and Firebase provisioning process each tenant under RLS. The runtime
  rejects superuser/BYPASSRLS scheduler connections, app/capability-owner role
  membership, or customer-table/column privileges on any RLS table.
- Startup probes the old bypass setting and refuses unsafe production isolation.
  It also refuses runtime capability/scheduler membership or customer-table
  ownership, even if SUPERUSER and BYPASSRLS are both absent.
  The deprecated `session_no_rls()` compatibility method no longer bypasses RLS.
- SQL connectors reject destination-changing query options, resolve once,
  reject any unsafe DNS answer, and connect to a numeric public address. TLS
  continues to verify the original hostname. Driver errors do not expose DSNs.
- WooCommerce requires HTTPS, pins a validated public address per request,
  preserves Host/SNI, refuses redirects and disables environment proxy settings
  for its owned client. Server response bodies do not become user-facing errors.
- The tracked operator environment backup is staged for removal from Git's
  index; the local file remains intact. `backups/` is ignored. Repository tests
  enforce that environment backups cannot be tracked again.
- Old queued hybrid requests rejected by the current scenario-only schema now
  get a tenant-scoped terminal failed status before any forecast computation.
  Completed/failed audit rows are preserved on redelivery. Stored errors do not
  echo the rejected request contents.

## RED to GREEN record

Inherited implementation evidence from the interrupted security workstream:

- Connector boundary regressions initially failed in 22 cases, then passed after
  destination pinning, TLS identity preservation and error sanitization.
- Real application-role regression reproduced cross-tenant visibility after the
  old bypass GUC was set; it passed with migration 0040 and the capability flows.
- The first auth/RLS/startup integration run reported 42 passing tests.

Fresh final-pass evidence:

1. Focused security suite: 40 passed, 2 failed. One failure was an invalid test
   JSON literal interpreted as a SQL bind; fixed the fixture to bind JSON safely.
   The other was an actual signup bug for ambiguous legacy email identities.
2. Added scheduler overgrant regression. The targeted RED run had 2 failed,
   1 passed, 7 deselected: ambiguous email registration and a scheduler account
   mistakenly granted SELECT on products. Both failed for the intended behavior.
3. Added separate exact-email existence capability and generalized scheduler
   privilege checks. Expanded real-database verification: **203 passed**,
   1 dependency deprecation warning, in **159.46 seconds**.
4. Old queued-hybrid regression failed with `ValidationError` before the lifecycle
   handler. After the worker records a terminal failure: **5 worker tests passed**.
5. Completed-run redelivery regression failed because it rewrote completed audit
   rows. A startup capability-membership regression also failed because role
   membership was not inspected. After restricting failure updates to pending or
   running rows and adding the startup guard: **26 tests passed**, 3 dependency
   deprecation warnings, in **55.89 seconds**. This final set includes real
   PostgreSQL queued-policy and app-role membership regressions.

## Commands and results

- `uv run pytest -q tests/test_connector_egress.py tests/test_rls_capabilities.py
  tests/test_identity_capability_migration.py tests/test_worker_tenant_scope.py
  tests/test_repository_secret_policy.py tests/test_auth.py
  tests/test_accept_invite.py tests/test_firebase_auth.py tests/test_billing.py
  tests/test_webhook_delivery.py tests/test_webhook_replay.py
  tests/test_whatsapp_digest.py tests/test_shopify_sync.py
  tests/test_rls_startup_guard.py tests/test_sql_source.py
  tests/test_woocommerce_sync.py tests/test_integrations_hub_db.py
  tests/test_upload_api_replay.py --tb=short`: **203 passed**, 1 warning.
- `uv run pytest -q tests/test_worker_tenant_scope.py --tb=short` after queued-job
  fix: **5 passed**, 4.55 seconds.
- Ruff over 25 owned source/test/migration files: **All checks passed**.
- Final Ruff including both added guard test files (27 files): **All checks
  passed**. Scoped `git diff --check` also passed.
- Mypy over 16 owned application files: **Success: no issues found**.
- Final Mypy over the updated database and queue-worker source: **Success: no
  issues found in 2 source files**.
- SQL migration upgrade -> downgrade 0039 -> upgrade head succeeds on a second
  disposable database sharing cluster-wide capability roles.
- `git ls-files backups` lists no environment backup; the operator's local
  environment backup still exists. No secret values were read for that check.

Logs: `2026-10-29-security-focused.log`, `2026-10-29-security-red.log`,
`2026-10-29-security-verification.log`, `2026-10-29-queued-policy-red.log`,
`2026-10-29-security-final-guards.log`.

## Deployment requirements and remaining gates

1. Apply migration 0040 using `MIGRATION_DATABASE_URL`, never an application
   superuser connection. Deploy application changes and migration as one reviewed
   rollout. A rollback to 0039 restores the old unsafe bypass; do not treat it as
   a safe production rollback while customer traffic remains enabled.
2. Provision the scheduler role credential through the secret manager, and set
   `SCHEDULER_DATABASE_URL` for API/background processes that perform discovery.
   The role needs only CONNECT, schema USAGE and EXECUTE on
   `public.sanket_worker_tenants(text)`. Do not grant app-role membership, tenant
   table privileges, SUPERUSER or BYPASSRLS. No scheduler password is committed.
3. Configure deployment egress policy or an operator-controlled connector gateway
   as defense in depth. Private customer database/store destinations are rejected;
   there is no tenant-controlled private-network override.
4. Treat the historical tracked service token and database password as exposed
   until the operator confirms rotation. Coordinate replacing each deployment
   secret and revoking the previous value, then verify service authentication and
   database connectivity. This code change does not establish that rotation took
   place or that historical values were live.
5. Coordinate repository history cleanup with collaborators after rotation. No
   history rewrite or force push was performed. Run the existing full-history
   secret-scan CI after cleanup, without adding suppression for exposed values.
6. The connector tests prove boundary logic and TLS configuration using mocks and
   local transport inspection; a staging public-endpoint/TLS/egress drill remains
   required. TLS-disabled disposable SQL fixture connections explicitly replace
   the production connector boundary for integration testing.
7. Authentication/provider signatures, scheduler provisioning and egress behavior
   need deployment smoke evidence. These repairs do not prove real forecast
   accuracy, load capacity, disaster recovery, credential rotation or 9/10 readiness.

## Additional CI typing cleanup (2026-10-29)

The parent full-backend mypy run captured eight errors in the LLM/client/policy
files plus a recipient-tuple inference error in the notification route. These
were type-contract problems, not new runtime features:

- Give the question-plan and import-plan validators distinct local import names.
- Give each ORM query its own typed variable rather than reassigning one
  `Select[User]` variable to tenant/profile queries.
- Annotate the UUID placeholder dictionary, scenario lever map/candidates, fixed
  safe provider error code, and notification recipient tuple accurately.
- Narrow both token-usage values individually while preserving the exact-int,
  nonnegative and upper-bound checks. Booleans remain invalid token counts.
- Describe provider results as their actual validated `StrictModel` task output,
  rather than falsely restricting every task result to `MappingOutput`. Accept
  the existing `TaskInput | TaskRequest` input contract in the annotation.

No authorization, tool selection, fact IDs/units, input bounds, data-sharing
permissions, outbound-message confirmation or provider error behavior changed.
No global typing suppression or unchecked cast was introduced.

Verification:

- Scoped mypy: **Success: no issues found in 5 source files**.
- Scoped Ruff: **All checks passed**.
- Scoped diff check: PASS.
- Relevant provider, policy, task registry, interactive contract/integration,
  settings and WhatsApp tests: **105 passed**, one dependency deprecation warning,
  **34.12 seconds**. Log: `2026-10-29-llm-typing-tests.log`.
- Final fact renderer typing: assert the non-null invariant already guaranteed
  by `validate_narrative` before translating a status value. Missing facts still
  fail validation, and no string/numeric fallback is introduced. Scoped mypy and
  Ruff pass. Fact, localization and explanation tests: **43 passed**, one
  dependency deprecation warning, **24.96 seconds**.
  Log: `2026-10-29-fact-typing-tests.log`.
