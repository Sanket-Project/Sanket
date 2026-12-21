#!/usr/bin/env bash
# Prepare a fresh Oracle Cloud Ubuntu 24.04 (arm64) VM for SANKET. Run as root
# from a copy of infra/oracle on the VM; safe to run again:
#
#   sudo bash ./bootstrap.sh <domain>
#
# <domain> is the site's name: a real domain, or <ip-with-dashes>.sslip.io.
# Run from a checkout (infra/oracle next to backend/sql) so the schema SQL
# is copied too. On a running VM, `sudo bash ./bootstrap.sh --update` only
# refreshes the files under /opt/sanket and the systemd units: that is what
# deploy-oracle.yml runs before every deploy.
# Tests set SANKET_BOOTSTRAP_ROOT so every file lands in a scratch folder.
set -euo pipefail

ROOT=${SANKET_BOOTSTRAP_ROOT:-}
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
APP=/opt/sanket
export DEBIAN_FRONTEND=noninteractive

log() { printf '==> %s\n' "$*"; }

install_packages() {
  log "Docker, security updates, fail2ban, rclone, age"
  mkdir -p "$ROOT/etc/apt/keyrings" "$ROOT/etc/apt/sources.list.d" "$ROOT/etc/apt/apt.conf.d"
  if [ ! -s "$ROOT/etc/apt/keyrings/docker.asc" ]; then
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o "$ROOT/etc/apt/keyrings/docker.asc"
  fi
  local arch codename
  arch=$(dpkg --print-architecture)
  # shellcheck source=/dev/null
  codename=$(. "$ROOT/etc/os-release" && echo "$VERSION_CODENAME")
  echo "deb [arch=$arch signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $codename stable" \
    >"$ROOT/etc/apt/sources.list.d/docker.list"
  apt-get update -q
  apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin \
    docker-compose-plugin unattended-upgrades fail2ban rclone age iptables-persistent rsync
  # Ubuntu's unattended-upgrades applies security updates only; never reboot
  # the one server on its own.
  cat >"$ROOT/etc/apt/apt.conf.d/20auto-upgrades" <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF
  echo 'Unattended-Upgrade::Automatic-Reboot "false";' >"$ROOT/etc/apt/apt.conf.d/52sanket-no-reboot"
  systemctl enable --now docker fail2ban unattended-upgrades
}

harden_ssh() {
  log "SSH: keys only, no root login"
  mkdir -p "$ROOT/etc/ssh/sshd_config.d"
  # 10- sorts before cloud-init's 50- file, and sshd keeps the first value.
  local login=${SUDO_USER:-ubuntu}
  [[ "$login" =~ ^[a-z_][a-z0-9_-]*$ && "$login" != root ]] || return 1
  cat >"$ROOT/etc/ssh/sshd_config.d/10-sanket.conf" <<CONF
AllowUsers $login
MaxAuthTries 3
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
CONF
  sshd -t
  systemctl reload ssh
}

open_firewall() {
  # Oracle's Ubuntu image ends the INPUT chain with a REJECT that allows only
  # SSH, even when the cloud security list is open; put 80 and 443 in front of
  # it and save, or the site is unreachable (again after every reboot).
  # No ufw: Oracle advises against it on these images, because it conflicts
  # with the instance rules the boot volume depends on.
  log "firewall: allow 80 and 443"
  local port
  for port in 80 443; do
    if ! iptables -C INPUT -p tcp -m state --state NEW --dport "$port" -j ACCEPT 2>/dev/null; then
      iptables -I INPUT 1 -p tcp -m state --state NEW --dport "$port" -j ACCEPT
    fi
  done
  netfilter-persistent save
}

make_swap() {
  log "4 GB swap"
  if ! grep -qx /swapfile <<<"$(swapon --show=NAME --noheadings)"; then
    if [ ! -s "$ROOT/swapfile" ]; then
      install -m 600 /dev/null "$ROOT/swapfile"
      fallocate -l 4G "$ROOT/swapfile"
      mkswap "$ROOT/swapfile"
    fi
    swapon "$ROOT/swapfile"
  fi
  grep -q '^/swapfile ' "$ROOT/etc/fstab" || echo '/swapfile none swap sw 0 0' >>"$ROOT/etc/fstab"
  mkdir -p "$ROOT/etc/sysctl.d"
  echo 'vm.swappiness=10' >"$ROOT/etc/sysctl.d/90-sanket.conf"
  sysctl --system >/dev/null
}

configure_logs_and_time() {
  log "log caps and time sync"
  mkdir -p "$ROOT/etc/docker" "$ROOT/etc/systemd/journald.conf.d"
  local daemon='{ "log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "3" } }'
  if [ "$(cat "$ROOT/etc/docker/daemon.json" 2>/dev/null)" != "$daemon" ]; then
    echo "$daemon" >"$ROOT/etc/docker/daemon.json"
    systemctl restart docker
  fi
  printf '[Journal]\nSystemMaxUse=500M\n' >"$ROOT/etc/systemd/journald.conf.d/90-sanket.conf"
  systemctl restart systemd-journald
  timedatectl set-ntp true
}

