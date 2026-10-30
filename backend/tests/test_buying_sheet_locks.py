from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import func, select
from test_buying_sheet_loader import seed

from app.models.production_lock import ProductionLock
from app.models.tenant import Tenant
from app.services.buying_sheet_locks import LockTargetMissingError, release_lock


async def ready(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    async with app_role_db.session(str(tenant)) as session:
        await seed(session, tenant, now=datetime.now(UTC))
    sheet = (await client.get("/api/v1/buying-sheet", headers=headers)).json()
    style = sheet["winning"][0]
    return tenant, headers, style["product_id"], style["colours"][0]["colour"]


def body(pid, colour, **extra):
    return {
        "items": [{"product_id": pid, "colour": colour}],
        "horizon": 45,
        "expected_on": (date.today() + timedelta(days=20)).isoformat(),
        **extra,
    }


async def test_lock_moves_colour_and_server_computes_quantities(
    client, signed_in_workspace, app_role_db
):
    _, headers, pid, colour = await ready(client, signed_in_workspace, app_role_db)
    response = await client.post(
        "/api/v1/buying-sheet/locks", headers=headers, json=body(pid, colour, quantities={"M": 1})
    )
    assert response.status_code == 422
    response = await client.post(
        "/api/v1/buying-sheet/locks", headers=headers, json=body(pid, colour)
    )
    assert response.status_code == 201, response.text
    assert response.json()[0]["quantities"] == {"M": 54}
    sheet = (await client.get("/api/v1/buying-sheet", headers=headers)).json()
    assert sheet["in_production"][0]["colour"] == colour
    assert sheet["in_production"][0]["locked_by"]
    shown = [c["colour"] for s in sheet["winning"] + sheet["moderate"] for c in s["colours"]]
    assert colour not in shown


async def test_double_lock_is_all_or_nothing(client, signed_in_workspace, app_role_db):
    _, headers, pid, colour = await ready(client, signed_in_workspace, app_role_db)
    await client.post("/api/v1/buying-sheet/locks", headers=headers, json=body(pid, colour))
    sheet = (await client.get("/api/v1/buying-sheet", headers=headers)).json()
    other = next(c["colour"] for s in sheet["winning"] + sheet["moderate"] for c in s["colours"])
    payload = body(pid, other)
    payload["items"].append({"product_id": pid, "colour": colour})
    response = await client.post("/api/v1/buying-sheet/locks", headers=headers, json=payload)
    assert response.status_code == 409
    sheet = (await client.get("/api/v1/buying-sheet", headers=headers)).json()
    assert len(sheet["in_production"]) == 1


async def test_release_then_second_release_409(client, signed_in_workspace, app_role_db):
    _, headers, pid, colour = await ready(client, signed_in_workspace, app_role_db)
    created = await client.post(
        "/api/v1/buying-sheet/locks", headers=headers, json=body(pid, colour)
    )
    url = f"/api/v1/buying-sheet/locks/{created.json()[0]['id']}/release"
    response = await client.post(url, headers=headers, json={"reason": "received"})
    assert response.status_code == 200, response.text
    assert (await client.post(url, headers=headers, json={"reason": "unlocked"})).status_code == 409
    sheet = (await client.get("/api/v1/buying-sheet", headers=headers)).json()
    assert not sheet["in_production"]


async def test_other_tenant_cannot_release(client, signed_in_workspace, app_role_db):
    _, headers, pid, colour = await ready(client, signed_in_workspace, app_role_db)
    created = await client.post(
        "/api/v1/buying-sheet/locks", headers=headers, json=body(pid, colour)
    )
    _, other = await signed_in_workspace()
    url = f"/api/v1/buying-sheet/locks/{created.json()[0]['id']}/release"
    assert (await client.post(url, headers=other, json={"reason": "unlocked"})).status_code == 404


async def test_rls_hides_a_lock_from_the_app_role(
    client, signed_in_workspace, app_role_db, make_tenant
):
    tenant, headers, pid, colour = await ready(client, signed_in_workspace, app_role_db)
    created = await client.post(
        "/api/v1/buying-sheet/locks", headers=headers, json=body(pid, colour)
    )
    lock_id = UUID(created.json()[0]["id"])
    other = await make_tenant()
    async with app_role_db.session(str(other)) as session:
        assert await session.scalar(select(func.count()).select_from(ProductionLock)) == 0
        with pytest.raises(LockTargetMissingError):
            await release_lock(
                session,
                tenant_id=other,
                lock_id=lock_id,
                reason="unlocked",
                user_id=uuid4(),
                now=datetime.now(UTC),
            )
    async with app_role_db.session(str(tenant)) as session:
        assert await session.scalar(select(func.count()).select_from(ProductionLock)) == 1


async def test_unknown_target_past_date_and_bad_horizon(client, signed_in_workspace, app_role_db):
    _, headers, pid, colour = await ready(client, signed_in_workspace, app_role_db)
    bad = body(pid, colour, expected_on="2020-01-01")
    response = await client.post("/api/v1/buying-sheet/locks", headers=headers, json=bad)
    assert response.status_code == 422
    missing = await client.post(
        "/api/v1/buying-sheet/locks", headers=headers, json=body(pid, "Nope")
    )
    assert missing.status_code == 404
    assert (await client.get("/api/v1/buying-sheet?horizon=50", headers=headers)).status_code == 422


async def test_viewer_cannot_lock(client, signed_in_workspace, app_role_db, db_session):
    from test_rbac import _get_token, _seed_user

    from app.models.enums import UserRole

    tenant, _, pid, colour = await ready(client, signed_in_workspace, app_role_db)
    await _seed_user(
        db_session, tenant, f"viewer-{tenant}@test.com", "TestPass123!", UserRole.viewer
    )
    await db_session.commit()
    slug = await db_session.scalar(select(Tenant.slug).where(Tenant.id == tenant))
    token = await _get_token(client, f"viewer-{tenant}@test.com", "TestPass123!", slug)
    response = await client.post(
        "/api/v1/buying-sheet/locks",
        headers={"Authorization": f"Bearer {token}"},
        json=body(pid, colour),
    )
    assert response.status_code == 403, response.text


async def test_conflict_names_the_article(client, signed_in_workspace, app_role_db):
    _, headers, pid, colour = await ready(client, signed_in_workspace, app_role_db)
    await client.post("/api/v1/buying-sheet/locks", headers=headers, json=body(pid, colour))
    response = await client.post(
        "/api/v1/buying-sheet/locks", headers=headers, json=body(pid, colour)
    )
    assert response.status_code == 409
    assert "Synthetic style" in response.json()["detail"]
