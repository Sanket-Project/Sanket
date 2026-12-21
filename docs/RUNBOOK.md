# SANKET Runbook

Common incidents and how to recover. Pages by service.

## Backend (FastAPI, port 8000)

### Symptom: `/api/v1/health` reports an unreachable database

1. Check Postgres pod:
   `kubectl -n sanket get pods -l cnpg.io/cluster=postgres -o wide`
2. Verify the managed runtime secret version and target pooler with the
   environment operator. Keep rendered credentials out of terminal output.
3. Tail backend logs for `database.healthcheck.failed`. The exception type
   pinpoints the cause:
   - `OperationalError` → network / pod not ready
   - `InvalidAuthorizationSpecificationError` → password mismatch
   - `InsufficientPrivilegeError` → `sanket_app` role lacks GRANTs from
     the current migration head. Check grants against the applied migrations.

### Symptom: backend pods CrashLoopBackOff in production with `ValueError: Firebase is not configured ... APP_ENV=production`

The production overlay sets `APP_ENV=production`. `config.require_firebase_in_production`
refuses to boot in production unless Firebase is configured (the local dev-login
fallback must never be active in prod). The fix is to populate the
`sanket-firebase` secret — it ships with `REPLACE_ME` placeholders.

```bash
# 1. Project id (required). With GKE Workload Identity this alone is enough.
kubectl -n sanket create secret generic sanket-firebase \
  --from-literal=FIREBASE_PROJECT_ID=<your-firebase-project> \
  --from-literal=FIREBASE_CREDENTIALS_PATH=/var/run/secrets/firebase/service-account.json \
  --from-file=service-account.json=./firebase-sa.json \
  --dry-run=client -o yaml | kubectl apply -f -
# 2. Roll the backend so it picks up the new secret.
kubectl -n sanket rollout restart deployment/backend
```

Two supported credential modes (see `infra/kubernetes/base/secrets.yaml`):
- **Workload Identity / ADC** — set only `FIREBASE_PROJECT_ID` and drop the
  service-account file; firebase-admin uses application-default credentials.
- **Service-account JSON** — set `FIREBASE_CREDENTIALS_PATH` and mount the JSON
  via the `service-account.json` secret key (already wired as the
  `firebase-credentials` volume on the backend Deployment).

Verify before rolling: `kubectl -n sanket get secret sanket-firebase -o jsonpath='{.data.FIREBASE_PROJECT_ID}' | base64 -d`
must not print `REPLACE_ME`.

Staging/dev deliberately keep the dev-login fallback: the staging overlay blanks
`FIREBASE_PROJECT_ID`/`FIREBASE_CREDENTIALS_PATH` (`Settings.firebase_enabled == False`),
and `APP_ENV=staging` does not trigger the production guard.

### Symptom: 401s on every request after a deploy

The JWT secret rotated. Issue an org-wide forced re-login by bumping the
secret in `sanket-secrets` *and* clearing all rows from `refresh_tokens`:

```sql
TRUNCATE refresh_tokens;
```

### Symptom: `429 Rate limit exceeded` cluster-wide

In-process token-bucket — the buckets reset when a pod restarts. If sustained,
either raise `RATE_LIMIT_PER_MINUTE` env on the deployment OR switch to the
Redis-backed implementation (see `app/middleware/rate_limit.py` header).

## ML API (FastAPI, port 8001)

### Symptom: `/health` shows `"chronos_preloaded": false`

The lifespan preload failed. Most common causes:

| Cause | Diagnosis | Fix |
|------|-----------|-----|
| HF download blocked by NetworkPolicy | `kubectl logs <pod> \| grep huggingface` | Add egress allow for huggingface.co |
| OOM during model decode | `kubectl describe pod` shows OOMKilled | Raise memory request to 8Gi for T5-Large |
| Wrong `chronos-forecasting` version | ImportError in logs | Pin to >=1.4 |

The first `POST /forecast` will retry the load — if it succeeds the gauge
flips to `true`. Otherwise the request returns 503.

### Symptom: forecast request hangs > 60s

If trained-path: ensemble.joblib may have a stale torch reference. Check
artifact directory mtime; the simplest fix is to delete the artifact dir
and let it re-train or fall back to zero-shot.

