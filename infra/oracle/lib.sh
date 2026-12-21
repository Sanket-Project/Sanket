#!/usr/bin/env bash
# Shared by the scripts in /opt/sanket/bin; sourced, never run on its own.
# SANKET_HOME (default /opt/sanket) is the VM tree. Nothing here prints a
# secret: values from .env reach programs through stdin or the environment.
set -euo pipefail

SANKET_HOME=${SANKET_HOME:-/opt/sanket}
ENV_FILE="$SANKET_HOME/.env"
HEALTH_INTERVAL_S=${HEALTH_INTERVAL_S:-10}

# The app's database roles and the .env key holding each one's password.
ROLE_PASSWORDS=(
  sanket_app:SANKET_APP_DB_PASSWORD
  sanket_scheduler:SANKET_SCHEDULER_DB_PASSWORD
  sanket_platform_read:SANKET_PLATFORM_DB_PASSWORD
  sanket_replicator:SANKET_REPLICATION_PASSWORD
)

# What a backup records and the restore drill compares (row counts).
DRILL_TABLES=(tenants users historical_sales forecast_results)

log() { printf '==> %s\n' "$*"; }

# compose.override.yml exists once standby/setup-primary.sh has run (it
# publishes Postgres on the private address); every call must include it.
compose() {
  local files=(-f "$SANKET_HOME/compose.yml")
  if [ -f "$SANKET_HOME/compose.override.yml" ]; then files+=(-f "$SANKET_HOME/compose.override.yml"); fi
  docker compose "${files[@]}" "$@"
}

# A value from .env; empty when the key is missing or blank.
env_get() { { grep -E "^$1=" "$ENV_FILE" 2>/dev/null || true; } | tail -n 1 | cut -d= -f2-; }

sql_quote() { printf "'%s'" "${1//\'/\'\'}"; }

