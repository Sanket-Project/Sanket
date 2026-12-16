# Oracle Always Free hosting for SANKET — design

Date: 16 December 2026. Status: approved by the owner on a voice call ("just the
Oracle hosting … it has a generous amount of free"), after the 6 → 9 readiness
discussion. This is part 1 of the 6 → 9 programme; parts 2 and 3 are listed at
the end and get their own designs.

## Intent

SANKET has never run anywhere but a laptop. The 15 December readiness audit
(`docs/audit/2026-12-15-production-readiness/REPORT.md`, now 6/10) scores
Infrastructure 3, Cloud 2, Availability 2, Disaster recovery 2 and Monitoring 5
because there is no operated environment, no backups that have ever been
restored, and no alerting. The owner has no hosting budget, so the target is
Oracle Cloud's Always Free tier, on one server.

Success: a real customer can open `https://<domain>`, sign in with Firebase,
import data and get a forecast; the database is backed up every night off the
box and a restore is proven every week without anyone touching it; the owner
gets an email within 5 minutes when the site is down or a backup fails; a
release goes out with one command and rolls itself back when its health check
fails.

## Goals

- One Ampere A1 VM (2 OCPU, 12 GB, Ubuntu 24.04 arm64) runs the whole product
  with Docker Compose: Caddy, frontend (nginx), backend API, arq worker, ML API
  with Chronos-2, PostgreSQL 16 + pgvector, Redis.
- Automatic HTTPS. A domain is optional: without one the site uses the free
  `<ip-with-dashes>.sslip.io` name.
- A one-time, re-runnable bootstrap script hardens and prepares a fresh VM.
- Releases: arm64 images built on GitHub's free arm64 runners, pushed to GHCR,
  deployed over SSH by digest; migrations run first with the migration role; a
  pre-deploy database snapshot; automatic rollback of the images when health
  checks fail.
- Backups: nightly encrypted `pg_dump` to Oracle Object Storage (free 20 GB),
  7 local + 30 daily + 12 monthly kept; weekly automated restore drill into a
  throwaway container with checks; heartbeat to an external monitor.
- Standby: the free AMD micro VM (1 GB) keeps a live streaming copy of the
  database, so a lost main VM loses minutes of data, not a day.
- Alerting: external HTTP uptime checks every 5 minutes with email; backup and
  drill heartbeats; an on-box watchdog that restarts unhealthy containers and
  alerts on disk over 80%.
- Error tracking: a Sentry-compatible hook in the backend and ML API, off
  unless `SENTRY_DSN` is set, scrubbed with the existing log redaction.
- Everything written down: a click-by-click guide for what only the owner can
  do, and a runbook for deploy, rollback, restore and standby promotion.

## Non-goals

- High availability. One app server is a single point of failure; the owner
  chose free over a second paid server. Recovery is "restore or promote and
  redeploy", target under one hour.
- Kubernetes on the VM. The GKE path in `infra/kubernetes` and
  `.github/workflows/deploy.yml` stays as it is for later scale; nothing here
  changes it.
- The admin console, the 11 review follow-ups, load tests (parts 2 and 3).
- Grafana and Prometheus running by default (too much memory for the value on
  one box). They stay available as an opt-in profile bound to localhost.

## Anti-goals (would be failure even if it "works")

- Any secret in git, in an image, in a GitHub log, or in a command line that
  lands in shell history. The repo is public.
- The app connecting as a superuser or any role that bypasses RLS.
- Postgres, Redis, the ML API or metrics reachable from the internet.
- A deploy that leaves the site down with no automatic way back.
- Backups that are never restored, or an alert path nobody receives.
- Oracle silently reclaiming the VM (see Constraints).

## Constraints and facts

- Always Free Ampere A1: 2 OCPU / 12 GB in total (the 2026 reduction), plus two
  AMD E2.1.Micro VMs (1/8 OCPU, 1 GB), 200 GB block storage, 20 GB Object
  Storage, 10 TB egress a month.
- Oracle reclaims Always Free compute that is idle for 7 days (CPU, network
  and memory all under 20% at the 95th percentile). A quiet SANKET could look
  idle. Upgrading the account to Pay As You Go keeps Always Free resources free
  and stops reclamation; a budget alert at a token amount guards against
  surprise charges. This is the owner's decision; the guide explains it.
- Creating A1 instances can fail with "Out of host capacity" in busy regions;
  the guide says to retry or pick another availability domain.
- `APP_ENV=production` refuses to start without Firebase
  (`require_firebase_in_production`), with weak or published secrets, or with
  `PLATFORM_ADMIN_REQUIRE_MFA=false`. So production needs a Firebase project.
  Firebase's free Spark plan covers email/password and Google sign-in.
  Turning off client-side sign-up and TOTP MFA need Identity Platform, which
  needs a billing account but is free under 50,000 monthly users.
- The ML image already builds for aarch64 (its torch wheel is chosen by
  `cpu_arch`). `pgvector/pgvector:pg16`, `redis:7-alpine`, `caddy:2` and the
  nginx base are multi-arch.
- The frontend reads runtime settings from `/sanket-config.js`, so the Firebase
  web config can be served per environment instead of baked into the image.
- `backend/sql/003_rls_policies.sql` creates `sanket_app` with the password
  `changeme`; production must set a real password before the app connects.
- Migrations need `MIGRATION_DATABASE_URL` with the superuser; the app uses
  `sanket_app` (NOSUPERUSER NOBYPASSRLS); the startup guard aborts otherwise.
- GitHub's arm64 hosted runners (`ubuntu-24.04-arm`) are free for public
  repositories. If the repo goes private, image builds switch to QEMU
  cross-building on x86 runners (slower) — noted, not built now.

## Approaches considered

1. **Docker Compose + Caddy on one VM (chosen).** Reuses the existing images
   and the compose file's shape; small overhead; one process manager
   (Docker + one systemd unit); easy for one person to operate.
2. **k3s on the VM, reusing the Kubernetes manifests and deploy workflow.**
   Keeps one release path, but k3s plus the CloudNativePG operator would take
   1–1.5 GB and real CPU from a 2-core box, and adds the most moving parts for
   the least gain on a single node. Rejected.
3. **`git pull` and build on the VM.** No registry or runner needed, but each
   build (the ML image pulls torch) would starve the live app of CPU for
   20+ minutes. Rejected.

## The design

### Layout

New folder `infra/oracle/`:

- `compose.yml` — the production stack (below).
- `Caddyfile` — `{$SANKET_DOMAIN}` → `frontend:8080`; HSTS stays in nginx.
- `bootstrap.sh` — run once as root (safe to re-run).
- `make-env.sh` — writes `/opt/sanket/.env` with fresh random secrets
  (mode 600) and prints only the names it set.
- `deploy.sh` — on the VM: pull, snapshot, migrate, start, health-gate,
  roll back.
- `backup.sh`, `restore-drill.sh`, `restore.sh` — backups and recovery.
- `watchdog.sh` — restart unhealthy containers, disk and memory alerts.
- `standby/` — setup for the micro VM replica and a promotion script.
- `systemd/` — `sanket.service` plus timers for backup (02:00 IST), drill
  (Sunday 04:00 IST), watchdog (every 2 min), partition maintenance (daily).
- `tests/` — pytest checks of the files above (see Testing).

On the VM everything lives in `/opt/sanket` (owner `sanket`, a non-login
service user in the `docker` group): `compose.yml`, `.env`, `secrets/`
(Firebase service-account JSON, backup passphrase, rclone config), `state/`
(current and previous release tags), `backups/` (local copies).

### The stack (`infra/oracle/compose.yml`)

| Service | Image | Memory limit | Exposed |
|---|---|---|---|
| caddy | `caddy:2` | 128 MB | 80, 443 (only public ports) |
| frontend | GHCR frontend, by digest | 128 MB | internal |
| backend | GHCR backend, `WORKERS=2` | 1.5 GB | internal |
| worker | GHCR backend, arq | 1 GB | internal |
| ml-api | GHCR ml-api, Chronos-2 preloaded once | 5 GB | internal |
| postgres | `pgvector/pgvector:pg16` | 2 GB | internal; replication port reachable only from the standby's private IP |
| redis | `redis:7-alpine`, password, AOF on | 384 MB | internal |

- `release-worker` stays behind a profile (it would load Chronos a second
  time). `prometheus` and `grafana` sit behind a `monitoring` profile, bound to
  127.0.0.1 and reached over an SSH tunnel.
- Every service: `restart: unless-stopped`, a healthcheck, json-file logs
  capped at 10 MB × 3, images by digest (no `latest`), and the app services
  with `APP_ENV=production`.
- A 4 GB swap file covers spikes; Postgres gets settings sized for 2 GB.
- The backend gets `TRUSTED_PROXY_COUNT` set for the Caddy → nginx → backend
  chain, so rate limits see the real client IP.

### Bootstrap (`bootstrap.sh`)

Ubuntu 24.04 arm64, run as root over SSH:

- packages: Docker Engine + compose plugin from Docker's apt repo,
  `unattended-upgrades` (security only, auto-reboot off), `fail2ban`,
  `rclone`, `age`;
- SSH: keys only, no root login;
- firewall: ufw allows 22, 80, 443 (the guide also opens 80/443 in the OCI
  security list; Oracle's Ubuntu image ships iptables rules that must allow
  them too);
- swap, journald size cap, Docker log defaults, time sync;
- the `sanket` user, `/opt/sanket` tree, systemd units and timers;
- a GHCR pull login with a read-only token, if the packages are private.

### Releases

- `build-images.yml` gains arm64 builds on `ubuntu-24.04-arm` and pushes
  multi-arch manifests (amd64 stays for GKE).
- New `deploy-oracle.yml` (manual dispatch, `production` environment with
  required reviewer = owner): takes a build run's digests, SSHes in with
  `ORACLE_SSH_KEY` and a pinned `ORACLE_KNOWN_HOSTS`, and runs
  `deploy.sh <digests>`.
- `deploy.sh`: pull → `pg_dump` snapshot to `backups/pre-deploy-<ts>` →
  `alembic upgrade head` in a one-off backend container with
  `MIGRATION_DATABASE_URL` → `docker compose up -d` → wait for `/livez`,
  `/health` and ML `/ready` (10 min budget; the ML preload is slow) → on
  failure, restart the previous digests and exit non-zero. A failed migration
  stops the deploy before any service changes. Down-migrations are never
  automatic; the runbook covers restoring the snapshot.
- The same script runs by hand from this machine for the first deploy.

### Data safety

- Nightly `backup.sh`: `pg_dump -Fc` as the superuser → `age`-encrypted with a
  passphrase from `secrets/` (the owner also keeps it in their password
  manager) → uploaded with rclone to the Object Storage bucket through its
  S3-compatible API → local copies kept 7 days; remote pruning keeps 30 daily
  and 12 monthly. The ML artifacts volume is archived weekly the same way.
  Success or failure pings a Healthchecks.io check.
- Weekly `restore-drill.sh`: downloads the latest remote dump, decrypts it,
  restores it into a throwaway `pgvector` container, then checks that the
  Alembic revision matches live, row counts of `tenants`, `users`,
  `historical_sales` and `forecast_results` are within 1% of live, and
  `sanket_app` still has NOSUPERUSER NOBYPASSRLS. It pings its own check, and
  the container is removed afterwards.
- `restore.sh`: documented, interactive full restore onto a fresh VM.
- Standby: the micro VM runs Postgres 16 as a streaming replica over the VCN's
  private network, with a dedicated replication role and `pg_hba` allowing
  only its private IP. `promote.sh` and the runbook cover failing over. The
  replica is monitored through `pg_stat_replication` lag in `watchdog.sh`.

### Alerting and errors

- UptimeRobot (free): HTTPS checks of `/livez` and `/health` every 5 minutes,
  email to the owner.
- Healthchecks.io (free): backup, drill and watchdog heartbeats; a missed
  heartbeat emails the owner.
- `watchdog.sh`: restarts containers Docker marks unhealthy (Docker only
  restarts ones that exit), alerts when disk use is over 80%, memory is under
  10% free, or replica lag is over 5 minutes.
- Sentry free plan: `sentry-sdk` in the backend and ML API behind
  `SENTRY_DSN`, `send_default_pii=False`, and a `before_send` that reuses the
  log redaction. Frontend Sentry is left for later (bundle size).

### What only the owner can do (in the guide, step by step)

1. Create the Oracle account, and decide on the Pay As You Go upgrade with a
   budget alert.
2. Create the A1 VM (2 OCPU, 12 GB, Ubuntu 24.04, this machine's SSH public
   key) and the micro VM; open 80/443 in the security list.
3. Create the Object Storage bucket and a Customer Secret Key.
4. Create the Firebase project, enable email/password and Google sign-in, add
   the domain to authorized domains, download the service-account JSON.
5. Optionally buy or point a domain; otherwise sslip.io.
6. Create free UptimeRobot, Healthchecks.io and Sentry accounts.
7. Add GitHub environment secrets for the deploy workflow.

Claude does the rest over SSH once the VM exists.

## Testing

- `infra/oracle/tests/` (pytest, runs in backend CI): the compose file parses;
  only caddy publishes ports; every service has a memory limit, restart
  policy, healthcheck and log cap; no image uses `latest`; every app service
  has `APP_ENV=production` and no inline secret values; `make-env.sh` output
  has every variable production requires (cross-checked against `Settings`)
  and none of the published or weak values; every shell script passes
  `bash -n` and uses `set -euo pipefail`; the Caddyfile proxies only to
  `frontend`.
- A local rehearsal on this machine: the production compose with locally
  built images and `tls internal` in Caddy. Production refuses to start
  without Firebase, so the rehearsal overrides `APP_ENV=staging` (sign-in is
  not exercised; health, deploy and data safety are). Checks: the stack comes
  up healthy; `deploy.sh` with a deliberately broken image rolls back;
  `backup.sh` writes to a local rclone remote; `restore-drill.sh` passes on a
  good dump and fails on a tampered one.
- Live, once the VM exists: bootstrap, first deploy, signed-in walk of every
  sidebar page, a real backup and drill, a forced unhealthy container, a
  stopped site to confirm the email arrives, and a standby promotion rehearsal
  on a copy.

## Expected effect on the score (estimate, earned only with live evidence)

Infrastructure 3 → 7, Cloud 2 → 7, Availability 2 → 6, Disaster recovery
2 → 8, Monitoring 5 → 8, CI/CD 5 → 7. Overall about 7.5. Availability cannot
honestly pass about 7 on one free server.

## Calls made while checking this design (Claude's, correctable)

- Role passwords: Postgres first boots with the repo's `backend/sql` init
  scripts, as in dev; `deploy.sh` then sets `sanket_app`'s and the scheduler
  role's passwords from `.env` with `ALTER ROLE` before any app container
  starts, so `changeme` never serves traffic. The startup RLS guard is the
  backstop.
- Firebase web config reaches the browser through a `sanket-config.js`
  generated on the VM from `.env` and mounted read-only into the frontend
  container; the images stay environment-free.
- Firebase is a hard prerequisite of the first production deploy; until it
  exists, only the staging rehearsal can run.
- Alert emails go to the owner's address, set inside UptimeRobot,
  Healthchecks.io and Sentry, never in the repo.

## Left to the builder

File-level structure inside `infra/oracle/`, exact Postgres tuning numbers,
rclone vs aws-cli for uploads (rclone preferred), the Sentry integration
details, and how the deploy workflow passes digests, as long as the rules
above hold.

## Later parts of the 6 → 9 programme (separate designs, in this order)

2. Review leftovers: the 11 small follow-ups from the 15 December review,
   the 64 MB import load test, Redis caching in every deploy, the P3 hygiene
   batch, Playwright in CI.
3. The platform admin console: resume the approved plan at M1 Task 1.16
   through M7.
