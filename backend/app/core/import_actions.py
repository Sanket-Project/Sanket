"""Audit actions that record a data import (spec 2026-11-27 §5.4).

The platform read functions count these for a customer's last import and its
imports in the last 30 days. Migration 0050 copies this tuple as a literal, and
``tests/test_platform_import_actions.py`` fails when an import action in the
code is missing from it.
"""

from __future__ import annotations

from typing import Final

IMPORT_ACTIONS: Final = (
    "integration.upload",
    "import.confirmed",
    "import.plan_confirmed",
    "retail_v2.import.confirmed",
)
