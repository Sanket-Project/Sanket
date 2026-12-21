"""bootstrap.sh prepares a fresh Oracle Ubuntu VM and is safe to re-run.

It runs against fake system commands with SANKET_BOOTSTRAP_ROOT pointing every
file it writes into a scratch folder, so the tests see what it really does.
"""

from __future__ import annotations

import configparser
import json
import re
import subprocess
from pathlib import Path

import pytest

from tests.oracle.conftest import ORACLE_PATH, _bash, run_script

SCRIPT = ORACLE_PATH / "bootstrap.sh"
SYSTEM = (
    "apt-get",
    "curl",
    "dpkg",
    "systemctl",
    "sshd",
    "iptables",
    "netfilter-persistent",
    "ufw",
    "swapon",
    "fallocate",
    "mkswap",
    "sysctl",
    "timedatectl",
    "id",
    "useradd",
    "usermod",
    "chown",
    "runuser",
)


@pytest.fixture
def vm(tmp_path, fakes):
    root = tmp_path / "root"
    (root / "etc").mkdir(parents=True)
    (root / "etc" / "os-release").write_text("VERSION_CODENAME=noble\n", encoding="utf-8")
    (root / "etc" / "fstab").write_text("", encoding="utf-8")
    fakes.commands(*SYSTEM)
    fakes.rule("dpkg --print-architecture", out="arm64\\n")
    return root, fakes


def bootstrap(root: Path, fakes, *rules: tuple[str, int]):
    for pattern, code in rules:
        fakes.rule(pattern, code)
    result = run_script(
        SCRIPT, "sanket.example.com", env={**fakes.env, "SANKET_BOOTSTRAP_ROOT": str(root)}
    )
    assert result.returncode == 0, result.stdout + result.stderr
    return fakes.calls()


FIRST_RUN = (("id sanket", 1), ("iptables -C", 1), ("swapon --show", 0))


def test_all_scripts_are_strict():
    scripts = sorted(ORACLE_PATH.rglob("*.sh"))
    assert scripts
    for script in scripts:
        text = script.read_text(encoding="utf-8")
        assert text.startswith("#!/usr/bin/env bash\n"), script.name
        assert "set -euo pipefail" in text, script.name
        check = subprocess.run([_bash(), "-n", str(script)], capture_output=True, text=True)  # noqa: S603
        assert check.returncode == 0, f"{script.name}: {check.stderr}"


def test_opens_web_ports_past_oracle_iptables(vm):
    # Oracle's image ends INPUT with a REJECT; rules must go in front of it and
    # be saved, or the site is unreachable after the next reboot.
    root, fakes = vm
    calls = bootstrap(root, fakes, *FIRST_RUN)
    inserts = [c for c in calls if c.startswith("iptables -I INPUT")]
    assert len(inserts) == 2
    assert any("--dport 80 " in c + " " and "-j ACCEPT" in c for c in inserts)
    assert any("--dport 443 " in c + " " and "-j ACCEPT" in c for c in inserts)
    assert calls.index("netfilter-persistent save") > calls.index(inserts[-1])
    assert not any(c.startswith(("iptables -F", "ufw")) for c in calls)


def test_firewall_rules_are_not_duplicated_on_a_rerun(vm):
    root, fakes = vm
    calls = bootstrap(root, fakes, ("id sanket", 1), ("iptables -C", 0))
    assert not [c for c in calls if c.startswith("iptables -I")]


def test_ssh_hardened(vm):
    root, fakes = vm
    calls = bootstrap(root, fakes, *FIRST_RUN)
    conf = "".join(
        p.read_text(encoding="utf-8") for p in (root / "etc/ssh/sshd_config.d").glob("*.conf")
    )
    assert re.search(r"^PasswordAuthentication no$", conf, re.M)
    assert re.search(r"^PermitRootLogin no$", conf, re.M)
    # The config is checked before ssh reloads it, so a typo cannot lock us out.
    assert calls.index("sshd -t") < calls.index("systemctl reload ssh")


def test_installs_required_packages(vm):
    root, fakes = vm
    calls = bootstrap(root, fakes, *FIRST_RUN)
    install = next(c for c in calls if c.startswith("apt-get install"))
    for package in (
        "docker-ce",
        "docker-compose-plugin",
        "unattended-upgrades",
        "fail2ban",
        "rclone",
        "age",
        "rsync",
    ):
        assert f" {package} " in install + " ", package
    docker_list = (root / "etc/apt/sources.list.d/docker.list").read_text(encoding="utf-8")
    assert "arch=arm64" in docker_list
    assert " noble stable" in docker_list


