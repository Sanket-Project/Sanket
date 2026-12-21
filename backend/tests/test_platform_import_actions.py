"""Every import audit action counts toward a customer's last import (spec §5.4, M2 decision 1)."""

from __future__ import annotations

import importlib.util
import re
from pathlib import Path
from types import ModuleType

from sqlalchemy import text

from app.core.import_actions import IMPORT_ACTIONS
from app.services.admin import platform_read
from tests.platform_fixtures import platform_db, seed_customer  # noqa: F401

_ACTION = re.compile(r'action\s*=\s*"([a-z0-9_.]*import[a-z0-9_.]*|integration\.upload)"')
_VERSIONS = Path(__file__).resolve().parents[1] / "alembic" / "versions"
# Audit actions that mention imports but load no data. A new action must land in
# IMPORT_ACTIONS or here, so nobody adds an import that the console never counts.
_NOT_IMPORTS = frozenset({"import.format.updated"})


def _migration(revision: str) -> ModuleType:
    (path,) = _VERSIONS.glob(f"{revision}_*.py")
    spec = importlib.util.spec_from_file_location(f"_test_rev_{path.stem}", path)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_every_import_audit_action_is_counted():
    app_dir = Path(__file__).resolve().parents[1] / "app"
    found = {
        m for p in app_dir.rglob("*.py") for m in _ACTION.findall(p.read_text(encoding="utf-8"))
    }
    assert found - _NOT_IMPORTS <= set(IMPORT_ACTIONS)
    assert not _NOT_IMPORTS & set(IMPORT_ACTIONS)


async def test_retail_v2_imports_count(platform_db, seed_customer, db_session):
    seeded = await seed_customer()
    await db_session.execute(
        text(
            "INSERT INTO audit_log (tenant_id, action, entity_type, entity_id) "
            "VALUES (:t, 'retail_v2.import.confirmed', 'import', 'batch-1')"
        ),
        {"t": seeded.tenant_id},
    )
    await db_session.commit()
    engine = platform_db.platform_engine
    stats = await platform_read.execute_read_only(
        engine,
        "SELECT * FROM sanket_platform_tenant_stats() WHERE tenant_id = :t",
        {"t": seeded.tenant_id},
    )
    fn_def = await db_session.scalar(
        text("SELECT pg_get_functiondef('public.sanket_platform_tenant_stats()'::regprocedure)")
    )
    for action in IMPORT_ACTIONS:
        assert action in fn_def
    assert stats[0]["last_import_at"] is not None
    usage = await platform_read.execute_read_only(
        engine,
        "SELECT * FROM sanket_platform_usage() WHERE tenant_id = :t",
        {"t": seeded.tenant_id},
    )
    assert usage[0]["imports_30d"] == 1
