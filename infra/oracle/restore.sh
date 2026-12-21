#!/usr/bin/env bash
# Replace the live database with a backup: on a fresh VM after losing the old
# one, or on this one after bad data. Interactive; run as the sanket user:
#
#   /opt/sanket/bin/restore.sh                                     # pick from a list
#   /opt/sanket/bin/restore.sh daily/sanket-20261220-0200.dump.age # one on the remote
#   /opt/sanket/bin/restore.sh /opt/sanket/backups/sanket-20261220-0200.dump.age
#
# On a fresh VM run deploy.sh once first: it creates the database and records
# the release's images in .env. Then this script fetches the backup, shows
# what it holds and asks you to type the database name. Only then: the app
# stops, the current database is saved to backups/pre-restore-<time>.dump,
# the roles and then the database are re-created from the backup, migrations
# bring it up to this release, role passwords come from .env, and the app
# starts behind the usual health check. A failed restore leaves the app
# stopped; docs/RUNBOOK.md (Oracle: full restore) covers what to do next.
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
. "$HERE/lib.sh"

# The snapshot of the old database is unencrypted: readable by this user only.
umask 077

DB=sanket
APP_SERVICES=(backend worker ml-api frontend)
HEALTH_TIMEOUT_S=${HEALTH_TIMEOUT_S:-900}
BACKUPS="$SANKET_HOME/backups"
WORK=""
SET=""
SNAPSHOT="none (there was no database to save)"

cleanup() { if [ -n "$WORK" ]; then rm -rf "$WORK"; fi; }
trap cleanup EXIT

fail() {
  printf 'restore.sh: %s\n' "$*" >&2
  exit 1
}

decrypt() { age -d -i "$IDENTITY" "$1"; }

preflight() {
  [ -f "$ENV_FILE" ] || fail "$ENV_FILE is missing; run make-env.sh and deploy.sh first. Nothing changed."
  backup_settings || fail "fix the backup settings above. Nothing changed."
  local blank
  if ! blank=$(missing_role_password); then
    fail "$blank is empty in $ENV_FILE. Nothing changed."
  fi
  if [ -z "$(env_get BACKEND_IMAGE)" ]; then
    fail "no release is recorded in $ENV_FILE: run deploy.sh once first, then restore. Nothing changed."
  fi
}

dumps() { { grep -E '^sanket-[0-9-]+\.dump\.age$' || true; } | sort -r; }

prefixed() { local name; while read -r name; do printf '%s/%s\n' "$1" "$name"; done; }

choices() { # local sets newest first, then the remote's daily and monthly
  local dir
  { ls -1 "$BACKUPS" 2>/dev/null || true; } | dumps | prefixed "$BACKUPS"
  for dir in daily monthly; do
    { rclone lsf --files-only "$REMOTE/$dir/" 2>/dev/null || true; } | dumps | prefixed "$dir"
  done
}

# One typed line from the operator (fd 3), without a pasted carriage return.
ask() {
  local line=""
  printf '%s' "$1" >&2
  read -r -u 3 line || true
  printf '%s' "${line%$'\r'}"
}

pick() { # sets CHOSEN
  local items=() i choice=""
  mapfile -t items < <(choices)
  [ "${#items[@]}" -gt 0 ] || fail "no backups in $BACKUPS or under $REMOTE. Nothing changed."
  echo "Backups, newest first:"
  for i in "${!items[@]}"; do printf '  %2d) %s\n' $((i + 1)) "${items[$i]}"; done
  choice=$(ask 'Restore which one (number)? ')
  echo
  if ! [[ "$choice" =~ ^[0-9]+$ ]] || [ "$choice" -lt 1 ] || [ "$choice" -gt "${#items[@]}" ]; then
    fail "no backup chosen. Nothing changed."
  fi
  CHOSEN=${items[$((choice - 1))]}
}