def test_swap_and_log_limits(vm):
    root, fakes = vm
    calls = bootstrap(root, fakes, *FIRST_RUN)
    assert any(c.startswith("fallocate -l 4G") for c in calls)
    assert "/swapfile none swap sw 0 0" in (root / "etc/fstab").read_text(encoding="utf-8")
    daemon = json.loads((root / "etc/docker/daemon.json").read_text(encoding="utf-8"))
    assert daemon["log-opts"] == {"max-size": "10m", "max-file": "3"}
    journald = "".join(
        p.read_text(encoding="utf-8") for p in (root / "etc/systemd/journald.conf.d").glob("*.conf")
    )
    assert re.search(r"^SystemMaxUse=\d+[MG]$", journald, re.M)


def test_swap_is_made_once(vm):
    root, fakes = vm
    (root / "etc" / "fstab").write_text("/swapfile none swap sw 0 0\n", encoding="utf-8")
    fakes.rule("swapon --show", out="/swapfile\\n")
    calls = bootstrap(root, fakes, ("id sanket", 0), ("iptables -C", 0))
    assert not any(c.startswith(("fallocate", "mkswap")) for c in calls)
    assert (root / "etc" / "fstab").read_text(encoding="utf-8").count("/swapfile") == 1


def test_creates_the_service_user_and_tree(vm):
    root, fakes = vm
    calls = bootstrap(root, fakes, *FIRST_RUN)
    assert any(c.startswith("useradd") and "nologin" in c and c.endswith(" sanket") for c in calls)
    assert "usermod -aG docker sanket" in calls
    home = root / "opt" / "sanket"
    for name in (
        "compose.yml",
        "Caddyfile",
        "postgres/postgresql.conf",
        "bin/make-env.sh",
        "state/sanket-config.js",
    ):
        assert (home / name).exists(), name
    assert (home / "secrets").is_dir()


def test_does_not_regenerate_env(vm):
    root, fakes = vm
    calls = bootstrap(root, fakes, *FIRST_RUN)
    make_env = [c for c in calls if c.startswith("runuser") and "make-env.sh" in c]
    assert len(make_env) == 1
    assert make_env[0].endswith(" sanket.example.com")
    env_file = root / "opt" / "sanket" / ".env"
    env_file.write_text("JWT_SECRET=keep\n", encoding="utf-8")
    before = len(fakes.calls())
    bootstrap(root, fakes)
    assert not [c for c in fakes.calls()[before:] if "make-env.sh" in c]
    assert env_file.read_text(encoding="utf-8") == "JWT_SECRET=keep\n"


def test_enables_the_timers(vm):
    root, fakes = vm
    calls = bootstrap(root, fakes, *FIRST_RUN)
    enable = " ".join(c for c in calls if c.startswith("systemctl enable"))
    for unit in (
        "sanket.service",
        "sanket-backup.timer",
        "sanket-watchdog.timer",
        "sanket-partitions.timer",
    ):
        assert unit in enable, unit
    assert "sanket-drill.timer" not in enable
    assert (root / "etc/systemd/system/sanket-backup.timer").exists()


def _unit(name: str) -> configparser.ConfigParser:
    parser = configparser.ConfigParser(interpolation=None, strict=False)
    parser.optionxform = str  # systemd keys are case-sensitive
    parser.read(ORACLE_PATH / "systemd" / name, encoding="utf-8")
    return parser


@pytest.mark.parametrize(
    ("timer", "when"),
    [
        ("sanket-backup.timer", "*-*-* 02:00:00 Asia/Kolkata"),
        ("sanket-drill.timer", "Sun *-*-* 04:00:00 Asia/Kolkata"),
        ("sanket-watchdog.timer", "*-*-* *:00/2:00 Asia/Kolkata"),
        ("sanket-partitions.timer", "*-*-* 03:00:00 Asia/Kolkata"),
    ],
)
def test_timers_use_ist(timer, when):
    unit = _unit(timer)
    assert unit["Timer"]["OnCalendar"] == when
    if timer in ("sanket-backup.timer", "sanket-drill.timer"):
        assert unit["Timer"]["Persistent"] == "true"


def test_service_starts_stack():
    unit = _unit("sanket.service")
    assert unit["Service"]["ExecStart"] == "/usr/bin/docker compose up -d"
    assert unit["Service"]["WorkingDirectory"] == "/opt/sanket"
    assert unit["Service"]["User"] == "sanket"
    assert "docker.service" in unit["Unit"]["After"]


def test_partitions_unit_runs_the_maintenance_function():
    exec_start = _unit("sanket-partitions.service")["Service"]["ExecStart"]
    assert "exec -T postgres psql -U sanket_app -d sanket -v ON_ERROR_STOP=1" in exec_start
    assert "SELECT * FROM sanket_maintain_partitions();" in exec_start


# --- refreshing a running VM (deploy-oracle.yml) -----------------------------


def update(root: Path, fakes):
    result = run_script(SCRIPT, "--update", env={**fakes.env, "SANKET_BOOTSTRAP_ROOT": str(root)})
    assert result.returncode == 0, result.stdout + result.stderr
    return fakes.calls()


