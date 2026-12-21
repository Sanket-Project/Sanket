"""watchdog.sh: unhealthy containers, disk, memory, replica lag (spec: Alerting)."""

from __future__ import annotations

from pathlib import Path

import pytest

from tests.oracle.conftest import ORACLE_PATH, Fakes, run_script

WATCHDOG = ORACLE_PATH / "watchdog.sh"
HC = "https://hc-ping.com/watchdog-check"
DF_HEADER = "Filesystem 1024-blocks Used Available Capacity Mounted on"


@pytest.fixture
def vm(tmp_path: Path, fakes: Fakes):
    home = tmp_path / "sanket"
    (home / "state").mkdir(parents=True)
    (home / "compose.yml").write_text("services: {}\n", encoding="utf-8")
    (home / ".env").write_text(f"HC_WATCHDOG_URL={HC}\nSTANDBY_PRIVATE_IP=\n", encoding="utf-8")
    meminfo(home, available_pct=50)
    fakes.commands("docker", "curl", "df")
    return home, fakes


def meminfo(home: Path, available_pct: int) -> Path:
    path = home / "meminfo"
    total = 24_000_000
    path.write_text(
        f"MemTotal:       {total} kB\nMemFree:          100000 kB\n"
        f"MemAvailable:   {total * available_pct // 100} kB\nBuffers:           1000 kB\n",
        encoding="utf-8",
    )
    return path


def disk(fakes: Fakes, used_pct: int) -> None:
    fakes.rule(
        "df -P",
        out=f"{DF_HEADER}\\n/dev/sda1 100 {used_pct} {100 - used_pct} {used_pct}% /\\n"
        f"/dev/sda1 100 {used_pct} {100 - used_pct} {used_pct}% /\\n",
    )


def watchdog(home: Path, fakes: Fakes, standby: str = ""):
    env = {
        **fakes.env,
        "SANKET_HOME": str(home),
        "MEMINFO_FILE": str(home / "meminfo"),
    }
    if standby:
        (home / ".env").write_text(
            f"HC_WATCHDOG_URL={HC}\nSTANDBY_PRIVATE_IP={standby}\n", encoding="utf-8"
        )
    return run_script(WATCHDOG, env=env)


def pings(fakes: Fakes) -> list[str]:
    return [c for c in fakes.calls() if c.startswith("curl ")]


def alert(fakes: Fakes) -> str:
    """The message the last ping sent (curl reads it from stdin)."""
    sent = [line for line in fakes.stdin().split("\ncurl ") if "hc-ping.com" in line]
    return sent[-1] if sent else ""


def test_quiet_when_healthy(vm):
    home, fakes = vm
    disk(fakes, 40)
    result = watchdog(home, fakes)
    assert result.returncode == 0, result.stderr
    sent = pings(fakes)
    assert len(sent) == 1, sent
    assert sent[0].endswith(HC)
    assert not [c for c in fakes.calls() if c.startswith("docker restart")]
    assert not [c for c in fakes.calls() if "pg_stat_replication" in c], (
        "checked a standby that is not set up"
    )


def test_restarts_unhealthy_containers(vm):
    home, fakes = vm
    disk(fakes, 40)
    fakes.rule("ps --filter health=unhealthy", out="sanket-backend-1\\n")
    watchdog(home, fakes)
    calls = fakes.calls()
    assert "docker restart sanket-backend-1" in [c.strip() for c in calls]
    unhealthy = next(c for c in calls if "health=unhealthy" in c)
    assert "label=com.docker.compose.project=sanket" in unhealthy, (
        "would restart other projects' containers"
    )
    assert pings(fakes)[-1].endswith(f"{HC}/fail")
    assert "sanket-backend-1" in alert(fakes)


def test_alerts_on_disk_over_80(vm):
    home, fakes = vm
    disk(fakes, 81)
    result = watchdog(home, fakes)
    assert result.returncode != 0
    assert pings(fakes)[-1].endswith(f"{HC}/fail")
    assert "disk is 81% used" in alert(fakes)


def test_disk_at_80_is_fine(vm):
    home, fakes = vm
    disk(fakes, 80)
    assert watchdog(home, fakes).returncode == 0
    assert pings(fakes)[-1].endswith(HC)


def test_alerts_on_low_memory(vm):
    home, fakes = vm
    disk(fakes, 40)
    meminfo(home, available_pct=9)
    result = watchdog(home, fakes)
    assert result.returncode != 0
    assert pings(fakes)[-1].endswith(f"{HC}/fail")
    assert "memory" in alert(fakes)


def test_alerts_on_replica_lag(vm):
    home, fakes = vm
    disk(fakes, 40)
    fakes.rule("pg_stat_replication", out="301|1\\n")
    result = watchdog(home, fakes, standby="10.0.0.25")
    assert result.returncode != 0
    assert pings(fakes)[-1].endswith(f"{HC}/fail")
    assert "standby is 301 s behind" in alert(fakes)


def test_replica_within_300_seconds_is_fine(vm):
    home, fakes = vm
    disk(fakes, 40)
    fakes.rule("pg_stat_replication", out="300|1\\n")
    assert watchdog(home, fakes, standby="10.0.0.25").returncode == 0


def test_alerts_when_the_standby_is_not_streaming(vm):
    home, fakes = vm
    disk(fakes, 40)
    fakes.rule("pg_stat_replication", out="0|0\\n")
    result = watchdog(home, fakes, standby="10.0.0.25")
    assert result.returncode != 0
    assert "not streaming" in alert(fakes)


def test_unreadable_disk_usage_is_a_problem_not_a_pass(vm):
    home, fakes = vm  # df answers nothing
    result = watchdog(home, fakes)
    assert result.returncode != 0
    assert pings(fakes)[-1].endswith(f"{HC}/fail")


def test_postgres_alert_only_and_cooldown(vm):
    home, fakes = vm
    disk(fakes, 40)
    fakes.rule("ps --filter health=unhealthy", out="sanket-postgres-1\\nsanket-backend-1\\n")
    for _ in range(2):
        assert watchdog(home, fakes).returncode == 1
    restarts = [c for c in fakes.calls() if c.startswith("docker restart")]
    assert restarts == ["docker restart sanket-backend-1"]
    assert "postgres" in alert(fakes)
    assert "cooldown" in alert(fakes)


def test_backup_and_swap_alarm(vm):
    home, fakes = vm
    disk(fakes, 30)
    with (home / ".env").open("a") as env:
        env.write("RCLONE_REMOTE=oci:bucket\n")
    with (home / "meminfo").open("a") as info:
        info.write("SwapTotal: 1000 kB\nSwapFree: 10 kB\n")
    result = watchdog(home, fakes)
    assert result.returncode == 1
    assert "backup" in result.stderr
    assert "swap" in result.stderr
