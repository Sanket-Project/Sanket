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
# Settings: SANKET_HOME (/opt/sanket), HEALTH_TIMEOUT_S (900: Chronos-2 loads
# slowly on two ARM cores), HEALTH_INTERVAL_S (10), ALLOW_LOCAL_IMAGES=1 only
# for the local rehearsal (refs without a digest).
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
. "$HERE/lib.sh"

STATE="$SANKET_HOME/state"
HEALTH_TIMEOUT_S=${HEALTH_TIMEOUT_S:-900}
IMAGE_KEYS=(BACKEND_IMAGE ML_IMAGE FRONTEND_IMAGE)
# Seed scripts for local development only: the dev workspace has a password
# published in the repository. Production starts with no workspace at all.
DEV_ONLY_SQL=(011_dev_subscription.sql 013_sandbox_user.sql)

fail() {
  local code=$1
  shift
  printf 'deploy.sh: %s\n' "$*" >&2
  exit "$code"
}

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
  run_migrations "$1" || fail 2 "migration failed; the running release is untouched."
}

passwords() {
  # From .env, before any app container starts, so the init script's
  # 'changeme' never serves traffic. Every deploy, so a rotated password in
  # .env takes effect on the next release.
  set_role_passwords || fail 2 "could not set the database role passwords; the running release is untouched."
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

start() { # backend ml frontend
  write_runtime_config || return 1
  BACKEND_IMAGE=$1 ML_IMAGE=$2 FRONTEND_IMAGE=$3 compose up -d
}

record_refs() {
  local file=$1 tmp
  shift
  tmp=$(mktemp "$STATE/$file.XXXXXX")
  refs_text "$@" >"$tmp"
  mv "$tmp" "$STATE/$file"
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
  local rollback=false
  if [ "${1:-}" = --rollback ]; then rollback=true; shift; fi
  if [ $# -eq 4 ]; then DEPLOY_SHA=$4; set -- "$1" "$2" "$3"; fi
  if [ -n "${DEPLOY_SHA:-}" ] && ! [[ "$DEPLOY_SHA" =~ ^[0-9a-f]{40}$ ]]; then
    fail 1 "Invalid deployment commit"
  fi
  [ $# -eq 3 ] || fail 1 "usage: deploy.sh <backend-ref> <ml-ref> <frontend-ref>"
  validate "$@"
  [ -f "$ENV_FILE" ] || fail 1 "$ENV_FILE is missing; run make-env.sh first."
  local blank
  if ! blank=$(missing_role_password); then
    fail 2 "$blank is empty in $ENV_FILE; a blank password would lock the app out of its database. Nothing changed."
  fi
  mkdir -p "$STATE"
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$STATE/deploy.lock"
    flock -n 9 || fail 1 "another deploy is running."
  fi

  local previous=()
  mapfile -t previous < <(refs_from "$STATE/current")
  [ -n "${previous[0]}" ] || mapfile -t previous < <(refs_from "$ENV_FILE")

  if "$rollback"; then
    local saved=()
    mapfile -t saved < <(refs_from "$STATE/previous")
    [[ "${saved[0]}" == "$1" && "${saved[1]}" == "$2" && "${saved[2]}" == "$3" ]] ||
      fail 1 "Rollback refused: previous images differ from the verified build receipt"
    set -- "${saved[@]}"
    log "Image rollback only. The database schema stays at its current revision."
  else
    build_initdb
  fi
  log "pulling the release"
  pull "$@"
  # Use the exact candidate image and Compose bind mount before any DB changes.
  BACKEND_IMAGE=$1 compose run --rm --no-deps -T --user 1000:1000 backend \
    sh -ec 'test -r /run/secrets/firebase.json && test -f /run/secrets/firebase.json && test -s /run/secrets/firebase.json' ||
    fail 2 "firebase.json is missing or unreadable by UID 1000. Check file ownership and mode."
  snapshot
  if ! "$rollback"; then
    log "migrations"
    migrate "$1"
    passwords
  fi
  log "starting the release"
  trap 'exit 3' HUP INT TERM
  trap 'if [ -n "${previous[0]}" ]; then start "${previous[@]}"; fi' EXIT
  if start "$@" && wait_healthy "$HEALTH_TIMEOUT_S" "${DEPLOY_SHA:-}"; then
    if [ -n "${previous[0]}" ]; then record_refs previous "${previous[@]}"; fi
    set_env_refs "$@"
    record_refs current "$@"
    trap - EXIT HUP INT TERM
    prune_images "$@" "${previous[@]}"
    log "release healthy: $1"
    return 0
  fi

  trap - EXIT HUP INT TERM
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
