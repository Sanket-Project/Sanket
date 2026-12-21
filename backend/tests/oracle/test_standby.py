"""Streaming standby on a matching ARM VM (spec: Backups and recovery, Standby)."""

from __future__ import annotations

import shutil
from pathlib import Path

import pytest
import yaml

from tests.oracle.conftest import ORACLE_PATH, Fakes, load_compose, parse_env, run_script

STANDBY = ORACLE_PATH / "standby"
PRIMARY_IP = "10.0.0.10"
STANDBY_IP = "10.0.0.25"
REPLICATION_PASSWORD = "replication0123456789abcdef"
HBA_LINE = f"hostssl replication sanket_replicator {STANDBY_IP}/32 scram-sha-256"


def hba_rules(text: str) -> list[list[str]]:
    rules = []
    for line in text.splitlines():
        line = line.split("#", 1)[0].strip()
        if line:
            rules.append(line.split())
    return rules


# --- the primary's configuration ---------------------------------------------


def test_postgres_reads_the_hba_file_from_the_repo():
    conf = (ORACLE_PATH / "postgres" / "postgresql.conf").read_text(encoding="utf-8")
    assert "hba_file = '/etc/postgresql/pg_hba.conf'" in conf
    volumes = load_compose()["services"]["postgres"]["volumes"]
    assert "./postgres:/etc/postgresql:ro" in volumes


def test_hba_keeps_container_access():
    rules = hba_rules((ORACLE_PATH / "postgres" / "pg_hba.conf").read_text(encoding="utf-8"))
    # deploy.sh, backups and partition maintenance use the container's socket.
    assert ["local", "all", "all", "trust"] in rules
    # The app containers reach it over the compose network, with a password.
    assert ["host", "all", "all", "samenet", "scram-sha-256"] in rules
    for rule in rules:
        assert "0.0.0.0/0" not in rule, rule
        assert "::/0" not in rule, rule
        if rule[0].startswith("host"):
            assert rule[-1] == "scram-sha-256", rule
            assert rule[3] != "all", rule
    assert ["include_if_exists", "pg_hba.standby.conf"] in rules
    assert not [r for r in rules if "replication" in r], (
        "replication belongs in the standby file only"
    )


# --- setup-primary.sh --------------------------------------------------------


@pytest.fixture
def primary(tmp_path: Path, fakes: Fakes):
    home = tmp_path / "sanket"
    for sub in ("postgres", "state"):
        (home / sub).mkdir(parents=True)
    shutil.copy(ORACLE_PATH / "postgres" / "pg_hba.conf", home / "postgres" / "pg_hba.conf")
    (home / "compose.yml").write_text("services: {}\n", encoding="utf-8")
    env = {
        "POSTGRES_SUPERUSER_PASSWORD": "pgsuper0123456789",
        "SANKET_REPLICATION_PASSWORD": REPLICATION_PASSWORD,
        "STANDBY_PRIVATE_IP": "",
        "JWT_SECRET": "jwt0123456789abcdef",
    }
    (home / ".env").write_text("".join(f"{k}={v}\n" for k, v in env.items()), encoding="utf-8")
    (home / "secrets/tls").mkdir(parents=True)
    for name in ("server.crt", "server.key"):
        (home / "secrets/tls" / name).write_text("fixture")
    fakes.commands("docker", "uname")
    fakes.rule("uname -m", out="aarch64\\n")
    fakes.rule("pg_is_in_recovery", out="f\\n")
    return home, fakes


def setup_primary(home: Path, fakes: Fakes, *args: str):
    env = {**fakes.env, "SANKET_HOME": str(home)}
    return run_script(STANDBY / "setup-primary.sh", *(args or (PRIMARY_IP, STANDBY_IP)), env=env)


def test_hba_allows_only_standby(primary):
    home, fakes = primary
    result = setup_primary(home, fakes)
    assert result.returncode == 0, result.stderr
    written = hba_rules((home / "postgres" / "pg_hba.standby.conf").read_text(encoding="utf-8"))
    assert written == [HBA_LINE.split()]
    template = hba_rules((home / "postgres" / "pg_hba.conf").read_text(encoding="utf-8"))
    assert not [r for r in template if "replication" in r]


def test_primary_port_not_public(primary):
    home, fakes = primary
    assert setup_primary(home, fakes).returncode == 0
    override = yaml.safe_load((home / "compose.override.yml").read_text(encoding="utf-8"))
    assert override == {
        "services": {
            "postgres": {
                "ports": [f"{PRIMARY_IP}:5432:5432"],
                "volumes": ["./secrets/tls:/run/pg-tls:ro"],
            }
        }
    }
    # The scripts' compose calls carry the override from now on.
    up = [c for c in fakes.calls() if c.rstrip().endswith("up -d postgres")]
    assert up, fakes.calls()
    assert "compose.override.yml" in up[-1]


