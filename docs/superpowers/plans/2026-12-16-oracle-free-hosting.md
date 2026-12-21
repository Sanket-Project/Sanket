# Oracle Always Free Hosting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run SANKET in production on one Oracle Always Free Ampere VM, with HTTPS, one-command health-gated releases, nightly encrypted off-box backups proven by a weekly restore drill, a streaming standby on the free micro VM, and email alerting.

**Architecture:** A production Docker Compose stack in `infra/oracle/` (Caddy → frontend nginx → backend / ML API; Postgres, Redis internal) plus small, function-structured bash scripts driven by systemd timers. Scripts call `docker`, `curl`, `rclone` and `age` through `PATH`, so pytest tests run them against fake shims. GitHub Actions builds arm64 images and runs `deploy.sh` over SSH.

**Tech Stack:** Docker Compose v2, Caddy 2, PostgreSQL 16 + pgvector, Redis 7, bash, systemd, rclone (OCI S3-compatible API), age, GitHub Actions (`ubuntu-24.04-arm`), sentry-sdk, pytest + PyYAML.

**Spec:** `docs/superpowers/specs/2026-12-16-oracle-free-hosting-design.md`

## Global Constraints

- Everything new lives in `infra/oracle/`; tests in `backend/tests/oracle/` (run by backend CI, no Docker needed).
- Memory limits: caddy 128m, frontend 128m, backend 1536m, worker 1024m, ml-api 5120m, postgres 2048m, redis 384m.
- Only `caddy` publishes ports, and only 80 and 443.
- Every service: `restart: unless-stopped`, a healthcheck, logging `json-file` with `max-size: 10m`, `max-file: "3"`.
- App images referenced as `${BACKEND_IMAGE}`, `${ML_IMAGE}`, `${FRONTEND_IMAGE}` (digest refs); no `:latest` anywhere.
- App services: `APP_ENV=production`; backend `WORKERS=2`; no literal secret values in `compose.yml`.
- Redis: `--requirepass ${REDIS_PASSWORD} --appendonly yes`.
- `release-worker` behind profile `model-release`; `prometheus` and `grafana` behind profile `monitoring`, published on 127.0.0.1 only.
- VM layout: `/opt/sanket/{compose.yml,Caddyfile,.env,secrets/,state/,backups/,bin/}`, owner `sanket`.
- Timers (timezone `Asia/Kolkata`): backup daily 02:00; drill Sunday 04:00; watchdog every 2 min; partition maintenance daily 03:00.
- Retention: 7 days local; remote 30 daily + 12 monthly.
- Drill tolerance: row counts within 1% of live for `tenants`, `users`, `historical_sales`, `forecast_results`.
- Deploy health budget: `HEALTH_TIMEOUT_S`, default 600.
- Watchdog alerts: disk > 80% used, available memory < 10%, replica lag > 300 s.
- Every script: `#!/usr/bin/env bash` and `set -euo pipefail`; secrets read from files or `/opt/sanket/.env`, never from arguments.
- Commits: pathspec only (`git commit -m ... -- <paths>`); the owner keeps unrelated staged work in the index.

## Review Focus

1. Oracle's Ubuntu image ships iptables `REJECT` rules that block 80/443 even with ufw and the security list open — the site must answer on first boot. (Task 3 test.)
2. Chronos-2's first load on 2 ARM cores can take minutes — the first deploy must not roll itself back for being slow. (Task 4 test: default budget 600 s, ML readiness waited separately.)
3. Re-running `make-env.sh` or `bootstrap.sh` must never replace existing secrets — a new Postgres password would lock the app out of its own database. (Task 2 test.)
4. Disk filling over months from old images and local dumps — deploy keeps only current and previous images; backups prune beyond 7 days. (Tasks 4 and 5 tests.)
5. Timers firing in UTC instead of IST would back up mid-business-day. (Task 3 test.)

---

### Task 1: Production compose stack and Caddy

