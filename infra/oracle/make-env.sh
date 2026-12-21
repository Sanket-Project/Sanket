#!/usr/bin/env bash
# Write the VM's .env with fresh random secrets. Run once, on the VM:
#
#   sudo -u sanket /opt/sanket/bin/make-env.sh /opt/sanket/.env <domain>
#
# <domain> is the site's name: a real domain, or <ip-with-dashes>.sslip.io.
# Refuses to touch an existing .env: a new Postgres password would lock the
# app out of its own database. Prints the names it set, never the values.
# Owner-supplied values (Firebase, backups, alerts, images) are left empty;
# docs/deploy/oracle-free-tier.md says where each one comes from.
set -euo pipefail

usage() {
  echo "usage: make-env.sh <out-file> <domain>" >&2
  exit 2
}

secret() {
  # 64 hex characters: URL-safe, so it can sit inside a connection string.
  openssl rand -hex 32
}

write_env() {
  local out=$1 domain=$2 identity_file=$3
  local pg_super app_db scheduler_db platform_db replication_db redis
  pg_super=$(secret)
  app_db=$(secret)
  scheduler_db=$(secret)
  platform_db=$(secret)
  replication_db=$(secret)
  redis=$(secret)

  cat >"$out" <<ENV
# SANKET production settings, written by make-env.sh. Keep this file private
# (mode 600); never copy it into git, an image or a chat.

SANKET_DOMAIN=$domain

# Database roles. The app is sanket_app (row-level security applies); postgres
# is only for migrations and backups. deploy.sh sets these passwords in the
# database before the app starts.
POSTGRES_SUPERUSER_PASSWORD=$pg_super
SANKET_APP_DB_PASSWORD=$app_db
SANKET_SCHEDULER_DB_PASSWORD=$scheduler_db
SANKET_PLATFORM_DB_PASSWORD=$platform_db
SANKET_REPLICATION_PASSWORD=$replication_db
DATABASE_URL=postgresql+asyncpg://sanket_app:$app_db@postgres:5432/sanket
MIGRATION_DATABASE_URL=postgresql+asyncpg://postgres:$pg_super@postgres:5432/sanket
SCHEDULER_DATABASE_URL=postgresql+asyncpg://sanket_scheduler:$scheduler_db@postgres:5432/sanket
PLATFORM_DATABASE_URL=postgresql+asyncpg://sanket_platform_read:$platform_db@postgres:5432/sanket
ML_DATABASE_URL=postgresql://sanket_app:$app_db@postgres:5432/sanket

REDIS_PASSWORD=$redis
REDIS_URL=redis://:$redis@redis:6379/0

# Application secrets.
JWT_SECRET=$(secret)
ML_SERVICE_TOKEN=$(secret)
PG_EXPORTER_PASSWORD=$(secret)
METRICS_TOKEN=$(secret)
OPS_HEALTH_TOKEN=$(secret)
INTEGRATION_ENCRYPTION_KEY=$(secret)
ML_ARTIFACT_SIGNING_KEY=$(secret)
GRAFANA_PASSWORD=$(secret)

# Firebase (owner: Firebase console > Project settings). Production will not
# start without FIREBASE_PROJECT_ID and secrets/firebase.json.
FIREBASE_PROJECT_ID=
FIREBASE_WEB_API_KEY=
FIREBASE_AUTH_DOMAIN=
FIREBASE_APP_ID=

# Optional AI assistant key (workspace AI stays off without it).
DEEPSEEK_API_KEY=

# Upload with an instance principal. Only the recovery host sets BACKUP_IDENTITY_FILE.
BACKUP_RECIPIENT_FILE=$identity_file
BACKUP_IDENTITY_FILE=
RCLONE_REMOTE=

# Alerts (owner: Healthchecks.io ping URLs; Sentry DSN is optional).
HC_BACKUP_URL=
HC_DRILL_URL=
HC_PARTITIONS_URL=
HC_WATCHDOG_URL=
SENTRY_DSN=

# Set by deploy.sh on every release (image references by digest).
BACKEND_IMAGE=
ML_IMAGE=
FRONTEND_IMAGE=

# Private IP of the matched ARM standby VM (empty until standby/setup-primary.sh).
STANDBY_PRIVATE_IP=
ENV
}

main() {
  [ $# -eq 2 ] || usage
  local out=$1 domain=$2
  if [ -e "$out" ]; then
    echo "make-env.sh: $out already exists; refusing to replace its secrets." >&2
    exit 1
  fi

  umask 077
  local dir secrets tmp
  dir=$(cd "$(dirname "$out")" && pwd)
  secrets="$dir/secrets"
  mkdir -p "$secrets"
  chmod 700 "$secrets"

  # Only the public recipient belongs here. The recovery host owns the key.
  local key="$secrets/backup.agekey.pub"

  tmp=$(mktemp "$dir/.env.XXXXXX")
  write_env "$tmp" "$domain" "$key"
  chmod 600 "$tmp"
  mv "$tmp" "$out"

  # Prometheus (opt-in profile) reads the metrics token from a file. Readable
  # inside the container; the secrets directory itself is 700.
  grep '^METRICS_TOKEN=' "$out" | cut -d= -f2- >"$secrets/metrics_token"
  chmod 644 "$secrets/metrics_token"

  echo "Wrote $out with:"
  grep -E '^[A-Z0-9_]+=' "$out" | cut -d= -f1 | sed 's/^/  /'
  echo "Install firebase.json as sanket:1000 mode 0640 inside the private secrets directory."
  echo "Fill in the empty Firebase, backup and alert values before the first deploy."
}

main "$@"