@pytest.mark.parametrize(
    ("this_vm", "standby"),
    [
        ("0.0.0.0", STANDBY_IP),
        ("129.146.10.20", STANDBY_IP),  # a public address would open Postgres to the internet
        (PRIMARY_IP, "10.0.0.0/16"),
        (PRIMARY_IP, "not-an-ip"),
        (PRIMARY_IP, "10.0.0.300"),
    ],
)
def test_refuses_anything_but_private_addresses(primary, this_vm, standby):
    home, fakes = primary
    before = (home / ".env").read_bytes()
    result = setup_primary(home, fakes, this_vm, standby)
    assert result.returncode != 0
    assert not (home / "compose.override.yml").exists()
    assert not (home / "postgres" / "pg_hba.standby.conf").exists()
    assert (home / ".env").read_bytes() == before
    assert fakes.calls() == []


def test_creates_the_replicator_through_stdin(primary):
    home, fakes = primary
    assert setup_primary(home, fakes).returncode == 0
    piped = fakes.stdin()
    assert "pg_create_physical_replication_slot('sanket_standby'" in piped
    assert "pg_replication_slots" in piped
    assert "CREATE ROLE sanket_replicator" in piped
    assert (
        "ALTER ROLE sanket_replicator WITH REPLICATION LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS"
        in piped
    )
    assert f"PASSWORD '{REPLICATION_PASSWORD}'" in piped
    for call in fakes.calls():
        assert REPLICATION_PASSWORD not in call


def test_records_the_standby_for_the_watchdog(primary):
    home, fakes = primary
    assert setup_primary(home, fakes).returncode == 0
    env = parse_env(home / ".env")
    assert env["STANDBY_PRIVATE_IP"] == STANDBY_IP
    assert env["SANKET_REPLICATION_PASSWORD"] == REPLICATION_PASSWORD
    assert env["JWT_SECRET"] == "jwt0123456789abcdef"


def test_reloads_the_rules_after_restarting(primary):
    home, fakes = primary
    assert setup_primary(home, fakes).returncode == 0
    calls = fakes.calls()
    up = next(i for i, c in enumerate(calls) if c.rstrip().endswith("up -d postgres"))
    assert any("pg_reload_conf()" in c for c in calls[up:])


def test_needs_the_replication_password(primary):
    home, fakes = primary
    env_file = home / ".env"
    env_file.write_text(
        env_file.read_text(encoding="utf-8").replace(REPLICATION_PASSWORD, ""), encoding="utf-8"
    )
    result = setup_primary(home, fakes)
    assert result.returncode != 0
    assert "SANKET_REPLICATION_PASSWORD" in result.stderr
    assert not (home / "compose.override.yml").exists()


def test_every_compose_caller_sees_the_override():
    # The boot unit and partition job run plain `docker compose` from
    # /opt/sanket, which reads compose.yml and compose.override.yml itself.
    from tests.oracle.test_bootstrap import _unit

    for name in ("sanket.service", "sanket-partitions.service"):
        service = _unit(name)["Service"]
        assert service["WorkingDirectory"] == "/opt/sanket", name
        assert service["ExecStart"].startswith("/usr/bin/docker compose "), name
        assert " -f " not in service["ExecStart"], name


# --- the standby VM ----------------------------------------------------------


@pytest.fixture
def replica_vm(tmp_path: Path, fakes: Fakes):
    home = tmp_path / "sanket-standby"
    home.mkdir()
    shutil.copy(STANDBY / "compose.yml", home / "compose.yml")
    (home / "replication.password").write_text(f"{REPLICATION_PASSWORD}\n", encoding="utf-8")
    (home / "root.crt").write_text("fixture")
    fakes.commands("docker", "hostname", "uname")
    fakes.rule("uname -m", out="aarch64\\n")
    fakes.rule("volume inspect", code=1)
    fakes.rule("pg_is_in_recovery", out="t\\n")
    fakes.rule("hostname", out="sanket-standby\\n")
    return home, fakes


def on_standby(script: str, home: Path, fakes: Fakes, *args: str, stdin: str | None = None):
    env = {**fakes.env, "STANDBY_HOME": str(home), "STANDBY_POLL_S": "0"}
    return run_script(STANDBY / script, *args, env=env, stdin=stdin)


