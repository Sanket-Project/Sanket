#!/usr/bin/env bash
# On-box watchdog. sanket-watchdog.timer runs it every two minutes as sanket:
#
#   /opt/sanket/bin/watchdog.sh
#
# - Restarts this stack's containers that Docker marks unhealthy: Docker's
#   restart policy only acts on containers that exit.
# - Alerts when the disk holding /opt/sanket or Docker's data is over 80%
#   used, or when under 10% of memory is available.
# - Alerts when the standby is more than 300 s behind or not streaming
#   (skipped until STANDBY_PRIVATE_IP is set in .env).
# Every run pings HC_WATCHDOG_URL: plainly when all is well, /fail with the
# problems otherwise (a restart is reported too). A run that never pings, for
# example because the VM is down, is itself an alert.
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
. "$HERE/lib.sh"

DISK_LIMIT_PCT=80
MEMORY_MIN_PCT=10
LAG_LIMIT_S=300
MEMINFO_FILE=${MEMINFO_FILE:-/proc/meminfo}
PROJECT=sanket
PROBLEMS=()
STATUS=()

restart_unhealthy() {
  local name marker last now
  mkdir -p "$SANKET_HOME/state"
  now=$(date +%s)
  while read -r name; do
    [ -n "$name" ] || continue
    case "$name" in
      *-postgres-*|*_postgres_*)
        PROBLEMS+=("$name unhealthy: inspect PostgreSQL and disk before restarting")
        continue ;;
    esac
    marker="$SANKET_HOME/state/restart-$name"
    last=0
    if [ -f "$marker" ]; then read -r last <"$marker" || last=0; fi
    if [[ "$last" =~ ^[0-9]+$ ]] && (( now - last < 900 )); then
      PROBLEMS+=("$name unhealthy during 15-minute restart cooldown")
      continue
    fi
    echo "$now" >"$marker"
    if docker restart "$name" </dev/null >/dev/null; then
      PROBLEMS+=("restarted $name: Docker marked it unhealthy")
    else
      PROBLEMS+=("$name is unhealthy and would not restart")
    fi
  done < <(docker ps --filter health=unhealthy --filter "label=com.docker.compose.project=$PROJECT" --format '{{.Names}}')
}

check_disk() {
  local used
  local report
  if ! report=$(df -P "$SANKET_HOME" /var/lib/docker 2>/dev/null); then
    PROBLEMS+=("df failed for application or Docker storage")
  fi
  used=$(printf '%s\n' "$report" |
    awk 'NR > 1 { sub("%", "", $5); if ($5 + 0 > max) max = $5 + 0; seen = 1 } END { if (seen) print max }')
  if [ -z "$used" ]; then
    PROBLEMS+=("could not read disk usage (df)")
  elif [ "$used" -gt "$DISK_LIMIT_PCT" ]; then
    PROBLEMS+=("disk is ${used}% used (limit ${DISK_LIMIT_PCT}%): docker system df, then old images and backups/")
  fi
  STATUS+=("disk ${used:-?}%")
}

check_memory() {
  local available
  available=$(awk '/^MemTotal:/ { t = $2 } /^MemAvailable:/ { a = $2 } END { if (t > 0) print int(a * 100 / t) }' \
    "$MEMINFO_FILE" 2>/dev/null || true)
  if [ -z "$available" ]; then
    PROBLEMS+=("could not read available memory ($MEMINFO_FILE)")
  elif [ "$available" -lt "$MEMORY_MIN_PCT" ]; then
    PROBLEMS+=("only ${available}% of memory is available (limit ${MEMORY_MIN_PCT}%): docker stats --no-stream")
  fi
  STATUS+=("memory ${available:-?}% available")
}

check_standby() {
  [ -n "$(env_get STANDBY_PRIVATE_IP)" ] || return 0
  local row lag streams
  # From the primary: an idle, caught-up standby shows no lag (NULL), not a
  # growing one; no row at all means it is not connected.
  row=$(compose exec -T postgres psql -U postgres -Atq -c \
    "SELECT COALESCE(max(EXTRACT(EPOCH FROM replay_lag)), 0)::int, count(*) FROM pg_stat_replication WHERE usename = 'sanket_replicator'" ||
    true)
  IFS='|' read -r lag streams <<<"$row"
  if ! [[ "${lag:-}" =~ ^[0-9]+$ && "${streams:-}" =~ ^[0-9]+$ ]]; then
    PROBLEMS+=("could not read the standby's replication state from the primary")
  elif [ "$streams" -eq 0 ]; then
    PROBLEMS+=("the standby is not streaming from the primary: docs/RUNBOOK.md (Oracle: standby)")
  elif [ "$lag" -gt "$LAG_LIMIT_S" ]; then
    PROBLEMS+=("the standby is ${lag} s behind (limit ${LAG_LIMIT_S} s)")
  fi
  STATUS+=("standby lag ${lag:-?} s")
}

publish_certificate() {
  local domain expiry epoch dir="$SANKET_HOME/state/metrics"
  domain=$(env_get SANKET_DOMAIN)
  [ -n "$domain" ] || return 0
  mkdir -p "$dir"
  if expiry=$(timeout 10 openssl s_client -servername "$domain" -connect 127.0.0.1:443 </dev/null 2>/dev/null |
      openssl x509 -noout -enddate 2>/dev/null) && epoch=$(date -d "${expiry#*=}" +%s); then
    if (( epoch - $(date +%s) < 1209600 )); then PROBLEMS+=("TLS certificate expires within 14 days"); fi
    echo "sanket_cert_expiry_seconds $epoch" >"$dir/certificate.tmp"
    mv "$dir/certificate.tmp" "$dir/certificate.prom"
  else
    PROBLEMS+=("could not read TLS certificate")
    rm -f "$dir/certificate.prom"
  fi
}

main() {
  publish_certificate
  local stamp free
  if [ -n "$(env_get RCLONE_REMOTE)" ]; then
    stamp=$(awk '/^sanket_backup_success_seconds / {print $2}' "$SANKET_HOME/state/metrics/backup.prom" 2>/dev/null || true)
    if ! [[ "$stamp" =~ ^[0-9]+$ ]] || (( $(date +%s) - stamp > 100800 )); then
      PROBLEMS+=("no successful backup within 28 hours")
    fi
  fi
  free=$(awk '/^SwapTotal:/ {t=$2} /^SwapFree:/ {f=$2} END {if(t>0) print int(f*100/t)}' "$MEMINFO_FILE" 2>/dev/null || true)
  if [[ "$free" =~ ^[0-9]+$ ]] && (( free < 25 )); then PROBLEMS+=("swap has under 25% free"); fi
  if [ -f /var/run/reboot-required ]; then PROBLEMS+=("security updates require reboot"); fi
  restart_unhealthy
  check_disk
  check_memory
  check_standby
  local hc
  hc=$(env_get HC_WATCHDOG_URL)
  if [ "${#PROBLEMS[@]}" -eq 0 ]; then
    hc_ping "$hc" "" "ok: ${STATUS[*]}"
    return 0
  fi
  local report
  report=$(printf -- '- %s\n' "${PROBLEMS[@]}")
  printf 'watchdog.sh:\n%s\n' "$report" >&2
  hc_ping "$hc" /fail "$report"$'\n'"(${STATUS[*]})"
  return 1
}

main "$@"
