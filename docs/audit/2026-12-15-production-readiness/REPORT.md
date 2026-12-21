# SANKET production-readiness audit, 15 December 2026

Audited tree: `feat/platform-admin-console-v2` at `af50adc` plus the uncommitted
working tree (431 changed paths). Raw command output is in `evidence/`.

**Nothing in the product code was changed by the audit itself.** Sections A–J
describe the tree as audited. After the owner approved remediation batches 1–4
(§K), they were implemented the same day, test-first and uncommitted; the
results, what is still open, and the re-scored areas are in §L. Batch 5
(credential rotation, removing the file from `main`) was approved and done the
same evening. On 16 December, at the owner's request, Razorpay was removed
from the product entirely (§L, "Razorpay removed"), so the last leaked value
no longer configures anything in SANKET. Batch 6 (admin console, deploy) still needs the
owner's explicit go.

---

## A. Executive summary

**Verdict: NOT production-ready. No-go for real customers until the P0 and the
P1 items in §I are closed.**

The engineering core is strong and well tested. Every test suite is green:
backend 1,841 tests, ML 225, frontend 1,008. The forecasting and replenishment
logic is careful, honest about uncertainty and free of the leakage problems
fixed in October. Row-level security is consistently applied and, where it
matters, provably confines the application role.

What blocks production is everything around that core:

1. **Live secrets are public (P0).** `backups/backend.env.before-timeout` is
   still on the public `origin/main`. Its `JWT_SECRET`, `ML_SERVICE_TOKEN`,
   `RAZORPAY_KEY_SECRET` (test mode) and `RAZORPAY_WEBHOOK_SECRET` still equal
   the values in use today (hash comparison, values never printed). With that
   JWT secret anyone can mint a token for any workspace and any role on any
   non-production deployment that uses it.
2. **Two account-takeover paths appear once Firebase is switched on**, which
   production requires: sign-in links accounts by an unverified email, and
   public signup can overwrite an existing Firebase account's password.
3. **Access can't be taken away.** There is no way for a customer to remove a
   member or change a role, and suspension or deactivation does not end
   sessions that are already open.
4. **The admin portal is about 10% built** (sign-in only). Its full design and
   eight-milestone plan are already approved.
5. **There is no production environment.** Nothing is deployed, so hosting,
   TLS, backups, monitoring and recovery cannot be verified. Release gates
   don't hold either: no branch protection, CI would fail today, and the weekly
   security scan has failed every week since 2 November unnoticed.
6. **Known-vulnerable dependencies:** backend 44 advisories (15 in `pyjwt`,
   which verifies tokens), frontend 21 (1 critical), ML image 225.

## B. Architecture assessment

```
Browser ──► nginx (SPA, CSP, gzip) ──/api──► FastAPI backend ──► PostgreSQL 16 (+pgvector, RLS)
              │                                │   │  ▲
              └──/ml──► ML inference API ◄──────┘   │  └── arq worker, release-worker (Redis queue)
                        (Chronos-2 zero-shot)       ├──► Redis (rate limit, cache, leader lease, pub/sub)
                                                    ├──► Firebase Auth (prod) / HS256 dev tokens (non-prod)
                                                    ├──► Razorpay, Shopify, WooCommerce, SQL sources, LLM provider
                                                    └──► Prometheus /metrics → Grafana; structlog JSON → stdout
```

- **Backend:** FastAPI, 37 routers under `/api/v1`. Middleware order, outer to
  inner: CORS, security headers, metrics, per-IP rate limit, usage metering,
  region router, tenant context (auth), per-user rate limit, idempotency.
- **Tenancy:** every session runs `set_config('app.current_tenant_id', …, true)`.
  RLS policies use `current_tenant_id()`. The legacy bypass is neutralised
  (`bypass_rls()` returns `false`). Pre-tenant lookups and cross-tenant admin
  reads go through narrow SECURITY DEFINER functions owned by NOLOGIN roles.
- **Paywall and industry scope** are applied once at `include_router`, so new
  endpoints inherit them.
- **Schema:** 49 Alembic revisions apply cleanly to an empty database, with a
  single head, `0047` (`evidence/alembic-upgrade-fresh.log`).
- **Weaknesses:** `/health` doubles as liveness and readiness. There is no
  error tracking. Docs describe a JWT/refresh-token model that Firebase has
  since replaced (`docs/ARCHITECTURE.md`). The deploy target is undecided:
  Kubernetes/GKE manifests exist, but the chosen host is a single Oracle VM.

## C. Audit results by area

Status key: **PASS** verified with evidence · **PARTIAL** works with listed
gaps · **FAIL** a defect that blocks production · **NOT VERIFIED** needs access
or an environment that doesn't exist.

