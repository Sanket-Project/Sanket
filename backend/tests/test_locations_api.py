"""The location network is readable by members and editable by admins."""
from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text


async def _location(db, tenant, code):
    lid = uuid.uuid4()
    await db.execute(text(
        "INSERT INTO locations (id, tenant_id, code, name) VALUES (:i, :t, :c, :c)"
    ), {"i": str(lid), "t": str(tenant), "c": code})
    return str(lid)


async def test_get_registers_sales_locations(client, signed_in_workspace, db_session):
    tenant, headers = await signed_in_workspace()
    pid, sid = uuid.uuid4(), uuid.uuid4()
    await db_session.execute(text(
        "INSERT INTO products (id, tenant_id, industry, name, category, status) "
        "VALUES (:p, :t, 'fashion', 'K', 'Kurtis', 'active')"
    ), {"p": str(pid), "t": str(tenant)})
    await db_session.execute(text(
        "INSERT INTO skus (id, tenant_id, product_id, industry, sku_code) "
        "VALUES (:s, :t, :p, 'fashion', 'K-M')"
    ), {"s": str(sid), "t": str(tenant), "p": str(pid)})
    await db_session.execute(text(
        "INSERT INTO historical_sales (tenant_id, sku_id, industry, sale_time, channel, "
        "units_sold, location) VALUES (:t, :s, 'fashion', now(), 'store', 1, 'Alwal')"
    ), {"t": str(tenant), "s": str(sid)})
    await db_session.commit()
    response = await client.get('/api/v1/locations', headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert [(l['code'], l['kind']) for l in body['locations']] == [('alwal', 'unconfirmed')]
    assert body['network']['allocation_ready'] is False
    assert body['locations'][0]['last_sale_at'] is not None
    assert body['locations'][0]['last_stock_at'] is None


async def test_admin_can_confirm_network(client, signed_in_workspace, db_session):
    tenant, headers = await signed_in_workspace()
    dc = await _location(db_session, tenant, 'dc')
    store = await _location(db_session, tenant, 'alwal')
    await db_session.commit()
    response = await client.patch(f'/api/v1/locations/{dc}', headers=headers,
                                  json={'kind': 'warehouse'})
    assert response.status_code == 200, response.text
    response = await client.patch(f'/api/v1/locations/{store}', headers=headers,
        json={'kind': 'store', 'parent_location_id': dc, 'lead_time_days_from_parent': 3})
    assert response.status_code == 200, response.text
    response = await client.get('/api/v1/locations', headers=headers)
    assert response.json()['network']['allocation_ready'] is True


async def test_parent_must_be_warehouse(client, signed_in_workspace, db_session):
    tenant, headers = await signed_in_workspace()
    a = await _location(db_session, tenant, 'a')
    b = await _location(db_session, tenant, 'b')
    await db_session.execute(text("UPDATE locations SET kind = 'store' WHERE tenant_id = :t"),
                              {'t': str(tenant)})
    await db_session.commit()
    response = await client.patch(f'/api/v1/locations/{a}', headers=headers,
                                  json={'parent_location_id': b})
    assert response.status_code == 422, response.text
    assert response.json()['detail'] == 'Parent must be a warehouse of this workspace'


async def test_analyst_cannot_patch(client, signed_in_workspace, db_session):
    from app.config import get_settings
    from app.core.security import hash_password

    tenant, _ = await signed_in_workspace()
    loc = await _location(db_session, tenant, 'a')
    email = f'analyst-{tenant.hex}@test.com'
    await db_session.execute(text(
        "INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, "
        "active_industry, is_active) VALUES (:i, :t, :e, :h, 'Analyst', 'analyst', 'fashion', TRUE)"
    ), {'i': str(uuid.uuid4()), 't': str(tenant), 'e': email,
        'h': hash_password('GoodPass123!', get_settings())})
    slug = await db_session.scalar(text('SELECT slug FROM tenants WHERE id = :t'), {'t': str(tenant)})
    await db_session.commit()
    login = await client.post('/api/v1/auth/dev-login', json={
        'email': email, 'password': 'GoodPass123!', 'tenant_slug': slug})
    assert login.status_code == 200, login.text
    response = await client.patch(f'/api/v1/locations/{loc}', json={'kind': 'warehouse'},
        headers={'Authorization': f"Bearer {login.json()['access_token']}"})
    assert response.status_code == 403, response.text


async def test_forecast_without_fresh_run_explains_gap(client, signed_in_workspace):
    from app.services.planning_inputs import FORECAST_MAX_AGE_DAYS
    _, headers = await signed_in_workspace()
    response = await client.get(f'/api/v1/locations/forecast?sku_id={uuid.uuid4()}', headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()['locations'] == []
    assert response.json()['reason'] == f'No forecast from the last {FORECAST_MAX_AGE_DAYS} days'


@pytest.mark.parametrize('forecast_path', ['manual_split', 'ml_proxy'])
async def test_location_forecast_p50_reconciles(client, signed_in_workspace, db_session, monkeypatch, forecast_path):
    from datetime import UTC, datetime, timedelta

    from app.core.calendar import current_week_start, week_start_instant
    from app.services.location_forecast import split_run_by_location

    tenant, headers = await signed_in_workspace()
    pid, sku, run = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    now = datetime.now(UTC)
    week = current_week_start(now)
    await db_session.execute(text("INSERT INTO products (id, tenant_id, industry, name, category, status) "
        "VALUES (:p, :t, 'fashion', 'K', 'Kurtis', 'active')"), {'p': str(pid), 't': str(tenant)})
    await db_session.execute(text("INSERT INTO skus (id, tenant_id, product_id, industry, sku_code) "
        "VALUES (:s, :t, :p, 'fashion', 'K-M')"), {'s': str(sku), 't': str(tenant), 'p': str(pid)})
    await db_session.execute(text("INSERT INTO forecast_runs (id, tenant_id, industry, model_stack, "
        "horizon_weeks, granularity, status, completed_at, metrics) VALUES (:r, :t, 'fashion', "
        "ARRAY['test'], 4, 'weekly', 'completed', :n, '{}'::jsonb)"),
        {'r': str(run), 't': str(tenant), 'n': now})
    await db_session.execute(text("INSERT INTO forecast_results (tenant_id, run_id, sku_id, forecast_date, "
        "p10, p50, p90, model_name) VALUES (:t, :r, :s, :w, 20, 40, 60, 'test')"),
        {'t': str(tenant), 'r': str(run), 's': str(sku), 'w': week})
    for i in range(1, 13):
        for loc, units in [('Boduppal', 30), ('Alwal', 10)]:
            await db_session.execute(text("INSERT INTO historical_sales (tenant_id, sku_id, industry, "
                "sale_time, channel, units_sold, location) VALUES (:t, :s, 'fashion', :w, 'store', :u, :l)"),
                {'t': str(tenant), 's': str(sku), 'w': week_start_instant(week - timedelta(weeks=i)), 'u': units, 'l': loc})
    await db_session.commit()
    if forecast_path == 'manual_split':
        await split_run_by_location(db_session, tenant_id=tenant, industry='fashion', run_id=run, now=now)
        await db_session.commit()
    else:
        import httpx

        from app.routers import forecasts
        async def fake_ml(*args, **kwargs):
            return httpx.Response(200, json={'run_id': str(run), 'rows': []},
                                  request=httpx.Request('POST', 'http://ml/forecast'))
        monkeypatch.setattr(forecasts, '_post_to_ml', fake_ml)
        generated = await client.post('/api/v1/forecasts/generate', headers=headers, json={'horizon': 4})
        assert generated.status_code == 200, generated.text
    response = await client.get(f'/api/v1/locations/forecast?sku_id={sku}', headers=headers)
    assert response.status_code == 200, response.text
    rows = response.json()['locations']
    assert len(rows) == 2
    assert sum(r['p50'][0] for r in rows) == 40


async def _saved_location_run(db, tenant, *, value=10, age_days=0, mode="zero_shot",
                              industry="fashion", status="completed"):
    import json
    from datetime import UTC, datetime, timedelta

    from app.core.calendar import current_week_start

    pid, sku, run, loc = (uuid.uuid4() for _ in range(4))
    now = datetime.now(UTC)
    forecast_date = current_week_start(now - timedelta(days=age_days))
    await db.execute(text("INSERT INTO products (id, tenant_id, industry, name, category, status) "
        "VALUES (:p, :t, CAST(:i AS industry_code), 'K', 'Kurtis', 'active')"),
        {"p": str(pid), "t": str(tenant), "i": industry})
    await db.execute(text("INSERT INTO skus (id, tenant_id, product_id, industry, sku_code) "
        "VALUES (:s, :t, :p, CAST(:i AS industry_code), :code)"),
        {"s": str(sku), "t": str(tenant), "p": str(pid), "i": industry, "code": f"SKU-{sku}"})
    await db.execute(text("INSERT INTO forecast_runs (id, tenant_id, industry, model_stack, "
        "horizon_weeks, granularity, status, completed_at, metrics) VALUES (:r, :t, "
        "CAST(:i AS industry_code), ARRAY['test'], 4, 'weekly', :status, :n, CAST(:m AS jsonb))"),
        {"r": str(run), "t": str(tenant), "i": industry, "status": status,
         "n": now - timedelta(days=age_days), "m": json.dumps({"mode": mode})})
    await db.execute(text("INSERT INTO locations (id, tenant_id, code, name) VALUES (:l, :t, :c, 'Store')"),
        {"l": str(loc), "t": str(tenant), "c": f"store-{loc}"})
    await db.execute(text("INSERT INTO location_forecast_results (tenant_id, run_id, sku_id, "
        "location_id, forecast_date, p10, p50, p90, share, share_basis, method) "
        "VALUES (:t, :r, :s, :l, :d, :v, :v, :v, 1, 'sku_history', 'share_split_v1')"),
        {"t": str(tenant), "r": str(run), "s": str(sku), "l": str(loc),
         "d": forecast_date, "v": value})
    return run, sku, forecast_date


async def test_location_forecast_pins_saved_run_and_retains_its_actual_dates(
    client, signed_in_workspace, db_session,
):
    tenant, headers = await signed_in_workspace()
    run, sku, forecast_date = await _saved_location_run(db_session, tenant, value=17, age_days=60)
    await _saved_location_run(db_session, tenant, value=99)
    await db_session.commit()
    response = await client.get('/api/v1/locations/forecast', headers=headers,
                                params={"sku_id": str(sku), "run_id": str(run)})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["run_id"] == str(run)
    assert body["locations"][0]["p50"] == [17]
    assert body["locations"][0]["forecast_dates"] == [forecast_date.isoformat()]


@pytest.mark.parametrize("invalid_kind", ["foreign_tenant", "foreign_industry", "backtest", "pending", "missing"])
async def test_location_forecast_rejects_invalid_pinned_run(
    client, signed_in_workspace, db_session, invalid_kind,
):
    tenant, headers = await signed_in_workspace()
    kwargs = {}
    if invalid_kind == "foreign_tenant":
        tenant, _ = await signed_in_workspace()
    elif invalid_kind == "foreign_industry":
        kwargs["industry"] = "pharma"
    elif invalid_kind == "backtest":
        kwargs["mode"] = "backtest"
    elif invalid_kind == "pending":
        kwargs["status"] = "pending"
    run, sku, _ = await _saved_location_run(db_session, tenant, **kwargs)
    await db_session.commit()
    if invalid_kind == "missing":
        run = uuid.uuid4()
    response = await client.get('/api/v1/locations/forecast', headers=headers,
                                params={"sku_id": str(sku), "run_id": str(run)})
    assert response.status_code == 404, response.text


async def test_location_bands_limits_selected_sku_in_sql(
    db_session, app_role_db, make_tenant, monkeypatch,
):
    from datetime import UTC, datetime

    from app.services.location_forecast import location_bands

    tenant = await make_tenant()
    run, sku, _ = await _saved_location_run(db_session, tenant)
    await db_session.commit()
    statements = []
    async with app_role_db.session(str(tenant)) as session:
        original_execute = session.execute

        async def capture(statement, *args, **kwargs):
            statements.append(str(statement))
            return await original_execute(statement, *args, **kwargs)

        monkeypatch.setattr(session, "execute", capture)
        bands = await location_bands(session, tenant, run, datetime.now(UTC), sku_id=sku)
    assert len(bands) == 1
    assert all(sid == sku for sid, _ in bands)
    assert "location_forecast_results.sku_id =" in statements[-1]