fetch() { # backup -> sets SET, the path of its three files without the suffix
  local chosen=$1 stem kind
  [[ "$chosen" == *.dump.age ]] || fail "$chosen is not a .dump.age backup. Nothing changed."
  if [ -f "$chosen" ]; then
    SET=${chosen%.dump.age}
    for kind in roles manifest; do
      [ -f "$SET.$kind.age" ] || fail "$SET.$kind.age is missing; this backup is incomplete. Nothing changed."
    done
    return 0
  fi
  stem=$(basename "$chosen" .dump.age)
  mkdir -p "$BACKUPS"
  WORK=$(mktemp -d "$BACKUPS/.restore.XXXXXX")
  log "downloading $chosen"
  for kind in dump roles manifest; do
    rclone copyto "$REMOTE/$(dirname "$chosen")/$stem.$kind.age" "$WORK/$stem.$kind.age"
  done
  SET="$WORK/$stem"
}

confirm() {
  local answer=""
  echo
  echo "Restoring: $CHOSEN"
  echo "It holds:"
  decrypt "$SET.manifest.age" | sed 's/^/    /'
  echo
  echo "This replaces the database '$DB' on this server and stops the app while it runs."
  answer=$(ask 'Type the database name to go ahead: ')
  echo
  [ "$answer" = "$DB" ] || fail "you typed '$answer', not '$DB'. Nothing changed."
}

wait_for_postgres() {
  local deadline=$((SECONDS + 120))
  until compose exec -T postgres pg_isready -U postgres -q; do
    [ "$SECONDS" -lt "$deadline" ] || fail "the database did not start; nothing was restored. The app is stopped: docker compose up -d brings it back."
    sleep 2
  done
}

save_current() {
  local exists
  exists=$(compose exec -T postgres psql -U postgres -d postgres -Atq -c "SELECT 1 FROM pg_database WHERE datname = '$DB'")
  [ "$exists" = 1 ] || return 0
  SNAPSHOT="$BACKUPS/pre-restore-$(date +%Y%m%d-%H%M%S).dump"
  log "saving the current database to $SNAPSHOT"
  compose exec -T postgres pg_dump -U postgres -d "$DB" -Fc >"$SNAPSHOT" ||
    fail "could not save the current database first, so nothing was restored. The app is stopped: docker compose up -d brings it back."
}

restore() {
  log "stopping the app"
  compose stop "${APP_SERVICES[@]}"
  compose up -d postgres
  wait_for_postgres
  save_current

  log "restoring the roles"
  # Roles that already exist (postgres, the init script's sanket_app) report
  # an error on CREATE and take the backed-up settings from the ALTER after it.
  decrypt "$SET.roles.age" | compose exec -T postgres psql -U postgres -d postgres -q >/dev/null

  log "re-creating '$DB' from the backup"
  compose exec -T postgres dropdb -U postgres --force --if-exists "$DB"
  if ! decrypt "$SET.dump.age" | compose exec -T postgres pg_restore -U postgres -d postgres --create; then
    fail "the restore reported errors (above). The app is still stopped. The database as it was before is $SNAPSHOT; docs/RUNBOOK.md (Oracle: full restore) says how to put it back."
  fi

  log "bringing the schema up to this release"
  run_migrations || fail "migrations failed on the restored database; the app is still stopped. Previous database: $SNAPSHOT."
  set_role_passwords || fail "could not set the role passwords from .env; the app is still stopped."

  log "starting the app"
  compose up -d
  wait_healthy "$HEALTH_TIMEOUT_S" ||
    fail "the app started but is not healthy within $HEALTH_TIMEOUT_S s: docker compose ps, then docs/RUNBOOK.md. Previous database: $SNAPSHOT."
}

main() {
  [ $# -le 1 ] || fail "usage: restore.sh [<backup>]"
  # Answers come from fd 3; everything else gets no stdin, so docker compose
  # exec (which reads stdin) cannot swallow what the operator types.
  exec 3<&0 </dev/null
  preflight
  mkdir -p "$SANKET_HOME/state"
  if command -v flock >/dev/null 2>&1; then
    # Shares deploy.sh's lock: a release must not start halfway through.
    exec 9>"$SANKET_HOME/state/deploy.lock"
    flock -n 9 || fail "a deploy or another restore is running. Nothing changed."
  fi

  CHOSEN=${1:-}
  if [ -z "$CHOSEN" ]; then pick; fi
  fetch "$CHOSEN"
  confirm
  restore
  log "restored from $CHOSEN; the database as it was before is $SNAPSHOT"
}

main "$@"