| # | Area | Status | What was checked and found |
|---|---|---|---|
| 1 | Discovery and architecture | PASS | Full map above. Dead code was already swept on 30 Nov (21.5k lines). Duplicate unversioned `/api/create-order` and `/api/verify-payment` remain (P3). |
| 2 | Frontend | PARTIAL | Typecheck pass, lint 0 errors and 7 warnings, 1,008/1,008 unit tests, build passes (chunks over 500 kB). No XSS sinks (`dangerouslySetInnerHTML`, `eval`). Strict CSP in nginx. Error boundary present. Responsive, accessibility and browser checks were not re-run in this audit; the last live walk was 2 Dec. |
| 3 | API and backend logic | PARTIAL | 1,841/1,841 tests. Validation errors never echo input. Every `limit` query parameter has an upper bound. Webhook HMACs (Razorpay, Shopify) are verified. Gaps: unbounded multipart spooling before size checks, and outbound webhook SSRF hardening (§I). |
| 4 | Database and storage | PARTIAL | Clean migration chain, partition maintenance, PgBouncer-safe settings. Gaps: `usage_events` partitions end Dec 2027 with nothing extending them; no `statement_timeout`; partition helpers executable by any role. Uploads are parsed in memory, not stored as files, so bucket, signed-URL and lifecycle checks don't apply. |
| 5 | Authentication and authorization | FAIL | Two Firebase-mode takeover paths; no member removal or role change; sessions survive suspension and deactivation; email verification never enforced. Good: argon2id, lockout on password login, viewer write-deny in middleware, industry header can only agree with the token. |
| 6 | Security, RLS and data protection | FAIL (P0) | Public live secrets. RLS itself **passes** (below). |
| 7 | Rate limiting, caching, CDN | PARTIAL | Per-IP limit before auth, per-user limit after, heavy-endpoint fail-closed, Redis Lua atomic window, trusted-proxy-aware IP. Gaps: no dedicated limit on signup, invite acceptance or sandbox session; no CDN (none deployed). Static assets are immutable-cached; API responses aren't shared-cacheable. |
| 8 | Cloud and infrastructure | NOT VERIFIED | No environment exists. Kubernetes manifests are good on paper (non-root, read-only root filesystem, limits, HPA, PDB, CNPG three-node cluster with PITR). Oracle single-VM plan has no backup job. |
| 9 | Scalability and performance | PARTIAL | Load test below: no errors, but single-process ceilings are low without the Redis cache. |
| 10 | CI/CD | FAIL | No branch protection on `main`. Default branch is `codex/ai-phase-2`. Backend CI would fail today (2 ruff errors, 118 files unformatted, pip-audit). Weekly `security` run red since 2 Nov. Pages deploy doesn't wait for tests. CI installs with `pip` instead of the `uv.lock` set. |
| 11 | Logging and observability | PARTIAL | Request ID bound to every log line, JSON logs, Prometheus metrics behind a token, alert rules exist. Gaps: no redaction processor; SQL parameters reach error logs; emails logged; no error tracking or uptime check. |
| 12 | Availability and DR | NOT VERIFIED | `docs/DISASTER_RECOVERY.md` describes CNPG PITR with weekly drills, but nothing runs it. The liveness probe is DB-backed (cascade risk). |
| 13 | Admin portal | FAIL | See §F. |
| 14 | Forecasting and supply chain | PASS with documented limits | See §G. |
| 15 | Automated testing | PASS for the suites that exist | 3,074 tests green. No coverage gate. Playwright not run in this audit. |

### RLS verification (real Postgres, migrated to head)

- 45 tables carrying `tenant_id` have RLS **enabled and forced**, each with at
  least one policy.
- The four partitioned parents (`historical_sales`, `forecast_results`,
  `trend_signals`, `usage_events`) are enabled but not forced. The partitions
  themselves have no RLS. **Not exploitable:** `sanket_app` has no grants on
  any partition, only on the parents (P3, defence in depth).
- All `USING (true)` policies are bound to NOLOGIN roles. No login role is a
  member of any of them.
- `sanket_correct_sale` and `sanket_dedupe_sales` are superuser-owned definer
  functions, but each refuses to run without a tenant and filters on
  `current_tenant_id()` with a pinned `search_path` (P3: move ownership off
  `postgres`).
- No application code bypasses RLS or uses the migration URL.

### Load test (in-process, real app and Postgres, synthetic tenant)

400 SKUs and 48,800 synthetic sales rows in a throwaway container. One event
loop, roughly one uvicorn worker, no Redis cache, Windows dev machine.
15 seconds per step. **0 errors in about 16,000 requests.**

| Endpoint | 10 concurrent: req/s, p95 | 50 concurrent | 100 concurrent |
|---|---|---|---|
| `/health` | 94, 130 ms | 107, 1.2 s | 198, 684 ms |
| `/api/v1/skus?limit=50` | 81, 177 ms | 69, 1.5 s | 86, 1.7 s |
| `/api/v1/analytics/sales/summary` | 35, 359 ms | 35, 1.8 s | 35, 4.5 s |
| `/api/v1/forecasts/board` | 19, 674 ms | 18, 3.4 s | 30, 5.4 s |

