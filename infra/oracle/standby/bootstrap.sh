#!/usr/bin/env bash
# Run from the checkout on the standby. Keep public web ports closed.
set -euo pipefail
[[ "$EUID" == 0 && "$(uname -m)" == aarch64 ]] || exit 1
# shellcheck source=../bootstrap.sh
. "$(dirname "${BASH_SOURCE[0]}")/../bootstrap.sh"
install_packages
harden_ssh
make_swap
configure_logs_and_time
install -d -m 0700 /opt/sanket-standby
install -m 0755 "$HERE"/standby/{promote,setup-replica}.sh /opt/sanket-standby/
install -m 0644 "$HERE/standby/compose.yml" /opt/sanket-standby/