**Files:**
- Create: `infra/oracle/compose.yml`, `infra/oracle/Caddyfile`, `infra/oracle/postgres/postgresql.conf`
- Test: `backend/tests/oracle/__init__.py`, `backend/tests/oracle/conftest.py`, `backend/tests/oracle/test_compose.py`

**Interfaces:**
- Produces: `ORACLE_DIR` fixture (path to `infra/oracle`), `load_compose() -> dict` in `conftest.py`; service names `caddy, frontend, backend, worker, ml-api, postgres, redis, release-worker, prometheus, grafana`; volumes `postgres_data, redis_data, ml_artifacts, mlflow_runs, hf_cache, caddy_data, caddy_config`; frontend mounts `/opt/sanket/state/sanket-config.js` read-only at `/usr/share/nginx/html/sanket-config.js`.

- [ ] **Step 1: Write the failing tests** in `test_compose.py`:
  - `test_only_caddy_publishes_ports`: every service except `caddy`, `prometheus`, `grafana` has no `ports`; caddy's are exactly `["80:80", "443:443"]`; prometheus/grafana ports all start with `127.0.0.1:`.
  - `test_every_service_is_bounded`: each service has `restart == "unless-stopped"`, `mem_limit` equal to the Global Constraints table, `healthcheck` (not disabled, except `worker` which uses `arq --check`), and `logging == {"driver": "json-file", "options": {"max-size": "10m", "max-file": "3"}}`.
  - `test_images_are_pinned`: no `image` ends with `:latest` or has no tag; app services use `${BACKEND_IMAGE}`, `${ML_IMAGE}`, `${FRONTEND_IMAGE}`.
  - `test_production_env_without_inline_secrets`: backend, worker, ml-api have `APP_ENV: production` (ML: `ML_ENV` if the ML settings define it, else skip) and every env value whose key contains `SECRET|TOKEN|PASSWORD|KEY` is a `${VAR}` reference.
  - `test_optional_services_are_profiled`: `release-worker.profiles == ["model-release"]`; prometheus and grafana `profiles == ["monitoring"]`.
  - `test_redis_requires_password`: redis `command` contains `--requirepass` and `--appendonly yes`.
  - `test_caddy_proxies_only_frontend`: the Caddyfile's site block is `{$SANKET_DOMAIN}` and its only `reverse_proxy` target is `frontend:8080`.

- [ ] **Step 2: Run** `cd backend && uv run --frozen pytest tests/oracle/test_compose.py -q` — Expected: FAIL (files missing).

- [ ] **Step 3: Write `compose.yml`, `Caddyfile`, `postgresql.conf`.** Start from the root `docker-compose.yml` service definitions (same env names), drop dev-only settings (`APP_DEBUG`, console logs, host ports), add `TRUSTED_PROXY_COUNT: "2"` (Caddy and nginx), `ALLOWED_ORIGINS: '["https://${SANKET_DOMAIN}"]'`, `FIREBASE_CREDENTIALS_PATH: /run/secrets/firebase.json` (bind-mounted from `/opt/sanket/secrets/firebase.json`). Postgres mounts `../../backend/sql` is NOT available on the VM — copy `backend/sql/*.sql` into `infra/oracle/initdb/` at deploy time (Task 4 does the copy; compose mounts `./initdb`). `postgresql.conf`: `shared_buffers=512MB`, `effective_cache_size=1536MB`, `work_mem=8MB`, `maintenance_work_mem=128MB`, `max_connections=60`, `wal_level=replica`, `max_wal_senders=3`, `wal_keep_size=1GB`, `listen_addresses='*'`.

- [ ] **Step 4: Run** the same command — Expected: PASS. Also `docker compose -f infra/oracle/compose.yml --env-file infra/oracle/env.example config -q` exits 0 (env.example comes in Task 2; until then pass dummy vars inline).

- [ ] **Step 5: Commit** `git add -- infra/oracle backend/tests/oracle && git commit -m "feat(oracle): production compose stack behind Caddy" -- infra/oracle backend/tests/oracle`

