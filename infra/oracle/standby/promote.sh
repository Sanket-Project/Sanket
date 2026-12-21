#!/usr/bin/env bash
# Turn the standby into a writable primary, when the main VM is lost:
#
#   /opt/sanket-standby/promote.sh
#
# Once promoted, this copy can never follow the old primary again, so it asks
# you to type this machine's name first. Afterwards, do not serve the app from
# it: dump it and restore onto a new main VM (docs/RUNBOOK.md, Oracle:
# standby). Both VMs must use the same ARM architecture. Physical WAL
# includes DDL and sequence updates. Fence the former primary first.
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
STANDBY_HOME=${STANDBY_HOME:-$HERE}

fail() {
  printf 'promote.sh: %s\n' "$*" >&2
  exit 1
}

compose() { docker compose -f "$STANDBY_HOME/compose.yml" "$@"; }

main() {
  # The answer comes from fd 3; other commands get no stdin to swallow it.
  exec 3<&0 </dev/null
  local host answer="" deadline state
  host=$(hostname)
  cat <<WARN
This makes the standby on $host a writable primary. Do it only when the main
VM is gone: after this, the standby can never follow the old primary again.
WARN
  printf 'Type this machine'"'"'s name (%s) to promote it: ' "$host" >&2
  read -r -u 3 answer || true
  answer=${answer%$'\r'}
  [ -n "$host" ] && [ "$answer" = "$host" ] || fail "you typed '$answer', not '$host'. Nothing changed."

  case "$(uname -m)" in aarch64|arm64) ;; *) fail "Promotion requires arm64" ;; esac
  compose exec -T -u postgres postgres pg_ctl promote -D /var/lib/postgresql/data
  deadline=$((SECONDS + ${STANDBY_READY_TIMEOUT_S:-120}))
  until state=$(compose exec -T postgres psql -U postgres -Atq -c "SELECT pg_is_in_recovery()" 2>/dev/null) &&
    [ "$state" = f ]; do
    [ "$SECONDS" -lt "$deadline" ] || fail "promotion did not finish: docker compose logs postgres."
    sleep "${STANDBY_POLL_S:-2}"
  done
  cat <<NEXT
Promoted: $host now accepts writes. Next, from docs/RUNBOOK.md (Oracle: standby):
dump this database and restore it onto a new main VM. Do not run the app here.
NEXT
}

main "$@"
