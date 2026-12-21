# Production remediation (batches 1–4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the audit's P1/P2 defects in sign-in, access lifecycle, dependencies/CI and platform safety, each with a regression test that failed first.

**Architecture:** Fix each defect where it lives. One new module (`app/core/member_access.py`) caches the per-request member check; one new router (`app/routers/team.py`) and one Settings tab carry team management; one migration (0048) carries the database changes.

**Tech Stack:** FastAPI, SQLAlchemy async, PostgreSQL 16 RLS, pytest + testcontainers, React + Vitest, uv, npm.

**Spec:** `docs/superpowers/specs/2026-12-15-production-remediation-design.md`

## Global Constraints

- Never bypass RLS in app code; migrations use `MIGRATION_DATABASE_URL`.
- Icons only from `frontend/src/components/ui/icons.tsx`.
- Fail honestly: no fabricated values; errors say what happened.
- Commit only if the owner asks; when committing, pathspec every commit (`git commit -m … -- <paths>`), never `git add -A`. The index holds the owner's staged deletion of `backups/backend.env.before-timeout`.
- Tests run under `APP_ENV=development` with Firebase disabled; toggle Firebase in a test with `monkeypatch.setattr(get_settings(), "firebase_project_id", "test-project")` and fake `auth.get_verifier`.
- Access-cache TTL 60 s. Auth-write limit 10 per minute per IP. Request cap 64 MiB on `/api/`; per-file cap stays 20 MB. Statement timeout default 120 000 ms.

## Review Focus

1. A Firebase token whose `email_verified` is absent (not `False`) must count as unverified → Task 1 test `test_session_refuses_email_link_when_verification_absent`.
2. If the member lookup itself fails (DB down), the request must not pass as if allowed → Task 5 test `test_member_check_failure_is_503`.
3. An owner demoting another owner while remaining owner must work; demoting the last active owner must not → Task 6 tests `test_owner_can_demote_other_owner`, `test_last_owner_cannot_be_demoted_by_admin_path`.
4. A webhook host whose DNS returns one public and one private address must be refused → Task 11 test `test_mixed_dns_answer_refused`.
5. A chunked upload with no `Content-Length` that exceeds the cap must get 413 → Task 10 test `test_chunked_body_over_cap_is_413`.

---

### Task 1: Session links by verified email only

**Files:** Modify `backend/app/routers/auth.py` (`session`). Test: `backend/tests/test_auth_hardening.py` (new).

- [ ] Write failing tests (Firebase toggled on, existing user row with `firebase_uid` NULL, verifier faked to return `{"uid": "attacker-uid", "email": <victim email>, ...}`):
  - `test_session_refuses_email_link_when_unverified` — `email_verified: False` → 401; `users.firebase_uid` still NULL.
  - `test_session_refuses_email_link_when_verification_absent` — no `email_verified` key → 401; nothing written.
  - `test_session_links_verified_email` — `email_verified: True` → 200; `firebase_uid == "attacker-uid"` (legitimate first link).
- [ ] Run `uv run pytest tests/test_auth_hardening.py -q` → first two FAIL (200).
- [ ] Implement: the email fallback lookup runs only when `identity.get("email_verified") is True` or Firebase is disabled (dev tokens carry the SANKET `puid`, so they never need it).
- [ ] Run → PASS; also `tests/test_auth.py tests/test_private_access.py tests/test_accept_invite.py`.

### Task 2: Signup never resets an existing Firebase password

**Files:** Modify `backend/app/core/firebase_auth.py` (add `create_user_if_absent`), `backend/app/routers/auth.py` (`signup`). Test: `test_auth_hardening.py`.

**Interfaces:** Produces `FirebaseVerifier.create_user_if_absent(*, email: str, password: str, display_name: str | None) -> str | None` — returns the new uid, or `None` when Firebase already has that email (no write).

- [ ] Failing test `test_signup_refuses_existing_firebase_account`: Firebase on, fake verifier whose `create_user_if_absent` returns `None` and whose `create_or_get_user` raises `AssertionError`; POST `/auth/signup` → 409 with detail containing "already has an account"; no tenant with that slug exists afterwards.
- [ ] Run → FAIL.
- [ ] Implement: signup calls `create_user_if_absent`; on `None` raise `ConflictError("This email already has an account. Sign in instead.")` before commit so the workspace rolls back.
- [ ] Run → PASS.