### Task 2: Secret generation (`make-env.sh`)

**Files:**
- Create: `infra/oracle/make-env.sh`, `infra/oracle/env.example`
- Test: `backend/tests/oracle/test_make_env.py`, helper `run_script(path, *args, env=None, shims=None) -> subprocess.CompletedProcess` in `backend/tests/oracle/conftest.py`

**Interfaces:**
- Produces: `/opt/sanket/.env` keys: `SANKET_DOMAIN, POSTGRES_SUPERUSER_PASSWORD, SANKET_APP_DB_PASSWORD, SANKET_SCHEDULER_DB_PASSWORD, SANKET_PLATFORM_DB_PASSWORD, DATABASE_URL, MIGRATION_DATABASE_URL, SCHEDULER_DATABASE_URL, PLATFORM_DATABASE_URL, ML_DATABASE_URL, REDIS_PASSWORD, REDIS_URL, JWT_SECRET, ML_SERVICE_TOKEN, METRICS_TOKEN, OPS_HEALTH_TOKEN, INTEGRATION_ENCRYPTION_KEY, ML_ARTIFACT_SIGNING_KEY, FIREBASE_PROJECT_ID, FIREBASE_WEB_API_KEY, FIREBASE_AUTH_DOMAIN, FIREBASE_APP_ID, BACKUP_PASSPHRASE_FILE, RCLONE_REMOTE, HC_BACKUP_URL, HC_DRILL_URL, HC_WATCHDOG_URL, SENTRY_DSN, BACKEND_IMAGE, ML_IMAGE, FRONTEND_IMAGE, STANDBY_PRIVATE_IP`. `run_script` is reused by Tasks 3–7.
- Usage: `make-env.sh <out-file> <domain>`; writes the backup passphrase to `$(dirname out-file)/secrets/backup.passphrase`.

- [ ] **Step 1: Write the failing tests:**
  - `test_writes_every_required_key`: run into a tmp dir; parsed keys ⊇ the list above; every value for `JWT_SECRET, ML_SERVICE_TOKEN, METRICS_TOKEN, INTEGRATION_ENCRYPTION_KEY, ML_ARTIFACT_SIGNING_KEY` is ≥ 48 chars; `DATABASE_URL` user is `sanket_app`, `MIGRATION_DATABASE_URL` user is `postgres`.
  - `test_generated_secrets_pass_settings_validation`: build `app.config.Settings(**{k.lower(): v ...}, app_env="production", firebase_project_id="p", firebase_credentials_json="{}")` from the file with Firebase stubbed; no `ValueError` about weak or published secrets.
  - `test_refuses_to_overwrite` (Review Focus 3): second run exits non-zero, stderr contains `already exists`, file bytes unchanged.
  - `test_prints_names_not_values`: stdout contains `JWT_SECRET` and none of the generated values.
  - `test_env_example_has_no_values`: every secret-named key in `env.example` is empty.