# Prints the name of the first role password missing from .env; status 1 if any.
missing_role_password() {
  local pair
  for pair in "${ROLE_PASSWORDS[@]}"; do
    if [[ "$pair" == sanket_replicator:* && -z "$(env_get STANDBY_PRIVATE_IP)" ]]; then continue; fi
    if [ -z "$(env_get "${pair#*:}")" ]; then
      echo "${pair#*:}"
      return 1
    fi
  done
}

# Every app role gets its password from .env, through stdin (never argv).
# ALTER ROLE ... PASSWORD '' would clear a password, so a blank one refuses.
set_role_passwords() {
  local pair sql=""
  missing_role_password >/dev/null || return 1
  for pair in "${ROLE_PASSWORDS[@]}"; do
    if [[ "$pair" == sanket_replicator:* ]]; then
      if [ -n "$(env_get SANKET_REPLICATION_PASSWORD)" ]; then
        sql+="SELECT 'ALTER ROLE sanket_replicator PASSWORD ' || quote_literal($(sql_quote "$(env_get SANKET_REPLICATION_PASSWORD)")) WHERE EXISTS (SELECT FROM pg_roles WHERE rolname='sanket_replicator') \gexec"$'\n'
      fi
      continue
    fi
    sql+="ALTER ROLE ${pair%%:*} WITH PASSWORD $(sql_quote "$(env_get "${pair#*:}")");"$'\n'
  done
  printf '%s' "$sql" | compose exec -T postgres psql -U postgres -d sanket -v ON_ERROR_STOP=1 -q >/dev/null
}

# alembic upgrade head in a one-off backend container, as postgres. With a ref,
# that image; without, the release recorded in .env.
run_migrations() {
  local url
  url=$(env_get MIGRATION_DATABASE_URL)
  if [ -n "${1:-}" ]; then
    MIGRATION_DATABASE_URL=$url BACKEND_IMAGE=$1 compose run --rm -e MIGRATION_DATABASE_URL backend python -m alembic upgrade head
  else
    MIGRATION_DATABASE_URL=$url compose run --rm -e MIGRATION_DATABASE_URL backend python -m alembic upgrade head
  fi
}

probe() { compose exec -T caddy wget -T 5 -qO /dev/null "$1" >/dev/null 2>&1; }

verify_build() {
  [ -n "${1:-}" ] || return 0
  compose exec -T backend python -c '
import json, sys, urllib.request
with urllib.request.urlopen("http://127.0.0.1:8000/api/v1/health", timeout=5) as r:
    sys.exit(0 if json.load(r).get("git_sha") == sys.argv[1] else 1)
' "$1"
}

# /livez, /health and the ML API's /ready, within timeout-seconds.
wait_healthy() {
  local deadline=$((SECONDS + $1)) domain
  domain=$(env_get SANKET_DOMAIN)
  [[ "$domain" =~ ^[a-zA-Z0-9.-]+$ ]] || return 1
  log "waiting for API, inference, worker, frontend and HTTPS (within $1 s)"
  while :; do
    if probe http://backend:8000/livez &&
       probe http://backend:8000/health &&
       probe http://ml-api:8001/ready &&
       probe http://backend:8000/api/v1/health &&
       probe http://frontend:8080/healthz &&
       probe http://127.0.0.1:2019/config/ &&
       compose exec -T worker python -m arq --check app.workers.forecast_worker.WorkerSettings &&
       curl --resolve "$domain:443:127.0.0.1" -fsS -m 8 -o /dev/null "https://$domain/healthz" &&
       verify_build "${2:-}"; then
      return 0
    fi
    [ "$SECONDS" -lt "$deadline" ] || return 1
    sleep "$HEALTH_INTERVAL_S"
  done
}

# Report to Healthchecks.io: base URL from .env, "" or /fail, a message the
# alert email shows. Never fails the caller; an empty URL only logs.
hc_ping() {
  local base=$1 suffix=$2 message=$3
  if [ -z "$base" ]; then
    log "no Healthchecks.io URL in .env; not reporting"
    return 0
  fi
  printf '%s' "$message" | curl -fsS -m 10 --retry 3 -o /dev/null --data-binary @- "$base$suffix" ||
    log "could not reach Healthchecks.io"
}

# The image the live database runs, so throwaway containers match it.
postgres_image() {
  local id image
  id=$(compose ps -q postgres)
  [ -n "$id" ] || return 1
  image=$(docker inspect --format '{{.Config.Image}}' "$id")
  [ -n "$image" ] || return 1
  printf '%s\n' "$image"
}

# Sets REMOTE, IDENTITY (the age key) and RECIPIENTS (its public half), and
# points rclone at secrets/rclone.conf; prints the first problem and fails.
backup_settings() {
  REMOTE=$(env_get RCLONE_REMOTE)
  REMOTE=${REMOTE%/}
  IDENTITY=$(env_get BACKUP_IDENTITY_FILE)
  RECIPIENTS=$(env_get BACKUP_RECIPIENT_FILE)
  RECIPIENTS=${RECIPIENTS:-$SANKET_HOME/secrets/backup.agekey.pub}
  export RCLONE_CONFIG=${RCLONE_CONFIG:-$SANKET_HOME/secrets/rclone.conf}
  if [ -z "$REMOTE" ]; then
    echo "RCLONE_REMOTE is empty in $ENV_FILE (for example oci:sanket-backups)." >&2
    return 1
  fi
  if [ "${1:-decrypt}" = encrypt ]; then
    [ -s "$RECIPIENTS" ] || { echo "Install backup.agekey.pub before backup" >&2; return 1; }
  elif [ ! -s "$IDENTITY" ]; then
    echo "BACKUP_IDENTITY_FILE is required on the recovery host" >&2
    return 1
  fi
}

# One query: "revision|count|count|..." for DRILL_TABLES, as postgres (RLS off).
snapshot_sql() {
  local sql="SELECT (SELECT version_num FROM alembic_version)" table
  for table in "${DRILL_TABLES[@]}"; do sql+=", (SELECT count(*) FROM $table)"; done
  printf '%s;\n' "$sql"
}

# The destination has a bootstrap superuser and may have app roles already.
# Replay attributes and grants, guarding only redundant CREATE statements.
restore_roles() {
  sed -E -e '/^CREATE ROLE postgres;$/d' \
    -e "s/^CREATE ROLE ([a-zA-Z_][a-zA-Z_0-9]*);$/SELECT 'CREATE ROLE \\1' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='\\1') \\\\gexec/"
}
