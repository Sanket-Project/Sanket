# Production remediation, batches 1–4: design

Approved 2026-12-15 ("Yes, start fixes") from §K of
`docs/audit/2026-12-15-production-readiness/REPORT.md`. Batch 5 (rotating the
public secrets, pushing) and batch 6 (admin console, deploy) are out of scope
until the owner authorizes them.

## Intent

Close the audit's P1 and P2 defects that need no owner-only action, so the
codebase is safe to put in front of real customers once an environment exists.
Anti-goal: changing working behaviour beyond what each fix requires, or
breaking the 3,074 existing tests.

## Approaches considered

- **Per finding, smallest fix in place, test first (chosen).** Each defect is
  fixed where it lives, with a regression test that fails first. Reviewable,
  low blast radius.
- **Auth rewrite around a session table.** Would solve revocation centrally
  but changes the auth contract and the frontend. Too large for a hardening
  pass, and the admin-console spec already designs platform-side revocation.
- **Defer access lifecycle to the admin console (M3).** Leaves customers unable
  to offboard staff for weeks. Rejected: customer self-service is a different
  need from staff tooling.

## Batch 1: sign-in hardening

- `/auth/session` links a Firebase identity to an existing user **by email only
  when the token's `email_verified` is true**. Unverified: 401, nothing
  written. Linking by uid or `puid` is unchanged.
- `/auth/signup` never resets a password. If Firebase already has that email,
  answer 409 ("sign in instead"), and leave the new workspace uncreated.
- `/auth/dev-login` and the `sanket-dev` auto-provisioning work only when
  `APP_ENV=development` (today: anything but production).
- The rate limiter gets an **auth-write bucket**: 10 requests per minute per IP
  on signup, google-signup, accept-invite, sandbox-session and dev-login.
- Full "verify before use" for password accounts needs a verification-email
  flow in the SPA. That is a product change, noted as open, not built here.

## Batch 2: team access lifecycle

- New ungated router `/api/v1/team` (offboarding must work without a paid
  plan), owner or admin only, role checked against the database:
  - `GET /team/members`: id, email, name, role, active, last sign-in, joined.
  - `PATCH /team/members/{id}` with `role` and/or `is_active`.
  - Rules: you can't change yourself; only an owner can grant, remove or touch
    the owner role; the last active owner can't be demoted or deactivated;
    reactivating respects the seat limit; assignable roles are owner, admin,
    analyst, viewer.
  - Every change writes an audit row, revokes the member's Firebase refresh
    tokens and clears the access cache entry.
- **Per-request access check** in `TenantContextMiddleware`: after the token
  verifies, read the member's `is_active`, role and the workspace status
  (one indexed query, cached 60 s per user in-process). Inactive or missing
  member: 401. Suspended or cancelled workspace: 402. A changed role takes
  effect from the database, not the token.
- **Settings → Team tab** (owners and admins): a members table with a role menu
  and deactivate/reactivate action, plus the pending-invite list and invite
  form already used in onboarding.

## Batch 3: dependencies and CI

- Upgrade locked backend, ML and frontend dependencies to versions without
  known advisories where a fixed version exists; record the rest.
- `ruff check --fix` and `ruff format` over `backend/app` so CI's lint gate passes.
- `backend-ci` installs from `uv.lock`; `deploy-pages` runs only after the
  frontend checks pass; the weekly security workflow passes on this tree.
- GitHub settings (branch protection on `main`, default branch `main`) are
  listed for the owner to apply.

## Batch 4: platform safety

- nginx `client_max_body_size` on `/api/` and the ingress body size match the
  app's request cap.
- App-level request-size guard returns 413 before a multipart body spools.
- Outbound webhooks: refuse non-public destinations when an endpoint is saved
  and again at delivery, connecting to the checked IP (reuse
  `integrations/network_safety`).
- Migration 0048: maintain `usage_events` partitions; revoke `EXECUTE` on the
  partition helpers from `PUBLIC` (grant `sanket_maintain_partitions` to
  `sanket_app` only); bound lookahead.
- Logging: a redaction processor for secret-looking keys; SQLAlchemy
  `hide_parameters=True`; emails out of log lines.
- Database `statement_timeout` per transaction (configurable, default 120 s).
- `/livez` (process only) for liveness; readiness stays on `/health`; probe
  timeouts set.

## Left to the builder

Exact copy, cache implementation details, file layout, test names.
