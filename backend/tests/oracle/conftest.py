"""Shared helpers for the Oracle hosting tests (infra/oracle).

These tests need no Docker: compose files are parsed as YAML and shell
scripts run under bash with fake `docker`, `curl`, `rclone` and `age`
commands placed first on PATH.
"""

from __future__ import annotations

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
