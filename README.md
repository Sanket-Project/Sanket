# SANKET — Enterprise Multi-Industry Predictive Analytics & Supply Chain SaaS

A vertically-integrated SaaS platform delivering predictive forecasting and supply-chain
optimization for three verticals: **Apparel & Fashion**, **Consumer Electronics**, and
**Pharmaceuticals**. Batch releases are audited. Regulated electronic signatures require validated reauthentication and MFA binding before regulated use.

```
┌────────────────────────────────────────────────────────────────────┐
│                       SANKET Platform                              │
├─────────────────┬──────────────────────────┬───────────────────────┤
│   React SPA     │   FastAPI Backend        │    ML Inference API   │
│   (port 5173)   │   (port 8000)            │    (port 8001)        │
│                 │   • Tenant-isolating RLS │    • Trained ensemble │
│                 │   • Industry scope gate  │    • Chronos zero-shot│
│                 │   • GxP batch audit      │    • Per-SKU routing  │
└────────┬────────┴────────────┬─────────────┴──────────┬────────────┘
         │                     │                        │
         └─────────────────────┴────────┬───────────────┘
                                        │
                              ┌─────────▼──────────┐
                              │  PostgreSQL 16 +   │
                              │  pgvector + RLS    │
                              └────────────────────┘
```

## Repository layout

| Path | Purpose |
|------|---------|
| `index.html` | Marketing landing page |
| `backend/` | FastAPI app, SQL schema, Alembic migrations, tests |
| `backend/ml/` | Forecasting stack (foundation, deep, GBT, statistical), causal, optimization, inference API |
| `frontend/` | Vite + React + TypeScript dashboard |
| `infra/` | Docker Compose, Kubernetes manifests, Prometheus, Grafana |
| `docs/` | Architecture, runbook, operations |
| `.github/workflows/` | CI/CD pipelines |

## Quick start (local)

```bash
cp .env.example .env
docker compose up -d --build
# Wait for ml-api to preload Chronos (~60–90s)

# UI:           http://localhost:8080
# Backend:      http://localhost:8000/docs
# ML API:       http://localhost:8001/health
# Prometheus:   http://localhost:9090
# Grafana:      http://localhost:3000 (anonymous viewer, or admin with GRAFANA_PASSWORD from .env)
```

Seed the dev tenant + run a first training pass:

```bash
docker compose exec postgres psql -U sanket_app -d sanket -f /docker-entrypoint-initdb.d/004_seed.sql
docker compose exec ml-api python -m scripts.train_all
```

## Platform admin console

Staff manage every customer workspace at `/admin` (a separate lazy bundle the
customer app never loads). Operators sign in with Firebase plus a TOTP second
factor, which production always requires. Roles are `support`, `admin` and
`super_admin`. Customer data views need a time-limited support session, and
both the platform and the customer's audit logs record it.

Grant the first operator with the migration credential (no runtime role can
write `platform_admins`):

```bash
cd backend
uv run python -m app.scripts.platform_admin create-operator-workspace
uv run python -m app.scripts.platform_admin grant --email ops@example.com --role super_admin --name "Ops Person"
uv run python -m app.scripts.platform_admin list
```

Cross-customer figures come from the `sanket_platform_read` login role
(`PLATFORM_DATABASE_URL`). Without it the console still works, and says which
figures are unavailable and why. The design is in
`docs/superpowers/specs/2026-11-27-platform-admin-console-design.md`.

## Environment variables

Every setting comes from the environment. Nothing secret is committed.

| File | Used by |
|------|---------|
| [`.env.example`](.env.example) | the local `docker compose` stack |
| [`backend/.env.example`](backend/.env.example) | the API and worker, with every setting described |
| [`frontend/.env.example`](frontend/.env.example) | the Vite dev build (API base URLs); deployed builds read `sanket-config.js` at run time |
| [`infra/oracle/env.example`](infra/oracle/env.example) | the Oracle stack; `infra/oracle/make-env.sh` generates it with fresh secrets |

What production needs. On Oracle, `make-env.sh` generates the secrets and
database URLs, `compose.yml` sets the rest, and you add the Firebase values:

