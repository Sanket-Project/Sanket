#!/usr/bin/env bash
# Open the main VM's database to the standby. Run once on the main VM as
# sanket, after creating the ARM VM:
#
#   /opt/sanket/bin/standby/setup-primary.sh <this-vm-private-ip> <standby-private-ip>
#
# Both addresses are "Private IPv4 address" on each instance's page in the
# Oracle console. Then:
# - sanket_replicator is created or updated: REPLICATION and LOGIN, nothing
#   else; its password is SANKET_REPLICATION_PASSWORD from .env (via stdin);
# - postgres/pg_hba.standby.conf allows replication from the standby's
#   address only;
# - compose.override.yml publishes 5432 on this VM's private address only
#   (the OCI security list must also allow 5432 from the standby's /32);
# - STANDBY_PRIVATE_IP goes into .env, so the watchdog starts checking lag;
# - the postgres container is recreated to publish the port: the app loses
#   its database for a few seconds, so run it in a quiet hour.
# Safe to run again, for example with a new standby address.
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=../lib.sh
. "$HERE/../lib.sh"

fail() {
  printf 'setup-primary.sh: %s\n' "$*" >&2
  exit 1
}

# Only RFC 1918 addresses: a public one here would put Postgres on the internet.
private_ipv4() {
  local ip=$1 a b c d
  [[ "$ip" =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]] || return 1
  a=${BASH_REMATCH[1]} b=${BASH_REMATCH[2]} c=${BASH_REMATCH[3]} d=${BASH_REMATCH[4]}
  for octet in "$a" "$b" "$c" "$d"; do [ "$octet" -le 255 ] || return 1; done
  [ "$a" -eq 10 ] || { [ "$a" -eq 172 ] && [ "$b" -ge 16 ] && [ "$b" -le 31 ]; } ||
    { [ "$a" -eq 192 ] && [ "$b" -eq 168 ]; }
}

write_file() { # path mode, content on stdin
  local tmp
  tmp=$(mktemp "$1.XXXXXX")
  cat >"$tmp"
  chmod "$2" "$tmp"
  mv "$tmp" "$1"
}

env_set() { # key value: replace or add one line of .env, keeping the rest
  local tmp
  tmp=$(mktemp "$SANKET_HOME/.env.XXXXXX")
  chmod 600 "$tmp"
  grep -vE "^$1=" "$ENV_FILE" >"$tmp" || true
  printf '%s=%s\n' "$1" "$2" >>"$tmp"
  mv "$tmp" "$ENV_FILE"
}

replicator_sql() {
  cat <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sanket_replicator') THEN
    CREATE ROLE sanket_replicator;
  END IF;
END
\$\$;
ALTER ROLE sanket_replicator WITH REPLICATION LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD $(sql_quote "$1");
SELECT pg_create_physical_replication_slot('sanket_standby', true)
WHERE NOT EXISTS (SELECT FROM pg_replication_slots WHERE slot_name = 'sanket_standby');
SQL
}

main() {
  [ $# -eq 2 ] || fail "usage: setup-primary.sh <this-vm-private-ip> <standby-private-ip>"
  local this_vm=$1 standby=$2 password deadline
  private_ipv4 "$this_vm" || fail "$this_vm is not a private IPv4 address (10.x, 172.16-31.x, 192.168.x). Nothing changed."
  private_ipv4 "$standby" || fail "$standby is not a private IPv4 address (10.x, 172.16-31.x, 192.168.x). Nothing changed."
  [ -f "$ENV_FILE" ] || fail "$ENV_FILE is missing. Nothing changed."
  password=$(env_get SANKET_REPLICATION_PASSWORD)
  [ -n "$password" ] || fail "SANKET_REPLICATION_PASSWORD is empty in $ENV_FILE. Nothing changed."

  case "$(uname -m)" in aarch64|arm64) ;; *) fail "Physical streaming requires arm64 on both VMs" ;; esac
  for file in server.crt server.key; do
    [ -s "$SANKET_HOME/secrets/tls/$file" ] || fail "Missing TLS $file. See docs/RUNBOOK.md."
  done
  log "creating or updating the replication role"
  replicator_sql "$password" | compose exec -T postgres psql -U postgres -d sanket -v ON_ERROR_STOP=1 -q >/dev/null

  write_file "$SANKET_HOME/postgres/replication-tls.conf" 644 <<TLS
ssl = on
ssl_cert_file = '/run/pg-tls/server.crt'
ssl_key_file = '/run/pg-tls/server.key'
TLS

  log "allowing replication from $standby only"
  write_file "$SANKET_HOME/postgres/pg_hba.standby.conf" 644 <<HBA
# Written by standby/setup-primary.sh: the standby on the ARM VM, and nothing else.
hostssl replication sanket_replicator $standby/32 scram-sha-256
HBA

  log "publishing 5432 on $this_vm (private) only"
  write_file "$SANKET_HOME/compose.override.yml" 644 <<YAML
# Written by standby/setup-primary.sh. Postgres is reachable on this VM's
# private address for the standby; never on a public one.
services:
  postgres:
    volumes:
      - ./secrets/tls:/run/pg-tls:ro
    ports:
      - "$this_vm:5432:5432"
YAML
  env_set STANDBY_PRIVATE_IP "$standby"

  log "recreating the postgres container"
  compose up -d postgres
  deadline=$((SECONDS + 120))
  until compose exec -T postgres pg_isready -U postgres -q; do
    [ "$SECONDS" -lt "$deadline" ] || fail "postgres did not come back within 120 s: docker compose ps, docker compose logs postgres."
    sleep "${STANDBY_POLL_S:-2}"
  done
  compose exec -T postgres psql -U postgres -Atq -c "SELECT pg_reload_conf()" >/dev/null

  cat <<NEXT
Done. Next:
  1. Oracle console: the subnet's security list allows TCP 5432 from $standby/32 only.
  2. Install the issuing CA as /opt/sanket-standby/root.crt on the standby, then put SANKET_REPLICATION_PASSWORD's value from $ENV_FILE into
     /opt/sanket-standby/replication.password (mode 600), then run
     /opt/sanket-standby/setup-replica.sh $this_vm
  3. Within a few minutes the watchdog checks the standby's lag every two minutes.
NEXT
}

main "$@"
