"""Shared helpers for the Oracle hosting tests (infra/oracle).

These tests need no Docker: compose files are parsed as YAML and shell
scripts run under bash with fake `docker`, `curl`, `rclone` and `age`
commands placed first on PATH.
"""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest
import yaml

ORACLE_PATH = Path(__file__).resolve().parents[3] / "infra" / "oracle"


@pytest.fixture
def oracle_dir() -> Path:
    return ORACLE_PATH


def load_compose(name: str = "compose.yml") -> dict[str, Any]:
    """The compose file as written (no variable interpolation)."""
    return yaml.safe_load((ORACLE_PATH / name).read_text(encoding="utf-8"))


def _bash() -> str:
    """bash that runs these scripts: Git's on Windows (System32's is WSL)."""
    if os.name == "nt":
        for candidate in (
            os.environ.get("SANKET_TEST_BASH", ""),
            r"C:\Program Files\Git\bin\bash.exe",
            r"C:\Program Files\Git\usr\bin\bash.exe",
        ):
            if candidate and Path(candidate).exists():
                return candidate
    found = shutil.which("bash")
    if not found:
        pytest.skip("bash is not available")
    return found


SHIM_TEMPLATE = Path(__file__).resolve().parent / "shims" / "shim.sh"


class Fakes:
    """Fake external commands for one test: names, canned answers, a call log.

    ``commands("docker", "curl")`` puts recording doubles first on PATH;
    ``rule(pattern, code, times, out)`` scripts their answers (see shims/shim.sh);
    ``calls()`` returns every recorded "name args" line in order.
    """

    def __init__(self, root: Path) -> None:
        self.dir = root / "fake-bin"
        self.dir.mkdir()
        self.log = root / "calls.log"
        self.rules = root / "rules.txt"
        self.rules.write_text("", encoding="utf-8")

    def commands(self, *names: str) -> Fakes:
        body = SHIM_TEMPLATE.read_bytes()
        for name in names:
            target = self.dir / name
            target.write_bytes(body)
            target.chmod(0o755)
        return self

    def rule(self, pattern: str, code: int = 0, times: int = 0, out: str = "") -> Fakes:
        with self.rules.open("a", encoding="utf-8", newline="\n") as f:
            f.write(f"{pattern}|{code}|{times}|{out}\n")
        return self

    def calls(self) -> list[str]:
        if not self.log.exists():
            return []
        return self.log.read_text(encoding="utf-8").splitlines()

    def stdin(self) -> str:
        path = Path(f"{self.log}.stdin")
        return path.read_text(encoding="utf-8") if path.exists() else ""

    @property
    def env(self) -> dict[str, str]:
        return {
            "FAKE_BIN": str(self.dir),
            "SHIM_LOG": str(self.log),
            "SHIM_RULES": str(self.rules),
        }


@pytest.fixture
def fakes(tmp_path: Path) -> Fakes:
    return Fakes(tmp_path)


_PREPEND_FAKES = (
    'if [ -n "${FAKE_BIN:-}" ]; then '
    'if command -v cygpath >/dev/null 2>&1; then FAKE_BIN=$(cygpath -u "$FAKE_BIN"); fi; '
    'PATH="$FAKE_BIN:$PATH"; fi; exec "$BASH" "$@"'
)


def run_script(
    path: Path | str,
    *args: str,
    env: dict[str, str] | None = None,
    stdin: str | None = None,
) -> subprocess.CompletedProcess[str]:
    """Run an infra/oracle script under bash and capture its output."""
    # Fakes go first on PATH from inside bash: Git for Windows' launcher puts
    # its own tools (chown, id, ...) in front of anything set beforehand.
    return subprocess.run(  # noqa: S603 - runs this repo's own scripts
        [_bash(), "-c", _PREPEND_FAKES, "run-script", str(path), *args],
        env={**os.environ, **(env or {})},
        input=stdin if stdin is not None else "",
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=120,
    )


def parse_env(path: Path) -> dict[str, str]:
    """KEY=value lines of an env file (comments and blanks skipped)."""
    values: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        key, _, value = line.partition("=")
        values[key] = value
    return values
