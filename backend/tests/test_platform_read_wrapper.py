"""Only platform_read touches the platform engine, read-only, with a verified principal (spec §5.4)."""

from __future__ import annotations

import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.core import platform_authz
from app.services.admin import platform_read
from tests.platform_fixtures import operator_tenant, platform_db  # noqa: F401


def _principal() -> platform_authz.PlatformPrincipal:
    return platform_authz.PlatformPrincipal(
        user_id=uuid.uuid4(), tenant_id=uuid.uuid4(), email="ops@sanket-ops.com", full_name="Ops",
        role="support", mfa_required=False, mfa_satisfied=True, issued_by=platform_authz._ISSUED,
    )


def _request(db, problems):
    return SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db=db, platform_read_problems=problems)))


async def test_a_principal_is_required(platform_db):
    with pytest.raises(TypeError):
        await platform_read.call(_request(platform_db, []), object(), "tenants")


async def test_parameters_must_match_the_function(platform_db):
    with pytest.raises(TypeError):
        await platform_read.call(_request(platform_db, []), _principal(), "search")


async def test_unavailable_when_startup_found_problems(platform_db):
    with pytest.raises(platform_read.PlatformReadUnavailable) as raised:
        await platform_read.call(
            _request(platform_db, ["PLATFORM_DATABASE_URL is not configured"]), _principal(), "tenants"
        )
    assert raised.value.status_code == 503
    assert raised.value.reason == "PLATFORM_DATABASE_URL is not configured"


async def test_reads_run_in_a_read_only_transaction(platform_db):
    rows = await platform_read.execute_read_only(
        platform_db.platform_engine, "SELECT current_setting('transaction_read_only') AS ro", {}
    )
    assert rows == [{"ro": "on"}]


async def test_call_returns_rows_and_observation_time(platform_db, make_tenant):
    platform_read.clear_cache()
    tenant_id = await make_tenant()
    result = await platform_read.call(_request(platform_db, []), _principal(), "tenants")
    assert any(row["tenant_id"] == tenant_id for row in result.rows)
    assert result.observed_at.tzinfo is not None


def test_no_other_module_touches_the_platform_engine_or_issues_principals():
    app_dir = Path(__file__).resolve().parents[1] / "app"
    engine_users, issuers = set(), set()
    for path in app_dir.rglob("*.py"):
        source = path.read_text(encoding="utf-8")
        relative = path.relative_to(app_dir).as_posix()
        if "platform_engine" in source:
            engine_users.add(relative)
        if "_ISSUED" in source:
            issuers.add(relative)
    assert engine_users == {"core/database.py", "services/admin/platform_read.py"}
    assert issuers == {"core/platform_authz.py"}