It degrades by queueing, never by erroring. Capacity scales with workers and
replicas, and `docs/PERFORMANCE.md` measured a 66–109× gain from the Redis
response cache on repeated reads. For the planned 2-worker Oracle VM, expect
roughly 70 uncached summary loads per second before latency climbs.

## D. Security assessment

| Topic | Status | Notes |
|---|---|---|
| Authentication | FAIL | P1-1, P1-2 (takeover paths, Firebase mode); P2-9 email verification. |
| Authorization | FAIL | P1-3: no member removal or role change; sessions outlive suspension. RBAC and viewer write-deny work. |
| RLS and tenant isolation | PASS | Verified in the catalog above; 1,841 backend tests include isolation suites. |
| API security | PARTIAL | HMAC webhooks, size caps, validation-error scrubbing, CORS allow-list, no cookies (so no CSRF surface). P2-1 webhook SSRF. |
| Storage security | N/A | No object storage; files are parsed in memory and not kept. |
| Secrets | FAIL (P0) | Public live secrets. Production config refuses weak secrets; it doesn't know about leaked ones. |
| Dependencies | FAIL | 44 / 21 / 225 advisories (backend, frontend, ML). |
| Headers and CSP | PASS | Strict API CSP; SPA CSP, HSTS, COOP, frame denial in nginx. |
| Audit trail | PASS | Append-only `audit_log` (rules block UPDATE and DELETE); fail-closed platform audit. |

## E. Infrastructure assessment

| Topic | Status |
|---|---|
| Hosting, DNS, TLS | NOT VERIFIED: nothing deployed. Oracle Always Free is chosen; deploy work is on hold at your request. |
| Compute sizing | Kubernetes: backend 3–20 replicas, ML 2–8. Oracle VM: 2 ARM cores / 12 GB fits an estimated 4–6 GB footprint; CPU is the limit. |
| Database | Kubernetes: CNPG three-instance cluster with sync replica and PgBouncer. Compose/VM: single Postgres container, no backup job. |
| Backups and DR | Kubernetes CronJobs for backup, validation and partitions exist on paper. No restore has been drilled against real data in any environment. |
| Monitoring | Prometheus rules and Grafana dashboards exist; no alert routing or receiver configured; no external uptime check. |
| Request limits | nginx `/api/` has no `client_max_body_size` (1 MB default) → uploads over 1 MB fail with 413 on the compose/VM path (P1-9). Ingress allows 10 MB against the API's 20 MB. |

## F. Admin portal assessment

Built (M1, tasks 1.1–1.15, committed): platform roles and principals with MFA;
an append-only platform audit mirrored to the tenant log; column-pinned
cross-tenant read functions (tenants, users, jobs, models, usage, API metrics,
integrations, subscriptions, search); a per-minute API metrics table;
`GET /api/v1/admin/me` and `POST /api/v1/admin/session`.

Not built: everything a person would see or use. There is no console UI and no
customer, store/product, forecasting-ops, ingestion, infrastructure-health,
security, integrations, configuration, reporting or action endpoints. Data-flow
verification (database → service → API → screen) is therefore only possible
for `/me` today, and it passes its tests.

The approved spec (`docs/superpowers/specs/2026-11-27-platform-admin-console-design.md`)
already covers every area the brief lists, including suspension with token
revocation (M3), user and role management (M3), jobs and models (M5–M6) and an
isolation suite (M7). The right path is to resume that plan at Task 1.16, not
to design a second console.

## G. Forecasting and supply-chain assessment

| Topic | Status | Evidence |
|---|---|---|
| Pipeline | PASS | Chronos-2 zero-shot serving; trained models stay offline until promoted; ML 225/225 tests. |
| Evaluation | PASS with limits | Prospective runs and backtests are labelled apart. Baselines use only pre-origin history. MASE uses training scales. `as_of_verified: false` is disclosed. Real-client accuracy is still unproven: the only full diagnostic used simulated data (Oct report). |
| Data quality | PASS | Atomic invalid imports; ambiguous dates need review; unknown coverage is excluded rather than treated as zero. |
| Inventory optimisation | PASS | `decision_engine.plan_inventory`: order-up-to over lead time plus review period; demand and lead-time variance combined; cost-based service level floored at the workspace target; MOQ rounding; shelf-life caps; warnings when inputs are missing. |
| Transfers and multi-store | PASS (tests) | Location forecasting, allocation and transfer suites pass. Not re-derived by hand in this audit. |
| Open | — | Interval calibration, promotions and price covariates, workspace time zones, automated drift and retraining (carried from the October report). |

## H. Testing results (this audit)

