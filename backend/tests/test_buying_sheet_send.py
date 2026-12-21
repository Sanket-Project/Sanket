import asyncio
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from sqlalchemy import select

from app.models.tenant import Tenant, User


@pytest.fixture
async def sending(signed_in_workspace, app_role_db, monkeypatch):
    from app.workers import buying_sheet_send as worker

    tenant, headers = await signed_in_workspace()
    async with app_role_db.session(str(tenant)) as session:
        user = await session.scalar(select(User).where(User.tenant_id == tenant))
        uid, email = user.id, user.email
        row = await session.get(Tenant, tenant)
        row.settings = {"buying_sheet": {"winning_count": 7, "send": {
            "enabled": True, "recipients": ["one@example.test", "two@example.test"],
            "send_hour": 8, "timezone": "Asia/Kolkata", "configured_by": str(uid),
        }}}
    monkeypatch.setattr(app_role_db, "worker_tenant_ids", AsyncMock(return_value=[tenant]))
    monkeypatch.setattr(worker, "_now", lambda: datetime(2026, 10, 30, 3, tzinfo=UTC))
    build = AsyncMock(return_value=SimpleNamespace(state="ready", reason=None))
    render = Mock(return_value=b"xlsx")
    delivery = AsyncMock(return_value={"state": "sent"})
    monkeypatch.setattr(worker, "current_sheet", build)
    monkeypatch.setattr(worker, "render_procurement_xlsx", render)
    monkeypatch.setattr(worker, "deliver_email", delivery)
    return SimpleNamespace(worker=worker, db=app_role_db, tenant=tenant, headers=headers,
                           uid=uid, email=email, build=build, render=render, delivery=delivery)


async def config(s):
    async with s.db.session(str(s.tenant)) as session:
        return (await session.get(Tenant, s.tenant)).settings["buying_sheet"]["send"]


async def test_once_per_local_day_and_build_once(sending):
    s = sending
    results = await asyncio.gather(s.worker.tick(s.db, SimpleNamespace()), s.worker.tick(s.db, SimpleNamespace()))
    assert sum(results) == 2
    await s.worker.tick(s.db, SimpleNamespace())
    s.build.assert_awaited_once_with(s.db, s.tenant, "fashion")
    s.render.assert_called_once()
    assert s.delivery.await_count == 2
    assert (await config(s))["last_sent_on"] == "2026-10-30"
    for call in s.delivery.call_args_list:
        assert call.args[3].startswith("buying-sheet:2026-10-30:")
        assert call.kwargs["attachment"] == b"xlsx"
        assert call.kwargs["attachment_name"] == "sanket_procurement_fashion_2026-10-30_45d.xlsx"


async def test_before_due_then_after_due_in_local_timezone(sending, monkeypatch):
    s = sending
    monkeypatch.setattr(s.worker, "_now", lambda: datetime(2026, 10, 30, 2, 29, tzinfo=UTC))
    assert await s.worker.tick(s.db, SimpleNamespace()) == 0
    s.build.assert_not_awaited()
    monkeypatch.setattr(s.worker, "_now", lambda: datetime(2026, 10, 30, 2, 30, tzinfo=UTC))
    assert await s.worker.tick(s.db, SimpleNamespace()) == 2
    monkeypatch.setattr(s.worker, "_now", lambda: datetime(2026, 10, 31, 3, tzinfo=UTC))
    assert await s.worker.tick(s.db, SimpleNamespace()) == 2


@pytest.mark.parametrize("result", ["unavailable", "failed", "ambiguous", RuntimeError("private address")])
async def test_partial_failure_does_not_stamp_or_retry(sending, result):
    s = sending
    s.delivery.side_effect = [result if isinstance(result, Exception) else {"state": result}, {"state": "sent"}]
    assert await s.worker.tick(s.db, SimpleNamespace()) == 1
    assert await s.worker.tick(s.db, SimpleNamespace()) == 0
    value = await config(s)
    assert value.get("last_sent_on") is None
    assert value["last_attempt_on"] == "2026-10-30"
    assert len(value["last_status"]["recipients"]) == 2
    assert s.delivery.await_count == 2


async def test_not_ready_sends_reason_without_attachment(sending):
    s = sending
    s.build.return_value = SimpleNamespace(state="no_forecast", reason="Build a forecast first.")
    await s.worker.tick(s.db, SimpleNamespace())
    s.render.assert_not_called()
    assert "Build a forecast first." in s.delivery.call_args.args[6]
    assert s.delivery.call_args.kwargs["attachment"] is None


async def test_removed_admin_sends_nothing(sending):
    s = sending
    async with s.db.session(str(s.tenant)) as session:
        (await session.get(User, s.uid)).is_active = False
    await s.worker.tick(s.db, SimpleNamespace())
    s.delivery.assert_not_awaited()
    assert (await config(s))["last_status"]["state"] == "unauthorized"