def test_update_refreshes_files_and_units_only(vm):
    root, fakes = vm
    bootstrap(root, fakes, *FIRST_RUN)
    home = root / "opt" / "sanket"
    (home / ".env").write_text("JWT_SECRET=keep\n", encoding="utf-8")
    (home / "bin" / "deploy.sh").write_text("old release\n", encoding="utf-8")
    (home / "compose.override.yml").write_text("services: {}\n", encoding="utf-8")
    fakes.rules.write_bytes(b"")  # the first run made the user; nothing is missing now
    before = len(fakes.calls())
    calls = update(root, fakes)[before:]
    assert (home / "bin" / "deploy.sh").read_bytes() == (ORACLE_PATH / "deploy.sh").read_bytes()
    assert "systemctl daemon-reload" in calls
    for skipped in ("apt-get", "iptables", "swapon", "fallocate", "sshd", "runuser", "useradd"):
        assert not [c for c in calls if c.startswith(skipped)], skipped
    assert (home / ".env").read_text(encoding="utf-8") == "JWT_SECRET=keep\n"
    assert (home / "compose.override.yml").exists()


def test_update_takes_no_domain(vm):
    root, fakes = vm
    result = run_script(
        SCRIPT, "--update", "extra", env={**fakes.env, "SANKET_BOOTSTRAP_ROOT": str(root)}
    )
    assert result.returncode != 0
    assert "usage" in result.stderr


def test_copies_the_schema_sql_from_the_repo(vm):
    root, fakes = vm
    sql = root / "opt" / "sanket" / "sql"
    bootstrap(root, fakes, *FIRST_RUN)
    shipped = sorted(p.name for p in (ORACLE_PATH.parents[1] / "backend" / "sql").glob("*.sql"))
    assert shipped
    assert sorted(p.name for p in sql.glob("*.sql")) == shipped
    (sql / "999_removed_upstream.sql").write_text("SELECT 1;\n", encoding="utf-8")
    update(root, fakes)
    assert not (sql / "999_removed_upstream.sql").exists()


def test_scripts_are_executable_on_the_vm(vm):
    root, fakes = vm
    fakes.commands("chmod")
    calls = bootstrap(root, fakes, *FIRST_RUN)
    chmod = " ".join(c for c in calls if c.startswith("chmod 755"))
    for script in (
        "bin/deploy.sh",
        "bin/backup.sh",
        "bin/watchdog.sh",
        "bin/standby/setup-primary.sh",
    ):
        assert script in chmod.replace("\\", "/"), script


def test_scripts_are_committed_executable():
    # systemd runs /opt/sanket/bin/*.sh directly; a checkout on the VM must
    # carry the executable bit too.
    listing = subprocess.run(
        ["git", "ls-files", "-s", "--", "infra/oracle"],  # noqa: S607
        cwd=ORACLE_PATH.parents[1],
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    modes = {
        line.split("\t")[1]: line.split()[0]
        for line in listing.splitlines()
        if line.endswith(".sh")
    }
    assert modes
    assert {path for path, mode in modes.items() if mode != "100755"} == set()


def test_firebase_group_matches_image_on_update(vm):
    root, fakes = vm
    home = root / "opt/sanket/secrets"
    home.mkdir(parents=True)
    (home / "firebase.json").write_text("{}")
    fakes.commands("chmod")
    calls = update(root, fakes)
    assert any("chown sanket:1000 " in c and c.endswith("firebase.json") for c in calls)
    assert any("chmod 640 " in c and c.endswith("firebase.json") for c in calls)


@pytest.mark.parametrize(("result", "suffix"), [("success", ""), ("exit-code", "/fail")])
def test_partition_reporting(vm, result, suffix):
    root, fakes = vm
    service = _unit("sanket-partitions.service")
    assert service["Unit"]["OnFailure"] == "sanket-partitions-alert.service"
    assert _unit("sanket-partitions.timer")["Timer"]["Persistent"] == "true"
    assert service["Service"]["ExecStopPost"] == "/opt/sanket/bin/partition-status.sh"
    fakes.commands("curl")
    (root / ".env").write_text("HC_PARTITIONS_URL=https://hc.example/partitions\n")
    outcome = run_script(
        ORACLE_PATH / "partition-status.sh",
        env={**fakes.env, "SERVICE_RESULT": result, "SANKET_HOME": str(root)},
    )
    assert outcome.returncode == 0
    assert fakes.calls()[-1].endswith("https://hc.example/partitions" + suffix)


def test_finite_unit_timeouts_and_host_guards():
    for unit in (ORACLE_PATH / "systemd").glob("*.service"):
        assert _unit(unit.name)["Service"]["TimeoutStartSec"] != "0"
    assert (ORACLE_PATH / "standby/bootstrap.sh").exists()
    for command in ["AllowUsers", "MaxAuthTries", "caddy reload", "pg_reload_conf()", "/-/reload"]:
        assert command in SCRIPT.read_text()