| Suite | Result | Log |
|---|---|---|
| Backend pytest (testcontainers Postgres) | **1,841 passed**, 0 failed, 11 min 7 s | `backend-pytest-baseline.log` |
| ML pytest | **225 passed** | `ml-pytest.log` |
| Frontend vitest | **1,008 passed**, 159 files | `frontend-vitest.log` |
| Frontend typecheck / lint / build | pass / 0 errors, 7 warnings / pass | `frontend-*.log` |
| Backend ruff / format | **2 errors / 118 files would reformat** | `backend-ruff*.log` |
| pip-audit backend / ML | **44 / 225 advisories** | `backend-pip-audit.log`, `ml-pip-audit.log` |
| npm audit (production deps) | **21 (1 critical, 11 high)** | `frontend-npm-audit-prod.log` |
| Fresh migration to head | pass, single head 0047 | `alembic-upgrade-fresh.log` |
| RLS catalog inspection | pass (see §C) | inline |
| Concurrency load test | 0 errors / about 16k requests | `loadtest-results.jsonl, loadtest.py` |
| Secret scan (tracked files) | no live keys in the tree; public history file **still live** | inline |

Not run: Playwright E2E, mypy, coverage measurement, a live browser walk,
anything against a deployed environment.

## I. Outstanding issues

| ID | Sev | Issue | Business impact | Fix | Needs you |
|---|---|---|---|---|---|
| P0-1 | P0 | Live secrets (JWT, ML token, Razorpay test secret and webhook secret) public on `origin/main` | Anyone can forge any workspace's session on a non-prod deploy using them, call the ML API, forge Razorpay test webhooks | Rotate all four; delete the file on `main`; add the leaked values to the config's refuse-list | **Yes**: rotation and push |
| P1-1 | P1 | `/auth/session` links a Firebase login to an existing user by unverified email | Takeover of any user without a Firebase account yet, e.g. every existing user on Firebase go-live | Link by email only when `email_verified` is true | — |
| P1-2 | P1 | Public `/auth/signup` resets the password of an existing Firebase account | Takeover of an abandoned Google sign-in; hijack of a shared Firebase identity | Never reset; if the Firebase user exists, ask them to sign in | — |
| P1-3 | P1 | No member removal or role change; open sessions survive deactivation and suspension | Ex-employees keep access; suspension doesn't bite | Team management (change role, deactivate, revoke sessions, last-owner guard) plus a cached per-request active-user and workspace check | Design approval |
| P1-4 | P1 | Known-vulnerable dependencies (`pyjwt` ×15, axios, websocket-driver critical, …) | Exploitable library bugs on the auth path | Lock upgrades to fixed versions; re-run all suites | — |
| P1-5 | P1 | Release gates don't hold | A broken or vulnerable build can reach production silently | Branch protection on `main`; default branch to `main`; make CI green (format, ruff, audit); fix or retire the weekly scan; Pages deploy needs CI | **Yes**: GitHub settings |
| P1-6 | P1 | Admin portal about 10% built | No operational visibility or control over customers | Resume the approved plan at M1 Task 1.16 | Go-ahead |
| P1-7 | P1 | No production environment, backups or monitoring | Can't serve customers; no recovery | Decide the target (Oracle VM), then deploy with nightly `pg_dump` plus off-box copy, a restore drill, uptime check and alerts | **Yes**: account and go |
| P1-9 | P1 | nginx 1 MB body limit on `/api/` | Sales uploads over 1 MB fail with 413 on the compose/VM path | `client_max_body_size 21m`; ingress to 21m | — |
| P2-1 | P2 | Outbound webhooks accept private, loopback and metadata addresses (https only; cert-verified; no redirects) | Limited SSRF; response body stored | Reuse `network_safety` with pinned public IPs | — |
| P2-2 | P2 | `usage_events` partitions stop at 2027-12 and are not maintained | Metering and admin usage break on 1 Jan 2028 | Add monthly maintenance for `usage_events` | — |
| P2-3 | P2 | Partition helpers are superuser definer functions, EXECUTE to PUBLIC, unbounded | Any DB role could create unbounded partitions (DoS) | Revoke from PUBLIC; cap lookahead | — |
| P2-4 | P2 | Logs: no redaction; SQL parameters and emails in logs; no error tracking | Customer data in logs; blind to exceptions | Redaction processor; `hide_parameters=True`; hash emails; Sentry-compatible hook (off unless a DSN is set) | — |
| P2-5 | P2 | No `statement_timeout` or idle-transaction timeout | A runaway query pins connections | Set both per connection (configurable) | — |
| P2-6 | P2 | Liveness probe hits DB-backed `/health` | DB blip or load leads to mass restarts | Add `/livez` (process only); probes: liveness `/livez`, readiness `/health` with timeouts | — |
| P2-7 | P2 | Multipart bodies spool fully before size checks | Disk-filling uploads | Request-size guard middleware on upload paths plus the nginx limit | — |
| P2-8 | P2 | Low uncached single-process throughput | Slow pages at scale | Ensure Redis cache in every deploy; size workers; add the load test to `benchmarks/` | — |
| P2-9 | P2 | Email verification never enforced | Unverified identities act as real ones | Require `email_verified` for password accounts before session | Policy call (small) |
| P2-10 | P2 | `dev-login` works in staging; staging auto-provisions any identity as admin of `sanket-dev` when signup is on | A weaker staging | Gate dev-login and auto-provision to `development` only | — |
| P2-11 | P2 | No dedicated rate limit on signup, invite accept, sandbox | Workspace-creation spam | Per-IP bucket of 10/min on those paths | — |
| P2-12 | P2 | ML image carries `mlflow`'s vulnerable tree | Larger attack surface | Move mlflow to an optional training extra; upgrade the rest | — |
| P3 | P3 | Partition parents not FORCE-RLS; superuser-owned sales functions; non-constant-time ops-token compare; unbounded client `X-Request-ID`; unversioned billing aliases; public ML `/metrics`; lint warnings; large chunks; stale ARCHITECTURE.md | Hygiene | Batch cleanup | — |