async def test_status_preserves_settings_changed_during_send(sending):
    s = sending
    async def deliver(*args, **kwargs):
        assert (await config(s))["last_status"] == "sending"
        async with s.db.session(str(s.tenant)) as session:
            row = await session.get(Tenant, s.tenant)
            row.settings = {"other": 42, "buying_sheet": {"winning_count": 9, "send": {
                **row.settings["buying_sheet"]["send"], "enabled": False, "send_hour": 12,
            }}}
        return {"state": "sent"}
    s.delivery.side_effect = deliver
    await s.worker.tick(s.db, SimpleNamespace())
    assert (await config(s))["enabled"] is False
    assert (await config(s))["send_hour"] == 12
    async with s.db.session(str(s.tenant)) as session:
        assert (await session.get(Tenant, s.tenant)).settings["buying_sheet"]["winning_count"] == 9


async def test_settings_validate_preserve_and_scope(sending, client, signed_in_workspace):
    s = sending
    payload = {"enabled": True, "recipients": ["buyer@example.test"], "send_hour": 9, "timezone": "Asia/Kolkata"}
    response = await client.put("/api/v1/buying-sheet/send", headers=s.headers, json=payload)
    assert response.status_code == 200, response.text
    assert response.json()["config"]["configured_by"] == str(s.uid)
    await client.put("/api/v1/buying-sheet/settings", headers=s.headers, json={"winning_count": 5, "moderate_count": 10})
    assert (await config(s))["recipients"] == payload["recipients"]
    for bad in ({"timezone": "Mars/Base"}, {"send_hour": 24}, {"recipients": ["bad"]},
                {"recipients": [f"{i}@example.test" for i in range(6)]}, {"last_attempt_on": "2026-10-30"}):
        response = await client.put("/api/v1/buying-sheet/send", headers=s.headers, json={**payload, **bad})
        assert response.status_code == 422, response.text
    other, headers = await signed_in_workspace()
    response = await client.get("/api/v1/buying-sheet/send", headers=headers)
    assert response.json()["config"]["recipients"] == []
    await client.put("/api/v1/buying-sheet/send", headers=headers, json={**payload, "enabled": False})
    assert (await config(s))["enabled"] is True
    async with s.db.session(str(other)) as session:
        assert await session.get(Tenant, s.tenant) is None


async def test_test_send_requires_confirmation_and_only_sends_to_caller(sending, client):
    s = sending
    for confirm in (False, "true", 1, None):
        response = await client.post("/api/v1/buying-sheet/send/test", headers=s.headers, json={"confirm": confirm})
        assert response.status_code in (400, 422), response.text
    s.delivery.assert_not_awaited()
    response = await client.post("/api/v1/buying-sheet/send/test", headers=s.headers, json={"confirm": True})
    assert response.status_code == 200, response.text
    assert response.json()["state"] == "sent"
    assert s.delivery.call_args.args[4] == s.email
    assert s.delivery.call_args.args[3].startswith("buying-sheet-test:")
    assert (await config(s)).get("last_attempt_on") is None


async def test_all_routes_reject_non_admin(sending, client, db_session):
    from test_rbac import _get_token, _seed_user

    from app.models.enums import UserRole
    s = sending
    email = f"viewer-{s.tenant}@test.com"
    await _seed_user(db_session, s.tenant, email, "TestPass123!", UserRole.viewer)
    await db_session.commit()
    slug = await db_session.scalar(select(Tenant.slug).where(Tenant.id == s.tenant))
    token = await _get_token(client, email, "TestPass123!", slug)
    headers = {"Authorization": f"Bearer {token}"}
    for method, suffix, body in (("GET", "", None), ("PUT", "", {}), ("POST", "/test", {"confirm": True})):
        response = await client.request(method, "/api/v1/buying-sheet/send" + suffix, headers=headers, json=body)
        assert response.status_code == 403, response.text


async def test_test_send_reports_render_failure_honestly(sending, client):
    s = sending
    s.render.side_effect = ValueError("Buying sheet exceeds Excel limits")
    response = await client.post("/api/v1/buying-sheet/send/test", headers=s.headers, json={"confirm": True})
    assert response.status_code == 503, response.text
    s.delivery.assert_not_awaited()


async def test_build_failure_is_recorded_without_retry_and_other_tenant_continues(sending, signed_in_workspace):
    s = sending
    other, _ = await signed_in_workspace()
    async with s.db.session(str(other)) as session:
        user = await session.scalar(select(User).where(User.tenant_id == other))
        (await session.get(Tenant, other)).settings = {"buying_sheet": {"send": {
            **(await config(s)), "configured_by": str(user.id),
        }}}
    s.db.worker_tenant_ids.return_value = [s.tenant, other]
    s.build.side_effect = [RuntimeError("build failed"), SimpleNamespace(state="ready", reason=None)]
    assert await s.worker.tick(s.db, SimpleNamespace()) == 2
    assert await s.worker.tick(s.db, SimpleNamespace()) == 0
    assert (await config(s))["last_status"]["state"] == "failed"
    assert s.build.await_count == 2


async def test_save_preserves_status_and_ranking(sending, client):
    s = sending
    await s.worker.tick(s.db, SimpleNamespace())
    before = await config(s)
    response = await client.put("/api/v1/buying-sheet/send", headers=s.headers, json={"enabled": False})
    assert response.status_code == 200, response.text
    after = await config(s)
    for key in ("last_attempt_on", "last_sent_on", "last_status"):
        assert after[key] == before[key]
    async with s.db.session(str(s.tenant)) as session:
        assert (await session.get(Tenant, s.tenant)).settings["buying_sheet"]["winning_count"] == 7