If zero-shot: usually means context history is unusually long. The default
caps at 104 weeks per series and 500 series — increase the K8s memory
request before raising those bounds.

## Database

### Symptom: `permission denied for table products` from the application

The `sanket_app` role is missing a grant. Re-apply RLS file:
```bash
psql -U postgres -d sanket -f backend/sql/003_rls_policies.sql
```

### Symptom: query returns zero rows even though data exists

You forgot `SET LOCAL app.current_tenant_id`. The RLS policy hides everything
when the GUC is empty. Always go through `Database.session(tenant_id=…)`,
never `engine.connect()` directly from request paths.

### Symptom: `historical_sales` partition write fails

The default partition range covers 2022–2027. After Jan 2028, create new
quarterly partitions. The DO block in `002_schema.sql` shows the template.

## Pharma / GxP

### Symptom: A QA release endpoint returns 422 `cold chain missing temperature`

The batch row has `cold_chain_required=TRUE` but `storage_temp_min_c/max_c`
are NULL. This is intentional — the SQL `chk_cold_chain_temps` CHECK
constraint enforces it. Operator must record temperatures before release.

### Symptom: an auditor reports missing audit rows

The `audit_log` table is protected by `RULE no_update_audit / no_delete_audit`,
so the only ways rows can be missing are:
1. The application failed to call `audit.record()` — grep for `audit.write.failed`
   in structured logs (the helper swallows errors so as not to block business
   logic; failures are logged with full context).
2. The DB was restored from a backup taken before the action. Cross-check with
   the application's structured log stream which mirrors every audited event.

## Deploys

### Rollback

```bash
# Last good image tag
kubectl -n sanket set image deployment/backend api=ghcr.io/sanket/backend:sha-<good>
kubectl -n sanket rollout status deployment/backend
```

Or via Kustomize: edit `infra/kubernetes/overlays/<env>/kustomization.yaml`
`images.newTag` and re-apply.

### Stuck rollout

```bash
kubectl -n sanket rollout undo deployment/backend
kubectl -n sanket describe pod -l app=backend | tail -50
```

## Phase 1 hardening — HA, pooling, admission control, idempotency

Database HA, PgBouncer, backups, and PITR have a dedicated runbook:
[`docs/DISASTER_RECOVERY.md`](DISASTER_RECOVERY.md).

### Symptom: ML forecasts return `429 inference overloaded`

Admission control in the ML API is shedding load (see
`sanket_ml/inference/throttle.py`). The `detail` says which limit hit:
- `tenant_rate_limited` — one tenant exceeded `ML_INFERENCE_TENANT_RATE_PER_MIN`.
- `overloaded` / `queue_timeout` — the replica is at capacity.

```bash
curl -s http://ml-api:8001/health | jq .throttle      # inflight / capacity / counters
curl -s http://ml-api:8001/metrics | grep rejected     # per-reason counters
```
Fix: scale `ml-api` replicas, or raise `ML_INFERENCE_MAX_CONCURRENT` if CPU has
headroom. Alert: `SanketInferenceLoadShedding`.

### Symptom: background pollers / webhook retries appear to run multiple times

They shouldn't — singleton loops are gated by a Redis leader lease
(`app/core/distributed_lock.py`). If you see duplicates:
```bash
# Who holds the lease?
redis-cli get sanket:leader:background-singletons
# Logs on each replica:
kubectl -n sanket logs -l app=backend | grep -E "leader.(acquired|lost|singletons)"
```
If `REDIS_URL` is unset, every replica runs the loops in-process (expected in
single-node dev). Ensure `REDIS_URL` is set in multi-replica environments.

### Symptom: a client double-submitted and got two side effects

Have clients send an `Idempotency-Key` header on mutating requests. With Redis
configured, retries replay the first response (`Idempotency-Replayed: true`
header) and never re-execute. Without Redis the middleware is a pass-through —
confirm `REDIS_URL` is set.

### Symptom: provider webhook processed twice

