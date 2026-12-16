#!/usr/bin/env bash
# Release SANKET on the VM, or roll back by itself. Run as the sanket user:
#
#   /opt/sanket/bin/deploy.sh <backend-ref> <ml-ref> <frontend-ref>
#
# Each ref is an image by digest (ghcr.io/<owner>/sanket-backend@sha256:...).
# Steps: pull -> database snapshot -> migrations (one-off container, postgres
# role) -> role passwords -> start -> health gate. A failed migration stops
# before any service changes; an unhealthy release puts the previous images
# back. Migrations are never reversed automatically: docs/RUNBOOK.md covers
# restoring the pre-deploy snapshot.
#
# Exit codes: 0 healthy, 1 refused (bad input, busy), 2 not started (snapshot,
# migration or role step failed; the running release is untouched),
# 3 unhealthy and rolled back.
#
# Settings: SANKET_HOME (/opt/sanket), HEALTH_TIMEOUT_S (600: Chronos-2 loads
# slowly on two ARM cores), HEALTH_INTERVAL_S (10), ALLOW_LOCAL_IMAGES=1 only
# for the local rehearsal (refs without a digest).
set -euo pipefail

SANKET_HOME=${SANKET_HOME:-/opt/sanket}
ENV_FILE="$SANKET_HOME/.env"
STATE="$SANKET_HOME/state"
HEALTH_TIMEOUT_S=${HEALTH_TIMEOUT_S:-600}
HEALTH_INTERVAL_S=${HEALTH_INTERVAL_S:-10}
IMAGE_KEYS=(BACKEND_IMAGE ML_IMAGE FRONTEND_IMAGE)
# Seed scripts for local development only: the dev workspace has a password
# published in the repository. Production starts with no workspace at all.
DEV_ONLY_SQL=(011_dev_subscription.sql 013_sandbox_user.sql)

log() { printf '==> %s\n' "$*"; }
fail() {
  local code=$1
  shift
  printf 'deploy.sh: %s\n' "$*" >&2
  exit "$code"
}

compose() { docker compose -f "$SANKET_HOME/compose.yml" "$@"; }

env_get() { grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2-; }

refs_from() { # file -> "backend ml frontend" (empty when the file is missing)
  local file=$1 key
  for key in "${IMAGE_KEYS[@]}"; do
    if [ -f "$file" ]; then grep -E "^$key=" "$file" | tail -n 1 | cut -d= -f2-; else echo; fi
  done
}

refs_text() { # backend ml frontend
  printf 'BACKEND_IMAGE=%s\nML_IMAGE=%s\nFRONTEND_IMAGE=%s\n' "$1" "$2" "$3"
}

set_env_refs() { # backend ml frontend: record the release in .env for the boot unit
  local tmp
  tmp=$(mktemp "$SANKET_HOME/.env.XXXXXX")
  chmod 600 "$tmp"
  grep -vE '^(BACKEND_IMAGE|ML_IMAGE|FRONTEND_IMAGE)=' "$ENV_FILE" >"$tmp" || true
  refs_text "$1" "$2" "$3" >>"$tmp"
  mv "$tmp" "$ENV_FILE"
}

validate() {
  local ref
  for ref in "$@"; do
    if [ "${ALLOW_LOCAL_IMAGES:-}" != 1 ] && [[ "$ref" != *@sha256:* ]]; then
      fail 1 "refusing $ref: deploy images by digest (name@sha256:...), never by tag."
    fi
  done
}