## J. Scorecard

| Area | Score /10 | Area | Score /10 |
|---|---|---|---|
| Frontend | 7 | Infrastructure | 3 (nothing live) |
| Backend | 8 | Cloud and compute | 2 (not deployed) |
| APIs | 7 | CI/CD | 3 |
| Database | 7 | Performance | 6 |
| Storage | n/a | Scalability | 6 (design), unproven live |
| Authentication | 4 | Monitoring | 4 |
| Authorization | 5 | Availability | 2 |
| Security | 3 (P0) | Disaster recovery | 2 |
| RLS | 9 | Admin portal | 1 |
| Forecasting engine | 7 | Supply-chain optimisation | 8 |
| Automated testing | 7 | | |

**Overall: 4/10, not production-ready.** The code quality is closer to 7–8. The
score is held down by the leaked secrets, the auth gaps, the missing admin
portal and the absence of any operated environment. Closing P0, P1-1 to P1-5
and P1-9 (a rough estimate of a few days, not measured) would make the
codebase ready to deploy to staging. P1-6 (admin console, multi-week) and P1-7 (an operated
environment) decide when real customers can go live.

## K. Remediation design (batches 1–5 approved and done; see §L)

Each batch is TDD (failing test first), ends with the full backend, ML and
frontend suites, and is kept uncommitted unless you ask for commits.

1. **Auth hardening** (P1-1, P1-2, P2-9, P2-10, P2-11): email-verified linking
   only; signup never resets passwords; dev-login and auto-provisioning limited
   to `development`; tight per-IP limits on public auth writes.
2. **Access lifecycle** (P1-3): owner/admin Team endpoints and UI to change a
   role or deactivate a member, with a last-owner guard, Firebase token
   revocation and audit entries. Middleware checks that the user is still
   active and the workspace isn't suspended, cached for 60 s per user (Redis
   when present, in-process otherwise) so the hot path stays fast.
3. **Dependencies and CI** (P1-4, P1-5, P2-12): lock upgrades; ruff format and
   fixes; CI installs from `uv.lock`; Pages deploy depends on CI; security
   workflow green. GitHub settings (branch protection, default branch) are
   listed for you to apply, or applied by me if you say so.
4. **Platform safety** (P1-9, P2-1 to P2-7): nginx and ingress body limits,
   webhook destination checks, a migration 0048 for `usage_events`
   maintenance and helper revocation, log redaction and `hide_parameters`,
   DB timeouts, `/livez` and probe changes, an upload size guard.
5. **Secrets** (P0-1), only with your authorization: rotate the four values,
   remove the file from `main`, add a leaked-value refusal test.
6. **Then** resume the admin console plan at Task 1.16 (P1-6), and the Oracle
   deploy with backups and monitoring when you say go (P1-7).

## L. Remediation results, 15 December 2026 (batches 1–4)

The owner approved batches 1–4. Design:
`docs/superpowers/specs/2026-12-15-production-remediation-design.md`. Plan:
`docs/superpowers/plans/2026-12-15-production-remediation.md`.

Every fix was written test-first: each test was run and seen to fail before the
change was made. A fresh reviewer then read the whole change. Its seven
must-fix findings were each fixed the same way. **Nothing is committed or
pushed.**

### Status of each issue