### Task 3: Dev login and dev auto-provisioning only in development

**Files:** Modify `backend/app/routers/auth.py` (`dev_login`, the two `sanket-dev` branches in `session`). Test: `test_auth_hardening.py`.

- [ ] Failing tests: `test_dev_login_404_in_staging` (`app_env="staging"` → 404); `test_session_does_not_auto_provision_in_staging` (staging + public signup on + Firebase fake identity → 401, no user row).
- [ ] Run → FAIL. Implement: gate on `settings.is_development` instead of `not settings.is_production`; fix the dev-login docstring. Run → PASS.

### Task 4: Auth-write rate-limit bucket

**Files:** Modify `backend/app/middleware/rate_limit.py`, `backend/app/config.py` (`rate_limit_auth_write_per_minute: int = 10`). Test: `backend/tests/test_rate_limit.py`.

**Interfaces:** `_AUTH_WRITE_PATHS: frozenset[str]` = signup, google-signup, accept-invite, sandbox-session, dev-login (all `/api/v1/auth/...`), POST only, enforced in the `ip_only=True` instance keyed `auth_write:{ip}`.

- [ ] Failing test `test_auth_write_bucket_limits_signup_per_ip`: app with the limit set to 2; three POSTs to `/api/v1/auth/signup` from one IP → third is 429 with `Retry-After`; a GET to `/api/v1/auth/config` is unaffected.
- [ ] Run → FAIL. Implement using the existing bucket helper (Redis Lua when present, in-process otherwise). Run → PASS with the rest of `test_rate_limit.py`.
- [ ] Set the limit high in `tests/conftest.py`'s `client` fixture only if existing auth tests trip it (record why).

### Task 5: Per-request member access check

**Files:** Create `backend/app/core/member_access.py`. Modify `backend/app/middleware/tenant_context.py`. Test: `backend/tests/test_member_access.py` (new).

**Interfaces:** Produces
- `MemberAccess` dataclass: `is_active: bool`, `role: str`, `tenant_status: str`.
- `async def load_member_access(db, *, user_id: uuid.UUID, tenant_id: uuid.UUID) -> MemberAccess | None` (60 s in-process TTL cache, max 50 000 entries).
- `def forget_member_access(user_id: uuid.UUID) -> None`.

- [ ] Failing tests (via `signed_in_workspace`): `test_deactivated_member_token_is_refused` (set `is_active=false`, `forget_member_access`, GET a gated route → 401); `test_suspended_workspace_token_is_refused` (`tenants.status='suspended'` → 402); `test_role_change_applies_before_token_refresh` (admin demoted to viewer in DB → POST to a write route → 403 viewer message); `test_member_check_failure_is_503` (monkeypatch `load_member_access` to raise → 503); `test_member_access_is_cached` (two requests → one lookup).
- [ ] Run → FAIL.
- [ ] Implement: after token verification in `dispatch`, load access (one query joining `users` and `tenants` inside `db.session(tenant_id)`); missing or inactive → 401 "Your access to this workspace has been removed."; status `suspended`/`cancelled` → 402 with `TenantSuspendedError`'s message; DB role replaces the token role before the viewer check; exception → 503 "Service temporarily unavailable".
- [ ] Run → PASS; run the full backend suite once (tokens for absent users now fail; fix such tests by creating the user, never by weakening the check).

### Task 6: Team members API

**Files:** Create `backend/app/routers/team.py`, `backend/app/schemas/team.py`. Modify `backend/app/main.py` (include ungated, next to invites). Test: `backend/tests/test_team.py` (new).

**Interfaces:** `GET /api/v1/team/members → TeamList{members: list[TeamMember]}`; `PATCH /api/v1/team/members/{user_id}` body `TeamMemberUpdate{role: Literal["owner","admin","analyst","viewer"] | None, is_active: bool | None}` → `TeamMember`. `TeamMember` = `id, email, full_name, role, is_active, last_login_at, created_at`. Uses `require_admin_db`, `audit.record`, `forget_member_access`, `get_verifier().revoke_refresh_tokens`.