Replay protection (`app/core/webhook_replay.py`) de-dupes on the provider
delivery id (`X-Shopify-Webhook-Id`) and rejects stale
events. A duplicate is logged (`*.webhook.replay_dropped`) and acked 200 so the
provider stops retrying. If Redis is down it fails *open* (processes the event)
to avoid dropping legitimate traffic.

### Preflight: secrets audit

Before any deploy:
```bash
APP_ENV=production python -m app.scripts.audit_secrets   # exits non-zero on criticals
```
The app also fails closed at startup in production on weak/default secrets.

## Oracle VM (one-server production)

Everything lives in `/opt/sanket` on the VM and runs as the `sanket` user:
`sudo -u sanket /opt/sanket/bin/<script>`. Setup is in
`docs/deploy/oracle-free-tier.md`; the scripts are in `infra/oracle/`.

### Backups: what exists and where

`backup.sh` runs every night at 02:00 IST (`sanket-backup.timer`). Each
backup is three files, encrypted with age to `secrets/backup.agekey.pub`
before they touch the disk:

| File | Holds |
|---|---|
| `sanket-<YYYYMMDD-HHMM>.dump.age` | the whole database (`pg_dump -Fc --create`) |
| `sanket-<YYYYMMDD-HHMM>.roles.age` | the database roles, without passwords |
| `sanket-<YYYYMMDD-HHMM>.manifest.age` | row counts and Alembic revision when it was taken |

Kept 7 days in `/opt/sanket/backups`, 30 days under `daily/` in the bucket,
and the first backup of each month for a year under `monthly/`. The ML
artifacts volume goes to `artifacts/` once a week (plus `mlflow_runs`). The
`backups/` folder also holds the age-encrypted `pre-deploy-*.dump.age` and
`pre-restore-*.dump.age` snapshots (7 days, folder readable by `sanket` only).

**The backup key.** Only `secrets/backup.agekey.pub` lives on the production VM;
keep the private `backup.agekey` offline in your password manager and on the
dedicated off-box recovery/drill host. If the VM is lost and the key with it,
the backups cannot be read by anyone.

### Symptom: Healthchecks.io emails "backup is down" or a `/fail`

The email body names the step that failed. Then:

```bash
sudo journalctl -u sanket-backup --since today        # the whole run
sudo -u sanket /opt/sanket/bin/backup.sh              # try again by hand
```

- `reading settings`: `RCLONE_REMOTE` or the backup key is missing from
  `.env` / `secrets/`.
- `counting rows`, `database dump`: `docker compose ps postgres`; is the
  database up?
- `upload to ...`: the bucket or `secrets/rclone.conf` is wrong, or the
  Customer Secret Key was revoked. `rclone lsd "$RCLONE_REMOTE"` (with
  `RCLONE_CONFIG=/opt/sanket/secrets/rclone.conf`) shows the error.
- No email at all but no ping either: the timer is not running —
  `systemctl list-timers 'sanket-*'`.

### Symptom: the Sunday restore drill fails

`restore-drill.sh` (Sunday 04:00 IST) restores the newest backup into a
throwaway container and checks it. The email lists every problem:

- *more than 1% apart*: the restored table does not hold what the backup
  recorded when it was taken. Treat that night's backup as bad: run
  `backup.sh` by hand, then `restore-drill.sh` by hand.
- *the newest backup predates the last release*: a release with a migration
  went out after the last backup. Run `backup.sh` by hand; the next drill
  passes.
- *sanket_app restored as superuser|bypassrls*: someone changed the app's
  database role. Row-level security no longer separates workspaces. Fix it on
  live now: `ALTER ROLE sanket_app NOSUPERUSER NOBYPASSRLS;` (as `postgres`),
  then find out who changed it.
- *no backup under ...*: backups are not reaching the bucket; see the backup
  symptom above.

### Symptom: Healthchecks.io emails about the watchdog

`watchdog.sh` runs every two minutes. Its `/fail` email lists what it found:

- *restarted sanket-…-1*: Docker marked that container unhealthy and the
  watchdog restarted it. Once is noise; again and again means look at
  `docker compose logs --tail 200 <service>`.
- *disk is N% used*: `docker system df`, then
  `docker image prune` (deploy.sh keeps the current and previous releases)
  and old files in `backups/` (7 days are kept on purpose).
