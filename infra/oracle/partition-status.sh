#!/usr/bin/env bash
# ExecStopPost runs on both successful and failed systemd activations.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
. "$HERE/lib.sh"
suffix=/fail
if [ "${SERVICE_RESULT:-unknown}" = success ]; then suffix=""; fi
hc_ping "$(env_get HC_PARTITIONS_URL)" "$suffix" "Partition maintenance: ${SERVICE_RESULT:-unknown}"
