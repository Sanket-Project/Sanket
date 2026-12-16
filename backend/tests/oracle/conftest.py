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


SHIMS_PATH = Path(__file__).resolve().parent / "shims"


def run_script(
    path: Path | str,
    *args: str,
    env: dict[str, str] | None = None,
    shims: bool = False,
    stdin: str | None = None,
) -> subprocess.CompletedProcess[str]:
    """Run an infra/oracle script under bash and capture its output.

    With ``shims=True`` the fake commands in tests/oracle/shims come first on
    PATH; they append their argv to $SHIM_LOG and fail when $SHIM_FAIL is a
    substring of their command line.
    """
    full_env = {**os.environ, **(env or {})}
    if shims:
        full_env["PATH"] = str(SHIMS_PATH) + os.pathsep + full_env["PATH"]
    return subprocess.run(  # noqa: S603 - runs this repo's own scripts
        [_bash(), str(path), *args],
        env=full_env,
        input=stdin,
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