- *only N% of memory is available*: `docker stats --no-stream`; the ML API
  is the usual suspect (`ML_INFERENCE_MAX_CONCURRENT` in compose).
- *the standby is …*: see the standby section below.
- *watchdog is down* with no `/fail` before it: the VM itself stopped
  answering. Check the Oracle console (instance state, and whether Oracle
  reclaimed an idle instance).

### Full restore onto a fresh VM

1. Bootstrap the new VM and copy the old `.env` and `secrets/` across if you
   still have them. Otherwise run `make-env.sh` and put your saved
   `backup.agekey` into `secrets/`; then `age-keygen -y secrets/backup.agekey
   > secrets/backup.agekey.pub`. Also bring back `secrets/rclone.conf`.
2. Deploy the release you want once: `deploy.sh <backend> <ml> <frontend>`.
   It creates an empty database and records the images.
3. `sudo -u sanket /opt/sanket/bin/restore.sh`. Pick a backup from the list
   (newest first: local, then `daily/`, then `monthly/`), read what it holds,
   and type `sanket` to go ahead.

The script stops the app (including `release-worker` if active), saves the current database to
`backups/pre-restore-<time>.dump.age`, re-creates the roles and the database from
the backup (`ON_ERROR_STOP=1`), runs migrations up to the deployed release, sets the role
passwords (including `sanket_replicator` when `STANDBY_PRIVATE_IP` is set) from `.env`, and starts the app behind the health check. Then point
DNS at the new VM if its address changed.

### Symptom: Incident escalation, SEV levels, or suspected breach

Follow [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) for SEV1–SEV4 SLAs, status
update templates, 72-hour GDPR breach notification, and blameless postmortems.

### Restore after bad data (same VM)

Same command: `restore.sh`, or name the backup directly:
`restore.sh daily/sanket-20261220-0200.dump.age`. Everything written since
that backup is lost, so agree the point in time with the customer first.

### Putting a pre-deploy or pre-restore snapshot back

`restore.sh` takes encrypted nightly backups only. To go back to an encrypted
`backups/pre-*.dump.age` snapshot (written just before a deploy or restore):

```bash
cd /opt/sanket
docker compose stop backend worker ml-api frontend release-worker
docker compose exec -T postgres dropdb -U postgres --force sanket
docker compose exec -T postgres createdb -U postgres sanket
age -d -i /path/to/offline/backup.agekey backups/pre-deploy-<ts>.dump.age \
  | docker compose exec -T postgres pg_restore -U postgres -d sanket --exit-on-error
docker compose up -d
```

After going back past a migration, deploy the release that matches that
schema (its refs are in `state/previous`), not the newer one.

### Standby: setting it up

Physical streaming requires matching ARM64 A1 machines, PostgreSQL versions,
extensions and locale. Check tenancy quota and cost before provisioning.
If there is no second ARM machine, use encrypted backups and plan for up
to a day of lost writes. Streaming is asynchronous. Measure lag before
estimating data loss. Physical WAL carries schema and sequence changes.

1. Create the standby VM (Ubuntu, same VCN and subnet as the main VM). Note
   both VMs' *Private IPv4 address* from their pages in the Oracle console.
2. Security list: allow TCP 5432 from the standby's private address `/32`
   only. Never from `0.0.0.0/0`.
3. Obtain a PostgreSQL server certificate with the primary private IP in an
   IP subject alternative name from your private CA. Keep the CA signing key
   off both hosts. On the primary, install the signed chain and matching
   server key from a secure staging directory. Verify the postgres group ID
   in the deployed image before installation.

   ```bash
   cd /opt/sanket
   test "$(docker compose exec -T postgres id -g postgres)" = 999 || exit 1
   openssl verify -CAfile /secure/root.crt -verify_ip "$PRIMARY_IP" /secure/server.crt || exit 1
   sudo install -d -m 755 secrets/tls
   sudo install -m 644 /secure/server.crt secrets/tls/server.crt
   sudo install -o root -g 999 -m 640 /secure/server.key secrets/tls/server.key
   ```

   On the main VM: `sudo -u sanket /opt/sanket/bin/standby/setup-primary.sh
   <main-private-ip> <standby-private-ip>`. It recreates the postgres
   container (a few seconds without a database), so pick a quiet hour.
