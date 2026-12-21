#!/usr/bin/env bash
# Weekly proof that last night's backup restores. sanket-drill.timer runs it on
# Sundays at 04:00 IST as sanket:
#
#   /opt/sanket/bin/restore-drill.sh
#
# Downloads the newest set under daily/, decrypts it as it streams into a
# throwaway Postgres container (no network, same image as live, removed with
# its volume afterwards), then checks that:
#   - the restored Alembic revision is the backup's and still live's;
#   - row counts of tenants, users, historical_sales and forecast_results are
#     within 1% of what the backup recorded when it was taken;
#   - sanket_app exists and is still NOSUPERUSER NOBYPASSRLS.
# Counts are compared with the backup's manifest, not with the live database:
# live keeps changing after 02:00 (imports, forecast runs), and the drill asks
# whether the backup holds what was there, not whether nothing changed since.
# Reports to HC_DRILL_URL, or HC_DRILL_URL/fail with every problem found.
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
. "$HERE/lib.sh"

DRILL_READY_TIMEOUT_S=${DRILL_READY_TIMEOUT_S:-120}
CONTAINER="sanket-drill-$$"
STEP="starting"
WORK=""
SUMMARY=""
PROBLEMS=()

finish() {
  local status=$?
  docker rm -fv "$CONTAINER" >/dev/null 2>&1 || true
  if [ -n "$WORK" ]; then rm -rf "$WORK"; fi
  if [ "$status" -eq 0 ]; then
    hc_ping "$(env_get HC_DRILL_URL)" "" "restore drill passed: $SUMMARY"
  else
    local why="restore drill failed during: $STEP"
    if [ "${#PROBLEMS[@]}" -gt 0 ]; then why+=$'\n'$(printf -- '- %s\n' "${PROBLEMS[@]}"); fi
    printf 'restore-drill.sh: %s\n' "$why" >&2
    hc_ping "$(env_get HC_DRILL_URL)" /fail "$why"
  fi
  exit "$status"
}

newest_backup() {
  rclone lsf --files-only "$REMOTE/daily/" | grep -E '^sanket-[0-9]{8}-[0-9]{4}\.dump\.age$' | sort | tail -n 1
}

decrypt() { age -d -i "$IDENTITY" "$1"; }

in_drill() { docker exec "$CONTAINER" psql -U postgres -Atq -v ON_ERROR_STOP=1 "$@"; }

start_container() {
  STEP="starting a throwaway database"
  local image deadline
  image=$(env_get DRILL_POSTGRES_IMAGE)
  if [ -z "$image" ]; then
    image=$(postgres_image)
  elif ! [[ "$image" =~ ^pgvector/pgvector:pg16@sha256:[0-9a-f]{64}$ ]]; then
    echo "Pin DRILL_POSTGRES_IMAGE to the production pg16 digest" >&2
    return 1
  fi
  # Trust auth is safe here: with no network, only docker exec reaches it.
  docker run -d --rm --name "$CONTAINER" --network none --memory 768m --shm-size 256m \
    -e POSTGRES_HOST_AUTH_METHOD=trust "$image" -c shared_buffers=128MB >/dev/null
  # Over TCP: the image's first-boot server listens on the socket only, and
  # restarts before the real one is up.
  deadline=$((SECONDS + DRILL_READY_TIMEOUT_S))
  until docker exec "$CONTAINER" pg_isready -h 127.0.0.1 -U postgres -q; do
    [ "$SECONDS" -lt "$deadline" ] || return 1
    sleep 2
  done
}

within_one_percent() { # expected actual
  local expected=$1 actual=$2 diff
  diff=$((actual > expected ? actual - expected : expected - actual))
  [ $((diff * 100)) -le "$expected" ]
}

check() { # manifest-text
  local manifest=$1 row fields i=0 table expected actual roles live
  local recorded
  recorded=$(sed -n 's/^revision=//p' <<<"$manifest")

  row=$(in_drill -d sanket -c "$(snapshot_sql)")
  IFS='|' read -r -a fields <<<"$row"
  if [ "${fields[0]:-}" != "$recorded" ]; then
    PROBLEMS+=("restored revision ${fields[0]:-none} is not the backup's $recorded")
  fi
  live=$recorded
  if [ -z "$(env_get DRILL_POSTGRES_IMAGE)" ]; then
    live=$(compose exec -T postgres psql -U postgres -d sanket -v ON_ERROR_STOP=1 -Atq -c "SELECT version_num FROM alembic_version")
  fi
  if [ "$live" != "$recorded" ]; then
    local taken
    taken=$(date -d "$(sed -n 's/^taken_at=//p' <<<"$manifest")" +%s)
    if (( $(date +%s) - taken > 93600 )); then
      PROBLEMS+=("the backup at $recorded is over 26 hours old and live is at $live")
    else
      echo "Warning: live $live has advanced since backup $recorded" >&2
    fi
  fi

  for table in "${DRILL_TABLES[@]}"; do
    i=$((i + 1))
    expected=$(sed -n "s/^$table=//p" <<<"$manifest")
    actual=${fields[$i]:-}
    if ! [[ "$expected" =~ ^[0-9]+$ && "$actual" =~ ^[0-9]+$ ]]; then
      PROBLEMS+=("$table: no count to compare (backup recorded '${expected}', restored '${actual}')")
    elif ! within_one_percent "$expected" "$actual"; then
      PROBLEMS+=("$table: restored $actual rows, the backup recorded $expected (more than 1% apart)")
    fi
    SUMMARY+="$table $actual, "
  done

  roles=$(in_drill -d postgres -c "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'sanket_app'")
  case "$roles" in
    "f|f") ;;
    "") PROBLEMS+=("sanket_app is missing from the restored roles") ;;
    *) PROBLEMS+=("sanket_app restored as superuser|bypassrls = $roles: it must be NOSUPERUSER NOBYPASSRLS, or row-level security stops separating workspaces") ;;
  esac
  SUMMARY="revision $recorded; ${SUMMARY%, }"
}

main() {
  trap finish EXIT
  STEP="reading settings"
  backup_settings

  STEP="finding the newest backup"
  local newest stem kind manifest
  newest=$(newest_backup || true)
  if [ -z "$newest" ]; then
    PROBLEMS+=("no backup under $REMOTE/daily/")
    return 1
  fi
  stem=${newest%.dump.age}

  STEP="downloading $stem"
  WORK=$(mktemp -d "$SANKET_HOME/backups/.drill.XXXXXX")
  for kind in dump roles manifest; do
    rclone copyto "$REMOTE/daily/$stem.$kind.age" "$WORK/$stem.$kind.age"
  done

  STEP="reading the manifest"
  manifest=$(decrypt "$WORK/$stem.manifest.age")

  start_container

  STEP="restoring the roles"
  decrypt "$WORK/$stem.roles.age" | restore_roles | docker exec -i "$CONTAINER" psql -U postgres -d postgres -q -v ON_ERROR_STOP=1 >/dev/null

  STEP="restoring the database"
  decrypt "$WORK/$stem.dump.age" | docker exec -i "$CONTAINER" pg_restore -U postgres -d postgres --create --exit-on-error

  STEP="checking the restored database"
  check "$manifest"
  if [ "${#PROBLEMS[@]}" -gt 0 ]; then return 1; fi
  SUMMARY="$stem: $SUMMARY"
  log "restore drill passed: $SUMMARY"
}

main "$@"
