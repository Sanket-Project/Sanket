#!/usr/bin/env bash
# Make this ARM VM a streaming standby of the main VM's database. Copy
# infra/oracle/standby/ to /opt/sanket-standby on the ARM VM, put the value
# of SANKET_REPLICATION_PASSWORD (from the main VM's .env) into
# /opt/sanket-standby/replication.password (mode 600), then:
#
#   /opt/sanket-standby/setup-replica.sh <main-vm-private-ip>
#
# Run standby/setup-primary.sh on the main VM first. This copies the whole
# database with pg_basebackup -R (which also writes standby.signal and the
# connection back to the primary), then starts Postgres as a hot standby that
# keeps streaming. It refuses to touch a standby that already has a copy.
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
STANDBY_HOME=${STANDBY_HOME:-$HERE}
PASSWORD_FILE="$STANDBY_HOME/replication.password"
VOLUME=sanket-standby_pgdata
DATA=/var/lib/postgresql/data

fail() {
  printf 'setup-replica.sh: %s\n' "$*" >&2
  exit 1
}

compose() { docker compose -f "$STANDBY_HOME/compose.yml" "$@"; }

main() {
  [ $# -eq 1 ] || fail "usage: setup-replica.sh <main-vm-private-ip>"
  local primary=$1 deadline state
  [[ "$primary" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || fail "$primary is not an IPv4 address."
  [ -s "$PASSWORD_FILE" ] || fail "$PASSWORD_FILE is missing: put SANKET_REPLICATION_PASSWORD's value from the main VM's .env in it (chmod 600)."
  if docker volume inspect "$VOLUME" >/dev/null 2>&1; then
    fail "this VM already has a copy of the database ($VOLUME). To start over, read docs/RUNBOOK.md (Oracle: standby) first."
  fi

  case "$(uname -m)" in aarch64|arm64) ;; *) fail "Physical streaming requires arm64 on both VMs" ;; esac
  [ -s "$STANDBY_HOME/root.crt" ] || fail "Install the primary TLS CA as root.crt"
  echo "==> copying the database from $primary (this takes a while)"
  # The password reaches the container through the environment, never argv.
  PGPASSWORD=$(head -n 1 "$PASSWORD_FILE") compose run --rm -T --no-deps --user postgres -e PGPASSWORD \
    postgres pg_basebackup -h "$primary" -p 5432 -U sanket_replicator -D "$DATA" -R -X stream -c fast \
      -S sanket_standby -d "sslmode=verify-full sslrootcert=/run/root.crt"

  echo "==> starting the standby"
  compose up -d
  deadline=$((SECONDS + ${STANDBY_READY_TIMEOUT_S:-120}))
  until state=$(compose exec -T postgres psql -U postgres -Atq -c "SELECT pg_is_in_recovery()" 2>/dev/null) &&
    [ "$state" = t ]; do
    [ "$SECONDS" -lt "$deadline" ] || fail "the standby did not come up in recovery: docker compose logs postgres."
    sleep "${STANDBY_POLL_S:-2}"
  done
  echo "Streaming. On the main VM the watchdog now alerts if this standby falls behind."
}

main "$@"
