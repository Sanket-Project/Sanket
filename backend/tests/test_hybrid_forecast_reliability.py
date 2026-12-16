"""Hybrid says why it failed, and labels how each SKU was forecast (2026-12-01).

On 1 Dec the ML service refused SANKET Dev Tenant's baseline with a 422 that
named the cause; Hybrid replaced it with "ml-api ... was unreachable", which
was false. Hybrid now also asks ML to cover SKUs with short or no history and
carries each SKU's basis to the UI. See
docs/superpowers/specs/2026-12-01-forecast-reliability-design.md.
"""
from __future__ import annotations

import json
import uuid
from datetime import date, timedelta

import httpx
import pytest
from sqlalchemy import text

from app.schemas.trends import HybridForecastRequest
from app.services import hybrid_forecast
from app.services.hybrid_forecast import MLBaselineUnavailableError, _fetch_ml_baseline

STALE = ("Your most recent complete week of sales is the week of 06 Apr 2026, 33 weeks before "
         "this forecast would start.")


async def _call(handler):
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        return await _fetch_ml_baseline(uuid.uuid4(), "fashion", 12, http_client=http)


async def test_the_baseline_request_asks_for_estimates_of_uncovered_skus():
    sent = {}

    def ml(request: httpx.Request) -> httpx.Response:
        sent.update(json.loads(request.content))
        return httpx.Response(200, json={"rows": []})

    await _call(ml)
    assert sent["estimate_missing"] is True
    assert sent["scenario_baseline"] is True


@pytest.mark.parametrize(("response", "reason"), [
    (httpx.Response(422, json={"detail": STALE}), STALE),
    (httpx.Response(409, json={"detail": "Another forecast for this tenant is running"}),
     "Another forecast for this tenant is running"),
    (httpx.Response(401, json={"detail": "bad token"}), "could not sign in to the forecast engine"),
    (httpx.Response(500, json={"detail": "internal forecast error"}), "forecast engine failed (HTTP 500)"),
])
async def test_the_ml_reason_is_kept_not_replaced_by_unreachable(response, reason):
    with pytest.raises(MLBaselineUnavailableError) as caught:
        await _call(lambda request: response)
    assert reason in str(caught.value)
    assert "unreachable" not in str(caught.value)


async def test_an_engine_that_is_down_is_reported_as_not_reachable():
    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    with pytest.raises(MLBaselineUnavailableError, match="not reachable"):
        await _call(down)


async def _three_skus(db, tenant):
    pid = uuid.uuid4()
    await db.execute(
        text("INSERT INTO products (id, tenant_id, industry, name, category, status) "
             "VALUES (:p, :t, 'fashion', 'Kurti', 'Kurtis', 'active')"),
        {"p": str(pid), "t": str(tenant)},
    )
    ids = [uuid.uuid4() for _ in range(3)]
    for i, sid in enumerate(ids):
        await db.execute(
            text("INSERT INTO skus (id, tenant_id, product_id, industry, sku_code) "
                 "VALUES (:s, :t, :p, 'fashion', :c)"),
            {"s": str(sid), "t": str(tenant), "p": str(pid), "c": f"K-{i}"},
        )
    return ids


async def test_a_refused_baseline_fails_the_run_with_the_ml_reason(db_session, app_role_db, make_tenant):
    tenant = await make_tenant()
    await _three_skus(db_session, tenant)
    await db_session.commit()

    async with httpx.AsyncClient(transport=httpx.MockTransport(
            lambda request: httpx.Response(422, json={"detail": STALE}))) as http:
        with pytest.raises(MLBaselineUnavailableError, match="33 weeks"):
            await hybrid_forecast.compute_hybrid_forecast(
                db=app_role_db, http_client=http, realtime=None, run_id=uuid.uuid4(),
                tenant_id=tenant, industry_code="fashion",
                body=HybridForecastRequest(horizon_weeks=2, include_alerts=False))


async def test_each_series_carries_its_basis_and_the_run_its_coverage(
        db_session, app_role_db, make_tenant, monkeypatch):
    tenant = await make_tenant()
    full, short, new = await _three_skus(db_session, tenant)
    await db_session.commit()
    start = date(2026, 11, 30)

    async def fake_baseline(tenant_id, industry, horizon_weeks, http_client=None):
        return {
            "source": "chronos_zero_shot", "calendar": "W-MON-UTC",
            "history_end": "2026-10-26", "first_forecast_week": start.isoformat(), "bridged_weeks": 5,
            "rows": [{"sku_id": str(s), "forecast_date": (start + timedelta(weeks=w)).isoformat(),
                      "p10": 1.0, "p50": 2.0, "p90": 3.0} for s in (full, short, new) for w in range(2)],
            "estimated": [
                {"sku_id": str(short), "basis": "short_history", "observations": 3},
                {"sku_id": str(new), "basis": "comparable_skus", "observations": 0,
                 "peer_scope": "product", "peer_count": 2},
            ],
        }

    monkeypatch.setattr(hybrid_forecast, "_fetch_ml_baseline", fake_baseline)
    result = await hybrid_forecast.compute_hybrid_forecast(
        db=app_role_db, http_client=None, realtime=None, run_id=uuid.uuid4(),
        tenant_id=tenant, industry_code="fashion",
        body=HybridForecastRequest(horizon_weeks=2, include_alerts=False))

    by_sku = {s.sku_id: s for s in result.out.series}
    assert by_sku[str(full)].basis == "history"
    assert by_sku[str(short)].basis == "short_history"
    assert (by_sku[str(new)].basis, by_sku[str(new)].peer_scope, by_sku[str(new)].peer_count) == (
        "comparable_skus", "product", 2)
    assert result.out.coverage == {"history": 1, "short_history": 1, "comparable_skus": 1}
    assert result.out.bridged_weeks == 5
    assert result.out.first_forecast_week == start
    assert result.out.history_end == date(2026, 10, 26)


@pytest.mark.parametrize("response", [
    httpx.Response(401, json={"detail": "bad token"}),
    httpx.Response(503, json={"detail": "chronos-forecasting is not installed. Run `pip install chronos-forecasting`."}),
])
async def test_operator_details_stay_in_the_log_not_in_the_users_message(response):
    """Review 2026-12-01: workspace users see this text; config names and
    install hints are for operators."""
    with pytest.raises(MLBaselineUnavailableError) as caught:
        await _call(lambda request: response)
    message = str(caught.value)
    assert "ML_SERVICE_TOKEN" not in message
    assert "pip install" not in message
    assert "forecast engine" in message


def test_an_unknown_basis_from_a_newer_ml_service_does_not_fail_the_run():
    from app.schemas.trends import HybridForecastSeriesOut
    s = HybridForecastSeriesOut(sku_id="a", ds=[], p10=[], p50=[], p90=[], baseline_p50=[], basis="analogue_v2")
    assert s.basis == "analogue_v2"