create_user_and_tree() {
  log "service user and $APP"
  if ! id sanket >/dev/null 2>&1; then
    useradd --system --shell /usr/sbin/nologin --home-dir "$APP" --no-create-home sanket
  fi
  usermod -aG docker sanket
  local home="$ROOT$APP"
  mkdir -p "$home"/{bin,state,backups,initdb,sql,postgres,monitoring,secrets}
  chmod 700 "$home/secrets"
  local old
  for old in "$home/bin/"*.sh "$home/monitoring/"*.yml "$home/monitoring/"*.json "$home/postgres/"* "$home/standby/"*.sh; do
    [ -f "$old" ] || continue
    case "$old" in
      "$home/bin/"*) [ -f "$HERE/${old##*/}" ] || rm -f "$old" ;;
      "$home/monitoring/sanket-overview.json") ;;
      "$home/monitoring/"*) [ -f "$HERE/monitoring/${old##*/}" ] || rm -f "$old" ;;
      "$home/postgres/"*) [ -f "$HERE/postgres/${old##*/}" ] || rm -f "$old" ;;
      "$home/standby/"*) [ -f "$HERE/standby/${old##*/}" ] || rm -f "$old" ;;
    esac
  done
  cp "$HERE/compose.yml" "$HERE/Caddyfile" "$home/"
  cp "$HERE/postgres/"* "$home/postgres/"
  mkdir -p "$home/state/metrics"
  cp "$HERE/../grafana/dashboards/sanket-overview.json" "$home/monitoring/"
  cp "$HERE/monitoring/"* "$home/monitoring/"
  cp "$HERE/"*.sh "$home/bin/"
  # systemd and the runbook run these directly, whatever mode they arrived with.
  chmod 755 "$home/bin/"*.sh
  if [ -d "$HERE/standby" ]; then
    mkdir -p "$home/bin/standby"
    cp "$HERE/standby/"*.sh "$home/bin/standby/"
    chmod 755 "$home/bin/standby/"*.sh
  fi
  # deploy.sh builds the database's first-start scripts from this copy.
  local sql="$HERE/../../backend/sql"
  if [ -d "$sql" ]; then
    rm -f "$home/sql/"*.sql
    cp "$sql/"*.sql "$home/sql/"
  else
    log "no backend/sql next to infra/oracle: copy it to $APP/sql before the first deploy"
  fi
  # The frontend mounts this file; it must exist (not become a folder) before
  # the first deploy writes the real one.
  [ -f "$home/state/sanket-config.js" ] || echo 'window.__SANKET_CONFIG__ = {};' >"$home/state/sanket-config.js"
  chown -R sanket:sanket "$home"
  # Both the API and forecast worker run with GID 1000 inside Docker.
  if [ -f "$home/secrets/firebase.json" ]; then
    chown sanket:1000 "$home/secrets/firebase.json"
    chmod 640 "$home/secrets/firebase.json"
  fi
  # PostgreSQL accepts a root-owned key readable by its container group.
  if [ -f "$home/secrets/tls/server.key" ]; then
    chown root:999 "$home/secrets/tls/server.key"
    chmod 640 "$home/secrets/tls/server.key"
  fi
}

install_units() {
  log "systemd units and timers"
  mkdir -p "$ROOT/etc/systemd/system"
  cp "$HERE/systemd/"* "$ROOT/etc/systemd/system/"
  systemctl daemon-reload
  systemctl enable sanket.service
  systemctl enable --now sanket-backup.timer sanket-watchdog.timer sanket-partitions.timer
}

ensure_env() {
  local domain=$1
  # Never again once it exists: new database passwords would lock the app out.
  if [ ! -f "$ROOT$APP/.env" ]; then
    log "generating $APP/.env"
    runuser -u sanket -- "$ROOT$APP/bin/make-env.sh" "$ROOT$APP/.env" "$domain"
  else
    log "$APP/.env exists; left as it is"
  fi
}

config_hash() {
  (cd "$ROOT$APP" && sha256sum Caddyfile postgres/*.conf monitoring/*.yml) | sha256sum
}

reload_changed() {
  local running
  cd "$ROOT$APP"
  running=$(docker compose --profile monitoring ps --services --status running)
  if grep -qx caddy <<<"$running"; then
    docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile
  fi
  if grep -qx postgres <<<"$running"; then
    docker compose exec -T postgres psql -U postgres -v ON_ERROR_STOP=1 -c "SELECT pg_reload_conf()"
  fi
  if grep -qx prometheus <<<"$running"; then
    docker compose --profile monitoring exec -T prometheus wget -qO- --post-data='' http://127.0.0.1:9090/-/reload
  fi
  if grep -qx alertmanager <<<"$running"; then
    docker compose --profile monitoring kill -s HUP alertmanager
  fi
}

main() {
  if [ $# -ne 1 ]; then
    echo "usage: bootstrap.sh <domain> | bootstrap.sh --update" >&2
    exit 2
  fi
  if [ -z "$ROOT" ] && [ "$EUID" -ne 0 ]; then
    echo "bootstrap.sh: run as root (sudo)." >&2
    exit 1
  fi
  if [ "$1" = --update ]; then
    local before
    before=$(config_hash 2>/dev/null || true)
    create_user_and_tree
    install_units
    if [ -z "$ROOT" ] && [ "$before" != "$(config_hash)" ]; then reload_changed; fi
    log "files and units refreshed from $HERE; .env and secrets left as they are."
    return
  fi
  install_packages
  harden_ssh
  open_firewall
  make_swap
  configure_logs_and_time
  create_user_and_tree
  install_units
  ensure_env "$1"
  log "done. Next: fill the empty values in $APP/.env and add $APP/secrets/firebase.json (docs/deploy/oracle-free-tier.md)."
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then main "$@"; fi