- [ ] **Step 2: Run** `uv run --frozen pytest tests/oracle/test_make_env.py -q` — Expected: FAIL.
- [ ] **Step 3: Implement `make-env.sh`** with `openssl rand -base64 48 | tr -d '/+=\n'` per secret, `umask 077`; empty placeholders for owner-supplied values (Firebase, rclone, Healthchecks, Sentry, images, standby IP).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(oracle): generate production secrets on the VM` with pathspecs.

### Task 3: Bootstrap and systemd units

**Files:**
- Create: `infra/oracle/bootstrap.sh`, `infra/oracle/systemd/sanket.service`, `sanket-backup.{service,timer}`, `sanket-drill.{service,timer}`, `sanket-watchdog.{service,timer}`, `sanket-partitions.{service,timer}`
- Test: `backend/tests/oracle/test_bootstrap.py`

**Interfaces:**
- Consumes: `make-env.sh` (called only when `/opt/sanket/.env` is absent).
- Produces: units call `/opt/sanket/bin/{backup.sh,restore-drill.sh,watchdog.sh}` and `docker compose -f /opt/sanket/compose.yml`; the partitions unit runs `docker compose exec -T postgres psql -U sanket_app -d sanket -v ON_ERROR_STOP=1 -c "SELECT * FROM sanket_maintain_partitions();"` (same call as `infra/cron/partition-maintenance-cronjob.yaml`).

- [ ] **Step 1: Write the failing tests:**
  - `test_all_scripts_are_strict`: every `infra/oracle/**/*.sh` starts with `#!/usr/bin/env bash`, contains `set -euo pipefail`, and `bash -n` exits 0.
  - `test_opens_web_ports_past_oracle_iptables` (Review Focus 1): bootstrap contains `iptables -I INPUT` rules for ports 80 and 443 placed before the image's REJECT, and `netfilter-persistent save`; ufw allows exactly 22, 80, 443.
  - `test_ssh_hardened`: writes `PasswordAuthentication no` and `PermitRootLogin no` into `/etc/ssh/sshd_config.d/`.
  - `test_installs_required_packages`: installs `docker-ce docker-compose-plugin unattended-upgrades fail2ban rclone age`.
  - `test_swap_and_log_limits`: creates a 4G swap file; sets Docker `log-opts` max-size 10m / max-file 3; journald `SystemMaxUse=`.
  - `test_does_not_regenerate_env` (Review Focus 3): `make-env.sh` invocation is guarded by `[ ! -f /opt/sanket/.env ]`.
  - `test_timers_use_ist` (Review Focus 5): each `.timer` has `OnCalendar` with `Asia/Kolkata` and the times from Global Constraints; `Persistent=true` on backup and drill.
  - `test_service_starts_stack`: `sanket.service` has `ExecStart=/usr/bin/docker compose -f /opt/sanket/compose.yml up -d`, `User=sanket`, `After=docker.service`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `bootstrap.sh` as idempotent functions (`install_packages`, `harden_ssh`, `open_firewall`, `make_swap`, `create_user_and_tree`, `install_units`, `ensure_env`), executed in order by `main`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(oracle): idempotent VM bootstrap and systemd timers`.

### Task 4: Health-gated deploy with rollback

**Files:**
- Create: `infra/oracle/deploy.sh`, `infra/oracle/sanket-config.js.tmpl`
- Test: `backend/tests/oracle/test_deploy.py`, shims in `backend/tests/oracle/shims/` (`docker`, `curl` — bash scripts that append argv to `$SHIM_LOG` and fail when `$SHIM_FAIL` matches)

**Interfaces:**
- Consumes: `.env` keys from Task 2; compose service names from Task 1.
- Produces: `deploy.sh <backend-ref> <ml-ref> <frontend-ref>`; writes `state/current` and `state/previous` (three lines `BACKEND_IMAGE=… ML_IMAGE=… FRONTEND_IMAGE=…`); exit 0 healthy, 2 migration failed (nothing changed), 3 rolled back.

- [ ] **Step 1: Write the failing tests:**
  - `test_happy_path_order`: shim log shows, in order: `pull` ×3 → `exec postgres pg_dump` (snapshot to `backups/pre-deploy-`) → `ALTER ROLE sanket_app` (password from env, passed via stdin, not argv) → `run --rm backend python -m alembic upgrade head` → `up -d` → health probes of `/livez`, `/health`, ML `/ready`; `state/current` holds the new refs and `state/previous` the old ones.
  - `test_migration_failure_changes_nothing`: `SHIM_FAIL=alembic` → exit 2, no `up -d`, `state/current` unchanged.
  - `test_unhealthy_release_rolls_back`: `SHIM_FAIL=/health` → exit 3, a second `up -d` with the previous refs, `state/current` still the previous refs.
  - `test_slow_ml_is_waited_for` (Review Focus 2): `HEALTH_TIMEOUT_S` defaults to 600; ML `/ready` failing for the first 5 probes then passing → exit 0.
  - `test_keeps_two_image_generations` (Review Focus 4): after success, `docker image rm` is called only for refs that are neither current nor previous.
  - `test_writes_runtime_config`: `state/sanket-config.js` contains `window.__SANKET_CONFIG__` with `apiKey`, `authDomain`, `projectId`, `appId` from `.env`, and no other env value.
  - `test_secrets_never_in_argv`: no shim log line contains any `.env` secret value.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `deploy.sh` with functions `pull`, `snapshot`, `set_role_passwords`, `migrate`, `start`, `wait_healthy <timeout>`, `rollback`, `prune_images`, `write_runtime_config`; health probes go through `docker compose exec -T caddy wget`/`curl` against internal names so no port opens. It also copies `backend/sql/*.sql` into `initdb/` when shipping from the repo (the workflow rsyncs `infra/oracle` and `backend/sql`).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(oracle): health-gated deploy with automatic rollback`.

### Task 5: Backups, restore drill and restore

**Files:**
- Create: `infra/oracle/backup.sh`, `infra/oracle/restore-drill.sh`, `infra/oracle/restore.sh`
- Modify: `docs/RUNBOOK.md` (Oracle: backup, drill, full restore)
- Test: `backend/tests/oracle/test_backup.py` (shims: `docker`, `age`, `rclone`, `curl`)

**Interfaces:**
- Consumes: `.env` (`RCLONE_REMOTE`, `BACKUP_PASSPHRASE_FILE`, `HC_BACKUP_URL`, `HC_DRILL_URL`).
- Produces: remote objects `daily/sanket-<YYYYMMDD-HHMM>.dump.age`, `monthly/sanket-<YYYYMM>.dump.age` (first backup of each month), `artifacts/ml-<YYYYMMDD>.tar.age` (Sundays).

- [ ] **Step 1: Write the failing tests:**
  - `test_encrypts_before_upload`: `rclone copy` only ever receives `*.age` files; `age -p`/`--passphrase` reads from the passphrase file, never argv.
  - `test_pings_success_and_failure`: success → `curl` to `$HC_BACKUP_URL`; `SHIM_FAIL=pg_dump` → `curl` to `$HC_BACKUP_URL/fail` and exit non-zero.
  - `test_prunes_local_and_remote` (Review Focus 4): local `backups/` files older than 7 days removed; `rclone delete --min-age 30d` on `daily/`, `--min-age 365d` on `monthly/`.
  - `test_drill_passes_on_matching_counts`: shimmed `psql` returns equal counts and revision → exit 0, ping `$HC_DRILL_URL`, throwaway container removed.
  - `test_drill_fails_on_drift`: restored `historical_sales` 2% lower → exit non-zero, ping `/fail`, container still removed.
  - `test_drill_fails_if_app_role_can_bypass_rls`: restored `sanket_app` `rolbypassrls = t` → fail.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the three scripts (`restore.sh` interactive: pick dump, confirm by typing the database name, stop app services, `pg_restore --clean`, start, health check) and the RUNBOOK section.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(oracle): encrypted off-box backups with weekly restore drill`.

### Task 6: Watchdog

**Files:**
- Create: `infra/oracle/watchdog.sh`
- Test: `backend/tests/oracle/test_watchdog.py`

**Interfaces:**
- Consumes: `HC_WATCHDOG_URL`, `STANDBY_PRIVATE_IP` (lag check skipped when empty).

- [ ] **Step 1: Write the failing tests:** `test_restarts_unhealthy_containers` (shim `docker ps --filter health=unhealthy` returns `sanket-backend-1` → `docker restart sanket-backend-1`); `test_alerts_on_disk_over_80` (shim `df` reports 81% → ping `/fail` with a message naming disk); `test_alerts_on_low_memory` (`/proc/meminfo` override via `MEMINFO_FILE`, 9% available → fail); `test_alerts_on_replica_lag` (shim psql lag 301 s → fail); `test_quiet_when_healthy` (success ping only).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(oracle): watchdog for unhealthy containers, disk, memory and replica lag`.

### Task 7: Streaming standby on the micro VM

**Files:**
- Create: `infra/oracle/standby/setup-primary.sh`, `infra/oracle/standby/setup-replica.sh`, `infra/oracle/standby/promote.sh`, `infra/oracle/postgres/pg_hba.conf`
- Modify: `docs/RUNBOOK.md` (standby promotion and re-pointing the app)
- Test: `backend/tests/oracle/test_standby.py`

**Interfaces:**
- Consumes: `STANDBY_PRIVATE_IP`, a `SANKET_REPLICATION_PASSWORD` key (add to Task 2's list and test).
- Produces: replication role `sanket_replicator` (REPLICATION, LOGIN, no other rights); `pg_hba` line `host replication sanket_replicator ${STANDBY_PRIVATE_IP}/32 scram-sha-256`; postgres publishes 5432 only on the VM's private IP (compose override written by `setup-primary.sh`, kept out of the public interface; Task 1's port test allows exactly this one private-IP binding).

- [ ] **Step 1: Write the failing tests:** `test_hba_allows_only_standby` (only one `replication` line, `/32`, scram); `test_hba_keeps_container_access` (keeps `local all all trust` for the in-container socket that deploy, backup and partition jobs use, and `host all all <docker-network-cidr> scram-sha-256` for the app containers; no `0.0.0.0/0` line); `test_replica_uses_basebackup_and_standby_signal` (`pg_basebackup -R`); `test_promote_requires_confirmation` (reads typed hostname before `pg_ctl promote`); `test_primary_port_not_public` (override binds `${PRIVATE_IP}:5432:5432`, never `0.0.0.0`).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** (replica runs `pgvector/pgvector:pg16` in Docker with `mem_limit: 640m`, `shared_buffers=128MB`). **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(oracle): streaming standby on the free micro VM`.

### Task 8: Error tracking hook (backend and ML)

**Files:**
- Create: `backend/app/core/error_tracking.py`, `backend/ml/sanket_ml/error_tracking.py`
- Modify: `backend/app/config.py` (`sentry_dsn: SecretStr | None = None`, `sentry_traces_sample_rate: float = Field(default=0.0, ge=0, le=1)`), `backend/app/main.py` (call at startup), `backend/ml/sanket_ml/config.py` (`sentry_dsn` → `ML_SENTRY_DSN`), ML app startup, `backend/pyproject.toml` + `uv.lock`, `backend/ml/pyproject.toml` + `uv.lock` (`sentry-sdk[fastapi]>=2`), `infra/oracle/compose.yml` (`SENTRY_DSN`, `ML_SENTRY_DSN: ${SENTRY_DSN}`)
- Test: `backend/tests/test_error_tracking.py`, `backend/ml/tests/test_error_tracking.py`

**Interfaces:**
- Produces: `init_error_tracking(settings: Settings) -> bool` (backend) and `init_error_tracking(settings: MLSettings) -> bool` (ML); `before_send(event: dict, hint: dict) -> dict | None`.

- [ ] **Step 1: Write the failing tests:** `test_off_without_dsn` (returns False; `sentry_sdk.init` not called — monkeypatch); `test_on_with_dsn_and_no_pii` (init called with `send_default_pii=False`, `environment=settings.app_env`, `release=GIT_SHA`, `traces_sample_rate=0.0`); `test_before_send_scrubs_secrets` (event with `request.query_string="token=abc"`, `extra={"password": "x"}`, exception message containing `postgresql://u:pw@h/db` → all redacted, reusing `app.core.logging._scrub`).
- [ ] **Step 2: Run** both — FAIL. **Step 3: Implement; add the dependency with `uv add` in each project.** **Step 4: Run** both, then the full backend and ML suites — PASS.
- [ ] **Step 5: Commit** `feat(ops): opt-in, scrubbed error tracking for backend and ML`.

### Task 9: arm64 images and the deploy workflow

**Files:**
- Modify: `.github/workflows/build-images.yml` (matrix `runner: [ubuntu-24.04, ubuntu-24.04-arm]`, push per-arch digests, then `docker buildx imagetools create` a multi-arch manifest; outputs the three manifest digests)
- Create: `.github/workflows/deploy-oracle.yml`
- Test: `backend/tests/oracle/test_workflows.py`

**Interfaces:**
- Consumes: `deploy.sh` (Task 4) and repo secrets `ORACLE_HOST`, `ORACLE_USER`, `ORACLE_SSH_KEY`, `ORACLE_KNOWN_HOSTS` in environment `production`.
- Produces: `deploy-oracle.yml` with `workflow_dispatch` input `build_run_id`; rsyncs `infra/oracle/` and `backend/sql/` to `/opt/sanket/`, then `ssh … /opt/sanket/bin/deploy.sh <refs>`.

- [ ] **Step 1: Write the failing tests:** `test_build_matrix_includes_arm64`; `test_deploy_is_manual_and_gated` (`on` has only `workflow_dispatch`; job `environment: production`); `test_ssh_pins_host_key` (writes `ORACLE_KNOWN_HOSTS` to `known_hosts`, uses `StrictHostKeyChecking=yes`, never `no`); `test_refs_are_digests` (deploy refuses refs without `@sha256:`); `test_no_secret_echo` (no `echo ${{ secrets.` in either file).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS; `actionlint` if available, else YAML parse only (say which).
- [ ] **Step 5: Commit** `ci(oracle): arm64 images and a gated SSH deploy`.

### Task 10: Owner guide and local rehearsal

**Files:**
- Create: `docs/deploy/oracle-free-tier.md` (owner steps 1–7 from the spec, click by click, including the Pay As You Go decision with a budget alert, the A1 capacity retry, Firebase project + switching off client sign-up, UptimeRobot/Healthchecks/Sentry setup, GitHub secrets), `infra/oracle/rehearsal/compose.override.yml` (`APP_ENV=staging`, Caddy `tls internal`, `SANKET_DOMAIN=sanket.localhost`), `docs/audit/2026-12-16-oracle-rehearsal/REPORT.md`

- [ ] **Step 1:** Build amd64 images locally (`docker compose build` with the prod Dockerfiles), generate an env with `make-env.sh` into a scratch dir, run the stack with the rehearsal override. Expected: all services healthy; `https://sanket.localhost` serves the app (sign-in not exercised).
- [ ] **Step 2:** `deploy.sh` with a backend image whose `/health` is broken (build arg) → exit 3 and the previous release serving. Expected: rollback within the budget.
- [ ] **Step 3:** `backup.sh` to a local rclone remote (`type = local`), then `restore-drill.sh` → pass; tamper one byte of the dump → drill fails and pings `/fail` (local Healthchecks stand-in: a `python -m http.server` log).
- [ ] **Step 4:** `watchdog.sh` after `docker kill --signal=STOP` on frontend makes it unhealthy → restarted.
- [ ] **Step 5:** Write the rehearsal REPORT with commands and real output; commit guide, override and report.

### Task 11: Live deployment (blocked on the owner's Oracle account, Firebase project and accounts)

- [ ] **Step 1:** Owner adds this machine's public key to the VM; Claude runs `bootstrap.sh`, `make-env.sh`, fills owner-supplied values, installs the Firebase JSON.
- [ ] **Step 2:** First deploy with `deploy.sh` from this machine; then through `deploy-oracle.yml`.
- [ ] **Step 3:** Signed-in walk of every sidebar page; a real backup and drill; UptimeRobot alert test (stop caddy for 6 minutes); watchdog test; standby setup and a promotion rehearsal on a copy.
- [ ] **Step 4:** Update `docs/audit/2026-12-15-production-readiness/REPORT.md` scores with the evidence; nothing scores higher without it.