| Variable | What it is |
|----------|------------|
| `APP_ENV=production` | turns on HSTS and the production guards: the API refuses to start with weak secrets or an MFA opt-out |
| `DATABASE_URL` | `sanket_app`, the RLS-bound application role |
| `MIGRATION_DATABASE_URL` | the superuser, for `alembic upgrade` and the operator CLI only |
| `SCHEDULER_DATABASE_URL` | `sanket_scheduler`, for the background jobs |
| `PLATFORM_DATABASE_URL` | `sanket_platform_read`, for the admin console's cross-customer reads |
| `REDIS_URL` | shared rate limits, live updates and the forecast job queue across processes (without it they are per process) |
| `JWT_SECRET`, `ML_SERVICE_TOKEN`, `INTEGRATION_ENCRYPTION_KEY`, `METRICS_TOKEN`, `OPS_HEALTH_TOKEN` | separate random secrets (`openssl rand -hex 32`) |
| `FIREBASE_PROJECT_ID` plus credentials (`FIREBASE_CREDENTIALS_JSON`, or the file at `FIREBASE_CREDENTIALS_PATH`) | verifies sign-in tokens |
| `ALLOWED_ORIGINS` | the site's own origin, for CORS |
| `TRUSTED_PROXY_COUNT` | proxies in front of the API (2 on Oracle: Caddy, then nginx) |

Optional: `SENTRY_DSN` (error reports, scrubbed), `DEEPSEEK_API_KEY` (AI
features), and the `RATE_LIMIT_*` and `PLATFORM_*` tuning settings in
`backend/.env.example`.

## Deploying (Oracle Cloud free tier)

[`docs/deploy/oracle-free-tier.md`](docs/deploy/oracle-free-tier.md) is the
step-by-step guide: the VMs, the backup bucket, Firebase, the domain, alerts
and the GitHub release workflow. In short:

1. `build-images` builds and scans the `backend`, `ml-api` and `frontend`
   images and pushes them to GHCR by digest.
2. On the VM, `infra/oracle/bootstrap.sh <domain>` prepares a fresh Ubuntu
   VM (the files under `/opt/sanket` and the systemd units), and
   `infra/oracle/make-env.sh` writes `.env` with fresh secrets.
3. `deploy.sh <backend> <ml> <frontend>` (or the `deploy-oracle` workflow,
   after your approval) pulls the images by digest, snapshots the database,
   runs migrations, sets the role passwords, starts `infra/oracle/compose.yml`
   and gates on health. An unhealthy release puts the previous images back.

Only Caddy is exposed, on ports 80 and 443. It gets the HTTPS certificate for
`SANKET_DOMAIN` and hands every request to the frontend nginx, which serves
the app with its security headers and proxies `/api` and `/ws`. Postgres,
Redis and the ML API stay on the internal network; Prometheus and Grafana
listen on the VM's localhost only.
Health checks: `/livez` (process up), `/health` (ready, with the build's git
SHA) and `/health/detailed` (needs the `X-Internal-Token` header set to
`OPS_HEALTH_TOKEN`).

## Phase summary

| Phase | Files | Deliverable |
|------:|------:|-------------|
| 0 | 1 | Marketing landing page (`index.html`) |
| 1 | 44 | PostgreSQL schema (RLS, ENUMs, partitioned tables, pgvector) + FastAPI backend with tenant-isolating RLS |
| 2 | 52 | Foundation / deep / GBT / statistical models + 5-stage training + causal + supply-chain optimization + inference API |
| 3 | 54 | React dashboard wired to both APIs |
| 3.5 | 4 | Zero-shot Chronos fallback in inference API |
| 4 | ~30 | Docker, Compose, K8s, CI/CD, Prometheus, Grafana, Alembic, tests, docs |

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — components, data flow, multi-tenancy model
- [`docs/RUNBOOK.md`](docs/RUNBOOK.md) — common incidents and how to recover
- [`docs/OPERATIONS.md`](docs/OPERATIONS.md) — day-to-day operator playbook (deploys, migrations, scaling)

## UI/UX design system

Use [Meta Astryx](https://github.com/meta/astryx.git) for all UI/UX design changes and
implementations, including the admin dashboard. Start with the upstream component
documentation, templates, and CLI. Check the release's React peer requirements before
adding packages, pin the versions used, and apply Sanket's branding and layout
conventions from [`frontend/DESIGN.md`](frontend/DESIGN.md).

The Vite frontend pins Astryx Core, Neutral theme, and CLI to `0.7.14`,
StyleX to `0.19.2`, React and React DOM to `19.3.1`, and their type packages
to `19.3.0`. Use Node 24 and install the locked packages from `frontend/`.

```powershell
npm ci
npm run astryx -- template --list
npm run astryx -- component TabList
npm run astryx -- docs use-a-theme
```

Release admin loads the upstream Astryx styles and theme with its route. It
starts from the `shell-side-nav` content layout and uses the existing Sanket
workspace shell. Read the CLI's component docs before adding controls. Run
`astryx init` on a scratch copy if you need its generated agent guide. The
repository's `AGENTS.md` remains the authoritative project guide.

## License

Proprietary. © SANKET.