- [ ] Failing tests: list returns only own workspace's members; viewer/analyst → 403; `test_cannot_change_self` → 409; admin cannot touch an owner or grant owner → 403; `test_owner_can_demote_other_owner` → 200; `test_last_owner_cannot_be_demoted_by_admin_path` → 409; deactivate writes audit `user.deactivate` and the member's next request is 401; reactivate over `max_users` → 409; unknown or other-tenant id → 404; works without a subscription.
- [ ] Run → FAIL. Implement. Run → PASS.

### Task 7: Settings → Team tab

**Files:** Create `frontend/src/api/team.ts`, `frontend/src/components/settings/TeamPanel.tsx`, `frontend/src/components/settings/TeamPanel.test.tsx`. Modify `frontend/src/pages/Settings.tsx` (tab `team`, owners and admins only), `frontend/src/types/api.ts`.

- [ ] Failing tests: renders members with role and status; changing a role calls `PATCH` and shows the new role; the signed-in user's own row has no controls; deactivate asks for confirmation then shows "Deactivated"; API error shows the server's message; pending invites listed with revoke.
- [ ] Run `npx vitest run src/components/settings/TeamPanel.test.tsx` → FAIL. Implement (reuse `invitesApi` and the onboarding invite form behaviour). Run → PASS; `npm run typecheck && npm run lint`.

### Task 8: Dependency upgrades

**Files:** `backend/uv.lock`, `backend/pyproject.toml` (only where a pin blocks a fix), `backend/ml/uv.lock`, `backend/ml/pyproject.toml`, `frontend/package-lock.json`, `frontend/package.json`.

- [ ] Backend: `uv lock --upgrade-package <pkg>` for each flagged package; re-export and re-run pip-audit → 0, or each remainder listed with reason.
- [ ] ML: same; if `mlflow` is only used for training, leave it and record the residual.
- [ ] Frontend: `npm audit fix` (no `--force`); re-run `npm audit --omit=dev`.
- [ ] Run all three suites; any failure is investigated (systematic-debugging), not pinned back silently.

### Task 9: Lint gate and CI workflows

**Files:** `backend/app/**` (ruff), `.github/workflows/backend-ci.yml`, `.github/workflows/deploy-pages.yml`, `.github/workflows/security.yml` as needed.

- [ ] `ruff check --fix app` then `ruff format app`; `ruff check app && ruff format --check app` → clean; backend suite green.
- [ ] backend-ci: `astral-sh/setup-uv`, `uv sync --frozen --extra dev`, `uv run …`; pip-audit from `uv export`.
- [ ] deploy-pages: run on `workflow_run` of `frontend-ci` with `conclusion == 'success'` (plus manual dispatch).
- [ ] Run bandit locally (`uvx bandit -r app ml/sanket_ml -ll -ii -x '**/tests/**'`); fix each High or justify with an inline `# nosec <ID> — reason`.

### Task 10: Request size limits

**Files:** Create `backend/app/middleware/body_limit.py`. Modify `backend/app/main.py`, `backend/app/config.py` (`max_request_bytes: int = 64 * 1024 * 1024`), `frontend/nginx.conf` (`client_max_body_size 64m;` in `location /api/`), `infra/kubernetes/base/ingress.yaml` (`proxy-body-size: "64m"`). Test: `backend/tests/test_body_limit.py`.

**Interfaces:** pure ASGI `BodyLimitMiddleware(app, max_bytes: int)`; applies to `/api/` paths.

- [ ] Failing tests: `test_declared_length_over_cap_is_413` (Content-Length over cap → 413 before the handler runs); `test_chunked_body_over_cap_is_413`; a normal upload under the cap still works.
- [ ] Run → FAIL. Implement (reject on header; count streamed bytes and send 413 once exceeded). Run → PASS.

### Task 11: Webhook destination safety

**Files:** Modify `backend/app/routers/webhooks.py` (create/update validation), `backend/app/services/webhooks.py` (`_try_deliver` connects to the checked IP with SNI/Host of the original name, `follow_redirects=False`, `trust_env=False`). Test: `backend/tests/test_webhook_destination.py`.

