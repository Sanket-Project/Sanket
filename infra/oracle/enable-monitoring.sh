#!/usr/bin/env bash
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
. "$HERE/lib.sh"
cd "$SANKET_HOME"
password=$(env_get PG_EXPORTER_PASSWORD)
[[ "$password" =~ ^[A-Za-z0-9_-]{24,}$ ]] || { echo "Set PG_EXPORTER_PASSWORD to a random hex string"; exit 1; }
read -rs -p 'HTTPS on-call webhook URL: ' url
[[ "$url" == https://* ]] || exit 1
umask 077
printf '%s' "$url" >secrets/alert_webhook
chmod 644 secrets/alert_webhook
compose exec -T postgres psql -U postgres -d sanket -v ON_ERROR_STOP=1 <<SQL
SELECT 'CREATE ROLE sanket_monitor' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='sanket_monitor') \gexec
ALTER ROLE sanket_monitor LOGIN NOSUPERUSER NOBYPASSRLS CONNECTION LIMIT 2 PASSWORD '$password';
GRANT pg_monitor TO sanket_monitor;
SQL
compose --profile monitoring up -d prometheus grafana alertmanager postgres-exporter redis-exporter node-exporter