def test_replica_compose_matches_the_primary_architecture():
    compose = yaml.safe_load((STANDBY / "compose.yml").read_text(encoding="utf-8"))
    postgres = compose["services"]["postgres"]
    assert compose["name"] == "sanket-standby"
    assert postgres["image"] == load_compose()["services"]["postgres"]["image"]
    assert postgres["platform"] == "linux/arm64"
    assert postgres["mem_limit"] == "640m"
    assert "shared_buffers=128MB" in postgres["command"]
    assert "hot_standby=on" in postgres["command"]
    assert "ports" not in postgres
    assert postgres["restart"] == "unless-stopped"
    assert "healthcheck" in postgres
    assert postgres["logging"]["options"]["max-size"] == "10m"
    # A hot standby refuses to start below the primary's max_connections (60).
    assert not [c for c in postgres["command"] if c.startswith("max_connections=")]


def test_replica_uses_basebackup_and_standby_signal(replica_vm):
    home, fakes = replica_vm
    result = on_standby("setup-replica.sh", home, fakes, PRIMARY_IP)
    assert result.returncode == 0, result.stderr
    calls = fakes.calls()
    backup = [c for c in calls if "pg_basebackup" in c]
    assert len(backup) == 1, calls
    for part in (
        "run --rm",
        "--user postgres",
        "-e PGPASSWORD",
        f"pg_basebackup -h {PRIMARY_IP} -p 5432 -U sanket_replicator",
        "-D /var/lib/postgresql/data",
        " -R",
        "sslmode=verify-full",
        "sslrootcert=/run/root.crt",
        "-S sanket_standby",
        "-X stream",
    ):
        assert part in backup[0], part
    for call in calls:
        assert REPLICATION_PASSWORD not in call
    started = next(i for i, c in enumerate(calls) if c.rstrip().endswith(" up -d"))
    assert started > calls.index(backup[0])


def test_replica_refuses_to_overwrite_an_existing_copy(replica_vm):
    home, fakes = replica_vm
    fakes.rules.write_bytes(b"volume inspect|0|0|\n")
    result = on_standby("setup-replica.sh", home, fakes, PRIMARY_IP)
    assert result.returncode != 0
    assert "already" in result.stderr
    assert not [c for c in fakes.calls() if "pg_basebackup" in c]


def test_replica_needs_the_password_file(replica_vm):
    home, fakes = replica_vm
    (home / "replication.password").unlink()
    result = on_standby("setup-replica.sh", home, fakes, PRIMARY_IP)
    assert result.returncode != 0
    assert "replication.password" in result.stderr
    assert fakes.calls() == []


def test_promote_requires_confirmation(replica_vm):
    home, fakes = replica_vm
    refused = on_standby("promote.sh", home, fakes, stdin="yes\n")
    assert refused.returncode != 0
    assert "Nothing changed" in refused.stderr
    assert not [c for c in fakes.calls() if "promote" in c]

    fakes.rules.write_bytes(
        b"uname -m|0|0|aarch64\\n\nvolume inspect|1|0|\nhostname|0|0|sanket-standby\\n\npg_is_in_recovery|0|0|f\\n\n"
    )
    promoted = on_standby("promote.sh", home, fakes, stdin="sanket-standby\n")
    assert promoted.returncode == 0, promoted.stderr
    assert any(
        "exec -T -u postgres postgres pg_ctl promote -D /var/lib/postgresql/data" in c
        for c in fakes.calls()
    )


def test_tls_and_wal_cap(primary):
    home, fakes = primary
    assert setup_primary(home, fakes).returncode == 0
    conf = (ORACLE_PATH / "postgres/postgresql.conf").read_text()
    assert "max_slot_wal_keep_size = 2GB" in conf
    assert "include_if_exists = 'replication-tls.conf'" in conf
    assert "ssl = on" in (home / "postgres/replication-tls.conf").read_text()


def test_no_cross_architecture_copy(replica_vm):
    home, fakes = replica_vm
    fakes.rules.write_bytes(
        b"uname -m|0|0|x86_64\\n\nvolume inspect|1|0|\npg_is_in_recovery|0|0|t\\n\n"
    )
    result = on_standby("setup-replica.sh", home, fakes, PRIMARY_IP)
    assert result.returncode != 0
    assert "arm64" in result.stderr
    assert not any("pg_basebackup" in c for c in fakes.calls())


@pytest.mark.parametrize("address", ["10.1.2.999", "8.8.8.8"])
def test_reject_public_or_invalid_primary(replica_vm, address):
    home, fakes = replica_vm
    assert on_standby("setup-replica.sh", home, fakes, address).returncode != 0
    assert not any("pg_basebackup" in c for c in fakes.calls())


def test_cleanup_failed_copy(replica_vm):
    home, fakes = replica_vm
    fakes.rule("pg_basebackup", code=1)
    assert on_standby("setup-replica.sh", home, fakes, PRIMARY_IP).returncode != 0
    assert "docker volume rm sanket-standby_pgdata" in fakes.calls()