| ID | Status | What changed, and the evidence |
|---|---|---|
| P0-1 | **Fixed in the product** | Batch 5, 15 December: three of the four values rotated, the file deleted from `main`, and every published value refused outside development. 16 December: Razorpay removed, so the fourth value is used nowhere. **Housekeeping:** the test key stays valid at Razorpay until you revoke it there. See "Batch 5" and "Razorpay removed" below. |
| P1-1 | Fixed | An account is linked by email only when Firebase says the email is verified (`test_auth_hardening.py`). |
| P1-2 | Fixed | Signup only creates accounts and never resets one. If signup fails after creating the Firebase account, that account is deleted, so a retry is not locked out (`test_auth_hardening.py`). |
| P1-3 | Fixed | Settings has a Team panel and endpoints. Owners and admins can change roles and deactivate or reactivate members. A last-owner guard, Firebase session revocation and audit entries are included. Every request, and the live-updates socket, re-checks that the member is active and the workspace isn't suspended (cached 60 s per server). A removed member is told why and signed out, not shown "Session expired" (`test_team.py`, `test_member_access.py`, `test_websocket_access.py`, `TeamPanel.test.tsx`, `client.test.ts`). |
| P1-4 | Fixed for backend and ML | pip-audit: backend 44 → 0, ML 225 → 0 (re-run today). Frontend production advisories: 21 → 12, with the critical one gone; the react-router 7 upgrade (done in a follow-up session) cleared 2 of them. The other 12 are the firebase chain (needs firebase 13) and exceljs (no fixed release); exposure was checked for each. |
| P1-5 | Partly | CI installs exactly what `uv.lock` pins. Ruff and format checks are clean. The audit step works. Tests no longer wait on type-checking. Pages deploys only after a green frontend CI on `main`. The 44 older mypy errors were fixed in a follow-up session, type-only, so the type-check job should now pass (`mypy app` reports 0 errors locally). **Still open:** branch protection and the default branch are your GitHub settings; the weekly secret scan stays red until the leaked commit's findings go in `.gitleaksignore`, which should wait until the Razorpay key is regenerated. |
| P1-6, P1-7 | **Open** | Batch 6: the admin console and the deploy. |
| P1-9 | Fixed | nginx and ingress accept 65 MB, and the app caps requests at 64 MiB. |
| P2-1 | Fixed | A webhook URL must be public https, checked when saved and at every delivery. Delivery connects to the address that was checked, so DNS rebinding can't redirect it. Redirects and proxy settings are ignored (`test_webhook_destination.py`). |
| P2-2, P2-3 | Fixed | Migration 0048 maintains `usage_events` partitions monthly. It revokes the partition helpers from PUBLIC and caps their lookahead. Tested on a fresh database, up and down. |
| P2-4 | Mostly | Logs redact secrets, SQL parameters are hidden, and emails are no longer logged. Emails were removed rather than hashed, because a hashed email can be guessed. **Open:** no error-tracking hook; the development WhatsApp console logger records phone numbers and message text. |
| P2-5 | Fixed | Every transaction gets a 120 s statement timeout and a 5-minute idle-transaction timeout. Waiting for an import, forecast or release lock is exempt, so queued jobs aren't cancelled (`test_statement_timeout.py`). |
| P2-6 | Fixed | New `/livez` endpoint never touches the database. Liveness uses `/livez`, readiness uses `/health`, both with timeouts. |
| P2-7 | Fixed | Uploads over 64 MiB get a 413 before they are parsed, whether or not they declare their size (`test_body_limit.py`). |
| P2-8 | Open | Throughput work was not in batches 1–4. |
| P2-9 | Partly | An unverified email can't be linked to an account or used for Google signup. Password accounts still aren't required to verify an email address; that needs a verification flow (your policy call). |
| P2-10 | Fixed | Dev sign-in and automatic account creation work only in `development`. |
| P2-11 | Fixed | Signup, invite acceptance and the sandbox share a limit of 10 per minute per IP. |
| P2-12 | Fixed | `prefect` was removed from the ML image (nothing used it) and `mlflow` upgraded. ML advisories are 0. |
| P3 | Open | Hygiene batch, not started. |

### Verification

- Backend full suite: 1,946 passed, 0 failed (15 min), after Razorpay was
  removed on 16 December (Razorpay tests deleted, provider-free tests added).
  1,949 passed after Batch 5 (1,933 after
  the two walk-through fixes, 1,930 before them). Real PostgreSQL 16 in
  Docker, migrated to head.
- ML suite: 225 / 225.
- Frontend: typecheck clean; 1,020 / 1,020 unit tests after the react-router 7
  upgrade (1,018 before it); lint clean on changed
  files (7 older warnings elsewhere); production build OK.
- Ruff, ruff format and bandit (medium and above): clean.
- pip-audit: backend 0, ML 0. npm production audit: 12 (6 high, 6 moderate,
  0 critical) after the react-router 7 upgrade.
