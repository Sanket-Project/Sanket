"""Scenarios can be scoped to a category or styles (spec E-D3)."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text

import app.routers.hybrid_forecast as hybrid_router

pytestmark = pytest.mark.asyncio


async def _style(db, tenant, name, category, n):
    pid = uuid.uuid4()
    await db.execute(
        text("INSERT INTO products (id, tenant_id, industry, name, category) VALUES (:p, :t, 'fashion', :n, :c)"),
        {"p": pid, "t": tenant, "n": name, "c": category},
    )
    for i in range(n):
        await db.execute(
            text("INSERT INTO skus (id, tenant_id, product_id, industry, sku_code) VALUES (:s, :t, :p, 'fashion', :code)"),
            {"s": uuid.uuid4(), "t": tenant, "p": pid, "code": f"{name[:3].upper()}-{uuid.uuid4().hex[:6]}-{i}"},
        )
    return str(pid)


@pytest.fixture
def no_background_run(monkeypatch):
    async def _skip(**_kwargs):
        return None

    monkeypatch.setattr(hybrid_router, "execute_hybrid_run", _skip)


async def test_scopes_list_categories_and_styles(client, signed_in_workspace, db_session) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    await _style(db_session, tenant, "Anarkali", "Kurtas", 3)
    await _style(db_session, tenant, "Straight", "Kurtas", 2)
    await _style(db_session, tenant, "Palazzo", "Bottoms", 4)
    await db_session.commit()

    body = (await client.get("/api/v1/forecast/hybrid/scopes", headers=headers)).json()
    assert body["categories"] == [{"name": "Bottoms", "sku_count": 4}, {"name": "Kurtas", "sku_count": 5}]
    assert {s["name"]: s["sku_count"] for s in body["styles"]} == {"Anarkali": 3, "Straight": 2, "Palazzo": 4}


async def test_a_category_run_covers_exactly_its_skus(client, signed_in_workspace, db_session, no_background_run) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    await _style(db_session, tenant, "Anarkali", "Kurtas", 3)
    await _style(db_session, tenant, "Palazzo", "Bottoms", 4)
    await db_session.commit()

    r = await client.post("/api/v1/forecast/hybrid/runs", json={"category": "kurtas", "horizon_weeks": 12}, headers=headers)
    assert r.status_code == 202, r.text
    params = await db_session.scalar(
        text("SELECT request_params FROM hybrid_forecast_runs WHERE id = :r"), {"r": r.json()["run_id"]}
    )
    if isinstance(params, str):
        import json
        params = json.loads(params)
    assert len(params["sku_ids"]) == 3
    assert params["scope_label"] == "Kurtas · 3 SKUs"


async def test_styles_and_their_label(client, signed_in_workspace, db_session, no_background_run) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    a = await _style(db_session, tenant, "Anarkali", "Kurtas", 3)
    b = await _style(db_session, tenant, "Straight", "Kurtas", 2)
    await db_session.commit()
    r = await client.post("/api/v1/forecast/hybrid/runs", json={"product_ids": [a, b]}, headers=headers)
    assert r.status_code == 202, r.text
    params = await db_session.scalar(text("SELECT request_params->>'scope_label' FROM hybrid_forecast_runs WHERE id = :r"), {"r": r.json()["run_id"]})
    assert params == "2 styles · 5 SKUs"


async def test_an_empty_or_oversized_group_is_refused(client, signed_in_workspace, db_session, no_background_run) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    await _style(db_session, tenant, "Mega", "Sarees", 201)
    await db_session.commit()
    empty = await client.post("/api/v1/forecast/hybrid/runs", json={"category": "Jackets"}, headers=headers)
    big = await client.post("/api/v1/forecast/hybrid/runs", json={"category": "Sarees"}, headers=headers)
    assert (empty.status_code, empty.json()["detail"]) == (422, "No active SKUs in this group.")
    assert big.status_code == 422
    assert big.json()["detail"] == "This group has 201 SKUs; scenarios run up to 200 at a time. Pick a smaller group."


async def test_category_and_styles_together_and_tenant_isolation(client, signed_in_workspace, db_session, no_background_run) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    other_tenant, _ = await signed_in_workspace("fashion")
    a = await _style(db_session, tenant, "Anarkali", "Kurtas", 3)
    await _style(db_session, tenant, "Straight", "Kurtas", 2)
    foreign = await _style(db_session, other_tenant, "Foreign", "Kurtas", 2)
    # Inactive SKU in Kurtas must not appear in scopes or resolved runs.
    await db_session.execute(
        text("INSERT INTO skus (id, tenant_id, product_id, industry, sku_code, is_active) VALUES (:s, :t, :p, 'fashion', 'INACT-1', FALSE)"),
        {"s": uuid.uuid4(), "t": tenant, "p": uuid.UUID(a)},
    )
    await db_session.commit()

    scopes = (await client.get("/api/v1/forecast/hybrid/scopes", headers=headers)).json()
    assert scopes["categories"] == [{"name": "Kurtas", "sku_count": 5}]
    assert [s["name"] for s in scopes["styles"]] == ["Anarkali", "Straight"]

    both = await client.post(
        "/api/v1/forecast/hybrid/runs",
        json={"category": "Kurtas", "product_ids": [a], "scope_label": "Spoofed"},
        headers=headers,
    )
    assert both.status_code == 202, both.text
    label = await db_session.scalar(
        text("SELECT request_params->>'scope_label' FROM hybrid_forecast_runs WHERE id = :r"),
        {"r": both.json()["run_id"]},
    )
    assert label == "Kurtas · 1 style · 3 SKUs"

    cross = await client.post("/api/v1/forecast/hybrid/runs", json={"product_ids": [foreign]}, headers=headers)
    assert (cross.status_code, cross.json()["detail"]) == (422, "No active SKUs in this group.")


async def test_latest_run_reports_scope_and_defaults_to_all_products(client, signed_in_workspace, db_session) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    run_id = uuid.uuid4()
    await db_session.execute(
        text("""
            INSERT INTO hybrid_forecast_runs (id, tenant_id, industry, horizon_weeks, status, completed_at, request_params, result)
            VALUES (:id, :t, 'fashion', 12, 'completed', now(), CAST(:rp AS jsonb), CAST(:res AS jsonb))
        """),
        {
            "id": run_id,
            "t": tenant,
            "rp": '{"scope_label": "Kurtas · 3 SKUs"}',
            "res": '{"industry": "fashion", "horizon_weeks": 12, "series": []}',
        },
    )
    await db_session.commit()

    latest = (await client.get("/api/v1/forecast/hybrid/runs/latest", headers=headers)).json()["run"]
    assert latest["scope"] == "Kurtas · 3 SKUs"

    await db_session.execute(
        text("UPDATE hybrid_forecast_runs SET request_params = '{}'::jsonb WHERE id = :id"),
        {"id": run_id},
    )
    await db_session.commit()

    fallback = (await client.get("/api/v1/forecast/hybrid/runs/latest", headers=headers)).json()["run"]
    assert fallback["scope"] == "All products"
