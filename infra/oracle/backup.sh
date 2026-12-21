#!/usr/bin/env bash
# Nightly encrypted backup. sanket-backup.timer runs it at 02:00 IST as sanket:
#
#   /opt/sanket/bin/backup.sh
#
# Each backup is three files, encrypted with age to the backup key's public
# half as they stream (no unencrypted copy touches the disk):
#   sanket-<YYYYMMDD-HHMM>.dump.age      pg_dump -Fc --create of the database
#   sanket-<YYYYMMDD-HHMM>.roles.age     the database roles, without passwords
#   sanket-<YYYYMMDD-HHMM>.manifest.age  row counts and Alembic revision at
#                                        backup time, which the drill checks
# Kept 7 days in backups/ and 30 days under daily/ on the remote; the first
# backup of each month is also kept a year under monthly/sanket-<YYYYMM>.*.
# Once a week the ML artifacts volume goes to artifacts/ml-<YYYYMMDD>.tar.age
# (kept 30 days). Reports to HC_BACKUP_URL, or HC_BACKUP_URL/fail naming the
# step that failed, so a missed or failed night emails the owner.
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
. "$HERE/lib.sh"

BACKUPS="$SANKET_HOME/backups"
LOCAL_DAYS=7
ML_ARTIFACTS_VOLUME=${ML_ARTIFACTS_VOLUME:-sanket_ml_artifacts}
KINDS=(dump roles manifest)
STEP="starting"
STEM=""
SUMMARY=""
CREATED=()

finish() {
  local status=$?
  rm -f "$BACKUPS"/*.partial
  if [ "$status" -eq 0 ]; then
    hc_ping "$(env_get HC_BACKUP_URL)" "" "backup $STEM uploaded: $SUMMARY"
  else
    # An incomplete set would only confuse restore.sh's list.
    if [ "${#CREATED[@]}" -gt 0 ]; then rm -f "${CREATED[@]}"; fi
    echo "backup.sh: failed during: $STEP" >&2
    hc_ping "$(env_get HC_BACKUP_URL)" /fail "backup failed during: $STEP"
  fi
  exit "$status"
}

encrypt() { age -R "$RECIPIENTS"; }

# Moves a finished .partial into place and remembers it for cleanup.
keep() {
  mv "$1.partial" "$1"
  CREATED+=("$1")
}

# key=value lines for the manifest, from snapshot_sql's "revision|n|n|..." row.
manifest() {
  local row=$1 fields i=0 table
  IFS='|' read -r -a fields <<<"$row"
  if [ "${#fields[@]}" -ne $((${#DRILL_TABLES[@]} + 1)) ] || [ -z "${fields[0]}" ]; then
    echo "unexpected row-count answer: $row" >&2
    return 1
  fi
  printf 'taken_at=%s\nrevision=%s\n' "$(TZ=Asia/Kolkata date -Iseconds)" "${fields[0]}"
  for table in "${DRILL_TABLES[@]}"; do
    i=$((i + 1))
    [[ "${fields[$i]}" =~ ^[0-9]+$ ]] || { echo "unexpected count for $table: ${fields[$i]}" >&2; return 1; }
    printf '%s=%s\n' "$table" "${fields[$i]}"
  done
}

take_backup() {
  local out="$BACKUPS/$STEM" row

  STEP="counting rows"
  # Hold the exporting transaction open until pg_dump finishes importing it.
  local snapshot pid writer reader
  coproc COUNTS { compose exec -T postgres psql -X -U postgres -d sanket -Atq -v ON_ERROR_STOP=1 \
    -c "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT pg_export_snapshot(); $(snapshot_sql)" -f -; }
  pid=$COUNTS_PID
  writer=${COUNTS[1]}
  reader=${COUNTS[0]}
  read -r snapshot <&"$reader"
  [[ "$snapshot" =~ ^[0-9A-Fa-f-]+$ ]] || return 1
  read -r row <&"$reader"
  manifest "$row" | encrypt >"$out.manifest.age.partial"
  keep "$out.manifest.age"
  SUMMARY=$(manifest "$row" | grep -v '^taken_at=' | tr '\n' ' ')

  STEP="database dump"
  compose exec -T postgres pg_dump -U postgres -d sanket -Fc --create --snapshot="$snapshot" | encrypt >"$out.dump.age.partial"
  printf 'COMMIT;\n' >&"$writer"
  exec {writer}>&-
  wait "$pid"
  keep "$out.dump.age"

  STEP="roles dump"
  compose exec -T postgres pg_dumpall -U postgres --roles-only --no-role-passwords | encrypt >"$out.roles.age.partial"
  keep "$out.roles.age"
}

upload() {
  local kind month=${STEM:7:6}

  STEP="upload to $REMOTE/daily/"
  for kind in "${KINDS[@]}"; do
    rclone copyto "$BACKUPS/$STEM.$kind.age" "$REMOTE/daily/$STEM.$kind.age"
  done

  STEP="monthly copy"
  local listing
  listing=$(rclone lsf --files-only "$REMOTE/monthly/")
  if ! grep -Fxq "sanket-$month.dump.age" <<<"$listing"; then
    for kind in "${KINDS[@]}"; do
      rclone copyto "$BACKUPS/$STEM.$kind.age" "$REMOTE/monthly/sanket-$month.$kind.age"
    done
  fi
}

archive_ml_artifacts() {
  # Weekly: whenever the remote has none from the last 7 days, so a missed
  # night catches up on the next one.
  STEP="ML artifacts"
  local listing
  listing=$(rclone lsf --files-only --max-age 7d "$REMOTE/artifacts/")
  if [ -n "$listing" ]; then
    return 0
  fi
  local name="ml-${STEM:7:8}.tar.age" image
  image=$(postgres_image)
  docker run --rm --network none -v "$ML_ARTIFACTS_VOLUME:/data/artifacts:ro" \
    -v "sanket_mlflow_runs:/data/mlruns:ro" "$image" tar -C /data -cf - artifacts mlruns |
    encrypt >"$BACKUPS/$name.partial"
  keep "$BACKUPS/$name"
  rclone copyto "$BACKUPS/$name" "$REMOTE/artifacts/$name"
  # Not kept locally: the volume itself is on this disk.
  rm -f "$BACKUPS/$name"
}

prune() {
  STEP="pruning old backups"
  # Local: nightly sets and deploy/restore snapshots older than 7 days.
  find "$BACKUPS" -maxdepth 1 -type f -mmin +$((LOCAL_DAYS * 24 * 60)) -delete
  # Only Object Storage lifecycle rules expire remote objects.
}

main() {
  trap finish EXIT
  STEP="reading settings"
  backup_settings encrypt
  mkdir -p "$BACKUPS" "$SANKET_HOME/state"
  # Keep the local encrypted sets private.
  chmod 700 "$BACKUPS"
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$SANKET_HOME/state/backup.lock"
    flock -n 9 || { STEP="waiting for another backup"; return 1; }
  fi
  STEM="sanket-$(TZ=Asia/Kolkata date +%Y%m%d-%H%M)"

  take_backup
  upload
  archive_ml_artifacts
  prune
  mkdir -p "$SANKET_HOME/state/metrics"
  echo "sanket_backup_success_seconds $(date +%s)" >"$SANKET_HOME/state/metrics/backup.tmp"
  mv "$SANKET_HOME/state/metrics/backup.tmp" "$SANKET_HOME/state/metrics/backup.prom"
  log "backup $STEM uploaded"
}

main "$@"