- mypy: 0 errors (after the follow-up session's type-only fixes).
- **Signed-in walk-through (15 December, after migrating the dev database to
  0048):** the database was backed up first
  (`backups/sanket_recovered_20261026-pre0048-20261215.dump`, git-ignored). 0048
  ran cleanly: the usage_events rows were unchanged, 36 monthly partitions were
  in place, `sanket_app` can run partition maintenance and `sanket_scheduler`
  cannot. The stack started on the alternate ports (API 8020, ML 8002, web 5180)
  and reported `database.migration_check.ok` for 0048. Signed in as the dev
  owner and opened all 15 pages in the sidebar, plus the Team tab and one SKU
  group view. Every page loaded, with 0 failed API calls among 50 and no
  browser console errors. On the SKU board,
  ticking a filter from page 3 sent `offset=0&needs_action=true`, so the
  react-router 7 fix holds. The Team panel lists all three members with role
  and deactivate controls. Nothing was changed in the data. The walk found two
  new issues, both since fixed (item 9 below).
- **Not run:** Playwright end-to-end tests (Chromium is not installed) and
  anything against a deployed environment, because none exists.

### Still open before real customers

1. **P0-1 housekeeping:** SANKET no longer uses Razorpay, but the leaked
   **test** key stays valid at Razorpay until you revoke it in the Razorpay
   dashboard. After that, list the leaked commit's findings in
   `.gitleaksignore` so the weekly scan goes green.
2. **Paid plans are switched on by hand.** With no payment provider, a paid
   plan after the trial is a database update until the admin console (Batch 6)
   can do it.
3. **P1-6 admin console and P1-7 production environment (Batch 6).**
4. **Your GitHub settings:** branch protection on `main`, default branch
   `main`.
4. **Type errors:** fixed (0 mypy errors), uncommitted.
5. **react-router 7:** upgraded, uncommitted. It cleared only 2 of the 14
   frontend advisories, not most of them as this report first said. The other
   12 are the firebase chain (firebase 13) and exceljs (no fixed release).
   One visible change: when moving between pages, the old page stays up until
   the next one has loaded, instead of flashing a skeleton. Checked signed in
   on 15 December (see Verification).
6. **Firebase console:** turn off client-side email/password sign-up. Accounts
   are all created by the server, and this stops someone pre-registering a
   stranger's email.
7. **Capacity:** load-test a few concurrent 64 MB imports against the 1 GiB
   pod memory limit.
8. **Smaller follow-ups found in review:**
   - A rare race can keep a removed member in for up to 60 s on one server.
   - The manual webhook-retry client honours proxy settings.
   - Log redaction misses a few key names.
   - Cancelled workspaces get a confusing message.
   - Seat limits can be exceeded by simultaneous requests.
   - The auth rate limit needs the real client IP behind the load balancer.
   - Staging without Firebase should refuse to start.
   - The 413 response lacks the request ID.
   - TeamPanel copy promises instant sign-out.
   - Owner-role changes need a confirmation.
   - Accept-invite has no Firebase cleanup on failure.
9. **Found in the signed-in walk-through, fixed 15 December (uncommitted):**
   - **Sign-in tokens were written to the server log (security).** Browsers
     pass the token in the live-updates socket's URL (`/ws?token=…`), and
     Uvicorn logged that URL for every socket through its own loggers, which
     skip the app's redaction. Production logs the same way, so anyone who
     could read the logs could reuse a member's token for up to an hour. Now a
     filter on Uvicorn's loggers blanks any secret-named query value, and the
     app's own redaction does the same for text it logs
     (`app/core/logging.py`; tests
     `test_socket_sign_in_tokens_never_reach_the_server_log` and
     `test_secret_query_parameters_are_scrubbed_from_any_text`, both failed
     first). After a restart the dev server logged 4 sockets, all as
     `/ws?token=[redacted]`. Dev log files from before the fix were cleared
     on restart. Rotating tokens isn't needed: these were local dev tokens.
   - **Unhandled socket error (older bug).** The handler sent its first
     message outside the `try`/`finally` that unregisters the socket, so a
     browser that dropped early caused "Exception in ASGI application" and
     left a dead socket registered. The first message is now inside it
     (`app/routers/websocket.py`; test
     `test_socket_dropped_before_first_message_is_unregistered`, failed first).
   - **Dev tooling only, not fixed:** under the dev launcher, the backend's
     auto-reload never finishes on Windows. The launcher starts it without a
     console window, and Uvicorn stops the old process with a Ctrl+C event.
     The old code keeps serving until the stack is restarted.

### Batch 5: leaked secrets, 15 December (approved: "Start Batch 5")

- **Where the values were still used:** all four in `backend/.env`; the root
  `.env` (Docker Compose) used the leaked ML token as its `JWT_SECRET`; the
  same two files in the fashion worktree. No running container held any of
  them. Found by comparing values in a script that printed only file and key
  names.
- **Rotated:** `JWT_SECRET`, `ML_SERVICE_TOKEN` and `RAZORPAY_WEBHOOK_SECRET`
  got fresh 256-bit random values in all four files, and both `JWT_SECRET`s in
  the root files too. Nothing printed them. The JWT secret signs only sessions
  and short-lived import previews (stored integration tokens use their own
  key), so rotating it signed people out and nothing else.
- **Not rotated:** `RAZORPAY_KEY_SECRET`. A new one can only be issued in the
  Razorpay dashboard. It is a test-mode key (no real money), but it is still
  valid until regenerated.
- **Refused from now on:** `app/config.py` keeps SHA-256 fingerprints of the
  four published values, never the values, and checks every secret setting
  against them. Staging and production refuse to start, naming the setting but
  never its value; development only warns. Settings errors also no longer echo
  their input: before, a refused production start printed the end of the
  settings, which could include part of a real secret
  (`tests/test_published_secret_refusal.py`, 16 tests, all failed first). A
  one-off check fed the four real leaked values to a staging config: all four
  were refused, none echoed.
- **Removed from `main`:** commit `c16fd43` deletes the file on `origin/main`
  and nothing else (0 lines added). It was built on `origin/main` with a
  temporary index, so this branch and its staged changes were untouched. It
  is marked `[skip ci]` because a push to `main` starts the image build, and a
  finished build starts an automatic staging deploy. GitHub shows no run for
  it.
- **Still public:** the file stays in git history, and at the tip of six
  other branches on GitHub, including the default branch `codex/ai-phase-2`.
  Rotation is what makes those copies harmless. Rewriting history would need
  force-pushes and was not done.
- **Checked on the running stack:** the backend's new ML token gets a 422
  from the ML service (accepted, empty body). The leaked one gets 401, and so
  does no token. A token the app minted, re-signed with the leaked JWT secret,
  is rejected; the same claims signed with the current secret are accepted.
  The browser's old session was refused and sent to sign-in, and a fresh
  sign-in works. At startup the dev stack warns about `RAZORPAY_KEY_SECRET`
  only.

### Razorpay removed, 16 December (owner: "remove everything related to Razorpay")

The owner is moving off Razorpay and has not chosen a replacement. Design:
`docs/superpowers/specs/2026-12-15-remove-razorpay-design.md`; plan and
ledger alongside. Uncommitted.

- **Behaviour now:** Growth and Scale start the plan's 14-day trial with no
  card. After the trial, a paid plan returns 409 "Paid plans are switched on
  by our team for now. Email billing@sanket-supply.com to continue." The
  subscription screen and Billing page show that line and email links; they
  have no pay, checkout or portal action. Cancelling, usage and server-side
  entitlement are unchanged.
- **Removed:** the Razorpay client, webhook and the checkout, verify, order,
  portal and config endpoints (each now 404, tested signed in); the three
  settings; the `razorpay` package; the plan-sync script; the checkout button
  and script loader; `RAZORPAY_*` in every env file, `.env.example` and
  `docker-compose.yml`; the rules in AGENTS.md and CLAUDE.md; mentions in the
  living docs and report generators.
- **Database:** migration 0049 drops the three Razorpay columns and rewrites
  the two functions that read them; its downgrade restores all of it (the
  head → 0039 → head round-trip test passes). The dev database was backed up
  (`backups/sanket_recovered_20261026-pre0049-20261216.dump`, 144 tables) and
  migrated: no Razorpay column or function remains, and its 5 plans and 5
  subscriptions are intact.
- **Kept on purpose:** old migrations and `backend/sql` (rewriting them breaks
  upgrades), dated audits, specs and plans, and the two Razorpay fingerprints
  in the published-secret list, so the leaked values cannot be reused in
  another setting.
- **Checks:** backend 1,946/1,946; ruff, format, mypy (0 issues, 256 files)
  and bandit clean on `app`; frontend 1,026/1,026, type check clean, build
  clean with no Razorpay code in the bundle; changed files lint clean (7
  warnings remain in files this change did not touch). Signed in, the Billing
  page loads plan, usage and plans with 200s and no Razorpay request, and the
  restarted stack logs no warning or traceback. Not run: Playwright (Chromium
  not installed), so the updated billing E2E spec is unverified.

### Re-scored areas

Only areas with new test evidence moved. Authentication 4 → 7, Authorization
5 → 7, CI/CD 3 → 5, Monitoring 4 → 5 (probes and log hygiene; still no error
tracking), Database 7 → 8. Security stays at 3 while the P0 is open, Admin
portal stays at 1, and everything that depends on a live environment is
unchanged.

After Batch 5 (15 December): Security 3 → 5. Three of the four published
values are dead and every published value is refused outside development;
the Razorpay test key is still valid until you regenerate it, which holds
Security below 6. Monitoring stays at 5: sign-in tokens no longer reach the
logs, but there is still no error tracking.

After Razorpay was removed (16 December): Security 5 → 6. No leaked value
configures anything in SANKET any more; revoking the key at Razorpay is
housekeeping for the Razorpay account, not for this product.

**Overall: 6/10, ready for a staging deploy, not for real customers.** Paid
plans can only be switched on by hand until the admin console exists. The admin
console and an operated environment decide when real customers can go live.
