# SANKET Architecture

## Overview

SANKET is a multi-tenant, industry-scoped predictive analytics and supply-chain platform covering five verticals: **Fashion**, **Electronics**, **Pharma**, **Agrocenter (Agricultural Inputs)**, and **Hardware**.

**Active production topology (Oracle Cloud VM, `infra/oracle/compose.yml`):**

```text
Internet (HTTPS 80/443 only)
   │
   ▼
┌──────────────────────────────┐
│  Caddy (auto TLS, /ml* -> 404│
│         metrics on :9180)    │
└──────────────┬───────────────┘
               ▼
┌──────────────────────────────┐
│  frontend (nginx :8080)      │
│  • React SPA + /admin lazy   │
│    bundle (isolated chunk)   │
│  • Security headers + CSP    │
│  • Proxies /api/ and /ws     │
│  • No /ml/ proxy in prod     │
└──────────────┬───────────────┘
               ▼
┌──────────────────────────────────────────────────────────┐
│  backend (FastAPI + uvicorn, 2 workers, :8000 internal)  │
│  • Firebase Auth (TOTP MFA required for /admin)          │
│  • Single-industry workspace gate + RBAC                 │
│  • Single-use WS ticket exchange + Redis pub/sub         │
│  • RLS-bound PostgreSQL pools + rate limits + idempotency│
└───┬──────────────────┬────────────────────┬──────────────┘
    │                  │                    │
    ▼                  ▼                    ▼
┌───────────┐   ┌──────────────┐   ┌───────────────────────┐
│ Redis 7   │   │ worker (arq) │   │ ml-api (FastAPI :8001 │
│ AOF +     │   │ durable      │   │ internal, bearer auth │
│ noeviction│   │ forecast     │   │ + metrics token)      │
└───────────┘   │ jobs         │   │ • Chronos-2 zero-shot │
                └──────┬───────┘   │ • Signed tenant model │
                       │           │ • MLflow file store   │
                       └─────┬─────┴───────────┬───────────┘
                             ▼                 ▼
               ┌──────────────────────────────────┐
               │ PostgreSQL 16 + pgvector +       │
               │ FORCE ROW LEVEL SECURITY         │
               │ (max_connections=60 on Oracle)   │
               └──────────────────────────────────┘
```

Prometheus (`:9090`), Alertmanager (`:9093`), Grafana (`:3000`), and exporters (`node`, `postgres`, `redis`) bind only to `127.0.0.1` on the VM under the `monitoring` profile. Optional matched-ARM64 physical streaming standby uses TLS (`sslmode=verify-full`) and a bounded replication slot (`max_slot_wal_keep_size = 2GB`).

## Multi-tenancy & Isolation

- **Logical tenant boundary:** `tenant_id` UUID on every customer table.
- **Database enforcement:** PostgreSQL `FORCE ROW LEVEL SECURITY` driven by `SELECT set_config('app.current_tenant_id', '<uuid>', true)` inside transactions (pooling-safe; `bypass_rls()` neutralized to `SELECT false` in migration `0040`).
- **Role separation:**
  - `sanket_app` (`NOSUPERUSER NOBYPASSRLS`) — API, worker, and ML API runtime queries.
  - `sanket_scheduler` — discovery-only IDs for background loops (`sanket_worker_tenants`).
  - `sanket_platform_read` — read-only cross-tenant aggregate/directory functions for Platform Admin Console v2 (`SET TRANSACTION READ ONLY`).
  - `NOLOGIN` owners (`sanket_identity_lookup`, `sanket_platform_reader`, `sanket_platform_writer`, `sanket_retention`) — own narrow `SECURITY DEFINER` helpers with `search_path = pg_catalog, public, pg_temp`.
  - `postgres` (`MIGRATION_DATABASE_URL`) — Alembic migrations and backup/restore only.
- **Single-industry workspaces:** Each tenant belongs to exactly **one** industry (`tenants.industry`). The SPA does **not** switch industries via `X-Industry-Code`; the header is only rejected if it disagrees with the workspace's industry claim.
- **Platform Admin Console v2 (`/admin`):** Lazy-loaded separate bundle (`AdminApp-*.js`, checked by `frontend/scripts/check-admin-chunk.mjs`), DB-verified operator role + mandatory TOTP MFA in staging/production, indistinguishable `404` for non-operators, time-boxed support sessions (`<= 120m`, reason `>= 10` chars) gating sensitive reads and writing to both append-only `platform_audit_events` and customer `audit_log`.

## Auth, Realtime & Forecast Flow

- **Auth:** Firebase ID tokens verified server-side (revocation check enabled by default) plus live DB `load_member_access`. Dev HS256 login exists **only** when `APP_ENV=development` and Firebase is unconfigured.
- **WebSockets:** Clients exchange an authenticated session for a single-use Redis ticket (SHA-256 hashed, `30s` TTL, consumed via `GETDEL`) and open `wss://<host>/ws?ticket=...` (`access_log off` at nginx). Access is re-checked periodically on open sockets.
- **Forecast requests:** Clients call `/api/v1/*` on `backend`, **never** `ml-api` directly. `backend` (and `arq` `worker`) authenticate to internal `ml-api` with `ML_SERVICE_TOKEN`. `ml-api` verifies HMAC-SHA256 + SHA-256 artifact manifests in memory before `joblib.load`, or falls back to pinned `amazon/chronos-2` (`HF_HUB_OFFLINE=1`).

## Observability & Operations

| Signal | Source | Destination |
|---|---|---|
| Structured logs | `structlog` JSON (secret & PII scrubbing) | stdout → Docker `json-file` (`10m × 3`) |
| Metrics | `prometheus_client` (`PROMETHEUS_MULTIPROC_DIR`) | Authenticated `/metrics` → Prometheus → Alertmanager / Grafana |
| Errors | `sentry-sdk` 3 (zero-PII `DATA_COLLECTION`) + optional `@sentry/react` | Sentry |
| Traces | OTLP/gRPC (`--extra otel`, TLS default) | OpenTelemetry Collector (optional) |
| Audit trails | Append-only `audit_log` + `platform_audit_events` | PostgreSQL |
| Dead-man checks | `sanket-backup`, `sanket-drill`, `sanket-partitions`, `sanket-watchdog` | Healthchecks.io |

See [RUNBOOK.md](RUNBOOK.md), [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md), [OPERATIONS.md](OPERATIONS.md), and [deploy/oracle-free-tier.md](deploy/oracle-free-tier.md).