build_initdb() {
  # Postgres reads these on the first boot of an empty volume only.
  local src="$SANKET_HOME/sql" dst="$SANKET_HOME/initdb" file name
  [ -d "$src" ] || return 0
  mkdir -p "$dst"
  rm -f "$dst"/*.sql
  for file in "$src"/*.sql; do
    name=$(basename "$file")
    case " ${DEV_ONLY_SQL[*]} " in *" $name "*) continue ;; esac
    if [ "$name" = 004_seed.sql ]; then
      # Keep the industry definitions; drop the dev workspace block to the end.
      sed '/^-- DEV TENANT/,$d' "$file" >"$dst/$name"
    else
      cp "$file" "$dst/$name"
    fi
  done
  if grep -lE 'INSERT INTO (tenants|users)\b' "$dst"/*.sql >&2; then
    fail 1 "the production init scripts above would create a workspace or user; refusing."
  fi
}

pull() {
  local ref
  for ref in "$@"; do docker pull "$ref" >/dev/null; done
}

snapshot() {
  if [ -z "$(compose ps --status running -q postgres)" ]; then
    log "no running database yet; nothing to snapshot"
    return 0
  fi
  local file
  file="$SANKET_HOME/backups/pre-deploy-$(date +%Y%m%d-%H%M%S).dump"
  mkdir -p "$SANKET_HOME/backups"
  if ! compose exec -T postgres pg_dump -U postgres -d sanket -Fc >"$file"; then
    rm -f "$file"
    fail 2 "pre-deploy snapshot failed; nothing changed."
  fi
  log "snapshot $file"
}

migrate() { # backend-ref
  export MIGRATION_DATABASE_URL
  MIGRATION_DATABASE_URL=$(env_get MIGRATION_DATABASE_URL)
  if ! BACKEND_IMAGE=$1 compose run --rm -e MIGRATION_DATABASE_URL backend python -m alembic upgrade head; then
    fail 2 "migration failed; the running release is untouched."
  fi
}

sql_quote() { printf "'%s'" "${1//\'/\'\'}"; }

set_role_passwords() {
  # From .env, through stdin (never argv), before any app container starts, so
  # the init script's 'changeme' never serves traffic. Every deploy, so a
  # rotated password in .env takes effect on the next release.
  local sql=""
  sql+="ALTER ROLE sanket_app WITH PASSWORD $(sql_quote "$(env_get SANKET_APP_DB_PASSWORD)");"$'\n'
  sql+="ALTER ROLE sanket_scheduler WITH PASSWORD $(sql_quote "$(env_get SANKET_SCHEDULER_DB_PASSWORD)");"$'\n'
  sql+="ALTER ROLE sanket_platform_read WITH PASSWORD $(sql_quote "$(env_get SANKET_PLATFORM_DB_PASSWORD)");"$'\n'
  if ! printf '%s' "$sql" | compose exec -T postgres psql -U postgres -d sanket -v ON_ERROR_STOP=1 -q >/dev/null; then
    fail 2 "could not set the database role passwords; the running release is untouched."
  fi
}

js_string() { local v=${1//\\/\\\\}; printf '"%s"' "${v//\"/\\\"}"; }

write_runtime_config() {
  # Only the public Firebase web settings reach the browser. Written in place:
  # the frontend bind-mounts this exact file.
  mkdir -p "$STATE"
  printf 'window.__SANKET_CONFIG__ = {"firebase":{"apiKey":%s,"authDomain":%s,"projectId":%s,"appId":%s}};\n' \
    "$(js_string "$(env_get FIREBASE_WEB_API_KEY)")" "$(js_string "$(env_get FIREBASE_AUTH_DOMAIN)")" \
    "$(js_string "$(env_get FIREBASE_PROJECT_ID)")" "$(js_string "$(env_get FIREBASE_APP_ID)")" \
    >"$STATE/sanket-config.js"
}

probe() { compose exec -T caddy wget -qO /dev/null "$1" >/dev/null 2>&1; }

wait_healthy() { # timeout-seconds
  local deadline=$((SECONDS + $1))
  log "waiting for /livez, /health and the ML API's /ready (within $1 s)"
  while :; do
    if probe http://backend:8000/livez && probe http://backend:8000/health && probe http://ml-api:8001/ready; then
      return 0
    fi
    [ "$SECONDS" -lt "$deadline" ] || return 1
    sleep "$HEALTH_INTERVAL_S"
  done
}

start() { # backend ml frontend
  set_env_refs "$@"
  write_runtime_config
  compose up -d
}

prune_images() { # keep: the refs of the current and previous releases
  local keep=" $* " seen=" " ref repo image
  for ref in "$@"; do
    [ -n "$ref" ] || continue
    repo=${ref%@*}
    case "$seen" in *" $repo "*) continue ;; esac
    seen+="$repo "
    while read -r image; do
      [ -n "$image" ] || continue
      [[ "$image" == "$repo@"* ]] || continue
      case "$keep" in *" $image "*) continue ;; esac
      docker image rm "$image" </dev/null >/dev/null || true
    done < <(docker image ls --digests --format '{{.Repository}}@{{.Digest}}' "$repo" | sort -u)
  done
}

main() {
  [ $# -eq 3 ] || fail 1 "usage: deploy.sh <backend-ref> <ml-ref> <frontend-ref>"
  validate "$@"
  [ -f "$ENV_FILE" ] || fail 1 "$ENV_FILE is missing; run make-env.sh first."
  mkdir -p "$STATE"
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$STATE/deploy.lock"
    flock -n 9 || fail 1 "another deploy is running."
  fi

  local previous=()
  mapfile -t previous < <(refs_from "$STATE/current")
  [ -n "${previous[0]}" ] || mapfile -t previous < <(refs_from "$ENV_FILE")

  build_initdb
  log "pulling the release"
  pull "$@"
  snapshot
  log "migrations"
  migrate "$1"
  set_role_passwords
  log "starting the release"
  start "$@"

  if wait_healthy "$HEALTH_TIMEOUT_S"; then
    if [ -n "${previous[0]}" ]; then refs_text "${previous[@]}" >"$STATE/previous"; fi
    refs_text "$@" >"$STATE/current"
    prune_images "$@" "${previous[@]}"
    log "release healthy: $1"
    return 0
  fi

  if [ -z "${previous[0]}" ]; then
    fail 3 "the release is unhealthy and there is no previous release to go back to; it was left running for diagnosis (docker compose logs)."
  fi
  log "unhealthy: putting the previous release back"
  start "${previous[@]}"
  if wait_healthy "$HEALTH_TIMEOUT_S"; then
    fail 3 "the release was unhealthy and was rolled back; the previous release is serving."
  fi
  fail 3 "the release was unhealthy and was rolled back, but the previous release is not healthy either: docker compose ps, then docs/RUNBOOK.md."
}

main "$@"