- [ ] Failing tests: saving `https://127.0.0.1/x`, `https://169.254.169.254/x`, `https://10.0.0.5/x` → 422; `test_mixed_dns_answer_refused` (getaddrinfo faked to one public + one private) → 422; delivery to an endpoint whose name now resolves private → no request sent, delivery records "destination not allowed" and schedules retry.
- [ ] Run → FAIL. Implement with `resolve_connector_host`. Run → PASS with `test_webhook_delivery.py`.

### Task 12: Migration 0048, partitions and helper grants

**Files:** Create `backend/alembic/versions/0048_usage_partitions_and_helper_grants.py`. Test: `backend/tests/test_partition_maintenance.py`.

- [ ] Failing tests (real DB): after migration, `SELECT * FROM sanket_maintain_partitions()` includes `usage_events`; `has_function_privilege('sanket_platform_read', 'sanket_ensure_monthly_partitions(regclass,int,int,date)', 'EXECUTE')` is false; `sanket_app` can execute `sanket_maintain_partitions()`; `sanket_ensure_monthly_partitions(..., 1000, ...)` raises.
- [ ] Run → FAIL. Implement: redefine `sanket_maintain_partitions` adding `usage_events` (monthly, back 2, ahead 3); cap lookback/lookahead (months ≤ 24, quarters ≤ 8); `REVOKE EXECUTE … FROM PUBLIC` on the three helpers; `GRANT EXECUTE ON FUNCTION sanket_maintain_partitions() TO sanket_app`; downgrade restores the previous definitions and grants.
- [ ] Run → PASS; migration round-trip `downgrade -1` / `upgrade head` on a throwaway DB.

### Task 13: Log hygiene

**Files:** Modify `backend/app/core/logging.py` (processor `redact_secrets`), `backend/app/core/database.py` (`hide_parameters=True`), the five `email=` log calls. Test: `backend/tests/test_log_redaction.py`.

**Interfaces:** `def redact_secrets(logger, method, event_dict) -> EventDict` replaces values of keys matching `password|secret|token|authorization|api_key|dsn|database_url` (case-insensitive) with `"[redacted]"`, recursively in dicts.

- [ ] Failing tests: processor redacts nested keys and leaves others; engine created with `hide_parameters`; no `log.*(…email=…)` remains in `app/` (grep-based test).
- [ ] Run → FAIL. Implement (log `user_id`/`tenant_id` instead of email). Run → PASS.

### Task 14: Statement timeout

**Files:** Modify `backend/app/config.py` (`db_statement_timeout_ms: int = Field(default=120_000, ge=0)`), `backend/app/core/database.py` (`session()` runs `set_config('statement_timeout', :ms, true)` when > 0). Test: `backend/tests/test_statement_timeout.py`.

- [ ] Failing test: with timeout 100 ms, `SELECT pg_sleep(1)` inside `db.session()` raises a query-canceled error; with 0 it succeeds.
- [ ] Run → FAIL. Implement. Run → PASS.

### Task 15: Liveness endpoint and probes

**Files:** Modify `backend/app/main.py` (`GET /livez` → `{"status": "alive"}`, no DB), `backend/app/middleware/tenant_context.py` (public path), `infra/kubernetes/base/backend.yaml` (liveness `/livez`, `timeoutSeconds: 3`; readiness `/health`, `timeoutSeconds: 3`). Test: `backend/tests/test_health.py` (extend or create).

- [ ] Failing test: `/livez` is 200 without auth and without touching the DB (DB healthcheck monkeypatched to raise).
- [ ] Run → FAIL. Implement. Run → PASS.

### Task 16: Full verification

- [ ] `cd backend && uv run pytest -q -p no:cacheprovider` → all pass.
- [ ] `cd backend && uv run ruff check app && uv run ruff format --check app`.
- [ ] `cd backend/ml && .venv/Scripts/python.exe -m pytest -q`.
- [ ] `cd frontend && npm run typecheck && npm run lint && npx vitest run && npm run build`.
- [ ] pip-audit / npm audit re-run; results into the report.
- [ ] `superpowers:requesting-code-review` over the diff; fix findings.
