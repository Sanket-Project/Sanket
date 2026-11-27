from datetime import UTC, datetime
from io import BytesIO

import openpyxl
from sqlalchemy import select
from test_buying_sheet_loader import seed

from app.models.tenant import Tenant


async def test_sheet_and_excel_endpoints(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    async with app_role_db.session(str(tenant)) as session:
        await seed(session, tenant, now=datetime.now(UTC))
    response = await client.get("/api/v1/buying-sheet", headers=headers)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["state"] == "ready"
    assert data["winning"][0]["totals"]["sold"] == 72
    assert data["settings"] == {"winning_count": 35, "moderate_count": 100}
    summary = data["summary"]
    assert summary["units_to_make"] == sum(
        colour["totals"]["to_order"] for colour in data["winning"][0]["colours"]
    )
    assert (summary["cost"], summary["cost_reason"]) == (None, "missing_cost")
    response = await client.get("/api/v1/export/buying-sheet.xlsx", headers=headers)
    assert response.status_code == 200
    assert "sanket_procurement_fashion_" in response.headers["content-disposition"]
    assert "_45d.xlsx" in response.headers["content-disposition"]
    assert openpyxl.load_workbook(BytesIO(response.content)).sheetnames == ["Procurement", "Notes"]
    response = await client.get("/api/v1/export/buying-sheet.csv?horizon=30", headers=headers)
    assert response.status_code == 200
    assert "_30d.csv" in response.headers["content-disposition"]
    assert response.content.decode("utf-8-sig").startswith("SKU,Article Name,Color")
    response = await client.get("/api/v1/export/buying-sheet.xlsx?horizon=50", headers=headers)
    assert response.status_code == 422
    _, other = await signed_in_workspace()
    response = await client.get("/api/v1/buying-sheet", headers=other)
    assert response.json()["state"] == "no_forecast"
    assert response.json()["summary"] is None
    response = await client.get("/api/v1/export/buying-sheet.xlsx", headers=other)
    assert response.status_code == 409


async def test_settings_preserve_other_settings_and_validate(
    client, signed_in_workspace, app_role_db
):
    tenant, headers = await signed_in_workspace()
    async with app_role_db.session(str(tenant)) as session:
        row = await session.get(Tenant, tenant)
        row.settings = {"other": 42, "buying_sheet": {"send": {"enabled": False}}}
    response = await client.put(
        "/api/v1/buying-sheet/settings",
        headers=headers,
        json={"winning_count": 5, "moderate_count": 10},
    )
    assert response.status_code == 200, response.text
    async with app_role_db.session(str(tenant)) as session:
        row = await session.get(Tenant, tenant)
        assert row.settings["other"] == 42
        assert row.settings["buying_sheet"]["send"] == {"enabled": False}
    for bad in (-1, 0, True, 1.5):
        response = await client.put(
            "/api/v1/buying-sheet/settings",
            headers=headers,
            json={"winning_count": bad, "moderate_count": 10},
        )
        assert response.status_code == 422


async def test_settings_reject_non_admin(client, signed_in_workspace, db_session):
    from test_rbac import _get_token, _seed_user

    from app.models.enums import UserRole

    tenant, _ = await signed_in_workspace()
    await _seed_user(
        db_session, tenant, f"viewer-{tenant}@test.com", "TestPass123!", UserRole.viewer
    )
    await db_session.commit()
    slug = await db_session.scalar(select(Tenant.slug).where(Tenant.id == tenant))
    token = await _get_token(client, f"viewer-{tenant}@test.com", "TestPass123!", slug)
    response = await client.put(
        "/api/v1/buying-sheet/settings",
        headers={"Authorization": f"Bearer {token}"},
        json={"winning_count": 5, "moderate_count": 10},
    )
    assert response.status_code == 403, response.text


async def test_anonymous_sheet_is_rejected(client):
    response = await client.get("/api/v1/buying-sheet")
    assert response.status_code == 401