4. On the standby VM: install Docker (`sudo apt-get install -y docker.io
   docker-compose-v2`, then add your user to the `docker` group), copy
   `infra/oracle/standby/` to `/opt/sanket-standby/`, install the issuing
   CA certificate there as `root.crt` (0644). Put the value of
   `SANKET_REPLICATION_PASSWORD` from the main VM's `.env` into
   `/opt/sanket-standby/replication.password` (`chmod 600`), and run
   `/opt/sanket-standby/setup-replica.sh <main-private-ip>`.

From then on the watchdog on the main VM alerts when the standby is more
than 300 s behind or not streaming.

### Symptom: the standby is behind or not streaming

On the main VM:

```bash
cd /opt/sanket
docker compose exec -T postgres psql -U postgres -c \
  "SELECT client_addr, state, replay_lag, ssl, slot_name, wal_status FROM pg_stat_replication JOIN pg_stat_ssl USING(pid) LEFT JOIN pg_replication_slots ON active_pid=pid;"
```

- No row: the standby is not connected. On the standby VM:
  `docker compose -f /opt/sanket-standby/compose.yml logs --tail 50 postgres`.
  The usual causes are the security list, a changed private address (run
  `setup-primary.sh` again with the new one), or a rotated
  `SANKET_REPLICATION_PASSWORD`.
- Require `ssl=t`, `state=streaming` and `slot_name=sanket_standby`.
  PostgreSQL limits slot retention to 2 GB at checkpoints. On lost WAL,
  stop the standby, preserve its volume and check the latest offsite backup.
  With the old standby fenced, drop only the inactive lost slot on the primary
  using `SELECT pg_drop_replication_slot(slot_name) FROM pg_replication_slots WHERE slot_name='sanket_standby' AND NOT active AND wal_status='lost';`.
  Repeat primary setup, then reseed on a fresh standby volume.

### Losing the main VM: promote the standby

Fence the primary and disable automatic restarts before promotion. Confirm
that it cannot accept writes. Restore onto a full-size replacement ARM host
before resuming application traffic.

1. On the standby VM: `/opt/sanket-standby/promote.sh` (type the machine's
   name to confirm).
2. Dump it: `docker compose -f /opt/sanket-standby/compose.yml exec -T
   postgres pg_dump -U postgres -d sanket -Fc > sanket-promoted.dump` and the
   roles: `... exec -T postgres pg_dumpall -U postgres --roles-only
   --no-role-passwords > sanket-promoted.roles.sql`.
3. Build the new main VM (bootstrap, `.env` and `secrets/` from your password
   manager, one `deploy.sh`), copy both files across, then on it:

   ```bash
   cd /opt/sanket
   docker compose stop backend worker ml-api frontend
   docker compose exec -T postgres psql -U postgres -d postgres -q < sanket-promoted.roles.sql
   docker compose exec -T postgres dropdb -U postgres --force sanket
   docker compose exec -T postgres createdb -U postgres sanket
   docker compose exec -T postgres pg_restore -U postgres -d sanket < sanket-promoted.dump
   ```

   then `deploy.sh` with the current refs (it runs migrations and sets the
   role passwords) and point DNS at the new VM.
4. The promoted standby is now a dead end. Delete its copy
   (`docker compose ... down -v`) and set it up again against the new main VM.

If the standby is unusable too, restore the newest nightly backup instead
(`restore.sh`, above).

### Oracle partition maintenance

Configure a daily Healthchecks.io check for 03:00 Asia/Kolkata with an hour
of grace. Set HC_PARTITIONS_URL on the VM. The persistent timer catches up
after downtime. The service reports success or failure on exit and records
failures in the system journal. Missing pings require investigation too.

```bash
systemctl list-timers sanket-partitions.timer
journalctl -u sanket-partitions.service -n 100
sudo systemctl start sanket-partitions.service
systemctl status sanket-partitions.service
```

Before retrying, check database availability, disk space and the application
role's execute grant. Escalate a recurring failure before the next partition
boundary to avoid blocked sales and forecast writes.
