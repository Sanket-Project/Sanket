from __future__ import annotations

import csv
import io
import json
from datetime import date, timedelta
from types import SimpleNamespace

import httpx
import pytest

from app.core.calendar import WEEK
from app.services import decision_engine
from app.services import working_capital_audit as audit

FIRST = date(2025, 1, 6)
ORIGIN = FIRST + 44 * WEEK
FIELDS = (
    "sku_id", "week", "units_sold", "baseline_order_units", "opening_stock_units", "lead_time_days",
    "unit_cost", "currency", "moq", "shelf_life_days", "lead_time_std_days", "stockout_cost_per_unit", "in_stock_frac",
)


def _rows(sku="A", currency="INR", unit_cost=100):
    return [{
        "sku_id": sku, "week": FIRST + index * WEEK,
        "units_sold": {44: 2, 45: 4}.get(index, 0),
        "baseline_order_units": (10 if index == 44 else 0) if index >= 44 else "",
        "opening_stock_units": 2 if index == 44 else "",
        "lead_time_days": 7 if index == 0 else "",
        "unit_cost": unit_cost if index == 0 else "", "currency": currency if index == 0 else "",
        "stockout_cost_per_unit": 3 if index == 0 else "", "in_stock_frac": "0.25" if index == 44 else "",
    } for index in range(52)]


def _csv(rows):
    stream = io.StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=FIELDS)
    writer.writeheader()
    writer.writerows(rows)
    return stream.getvalue().encode("utf-8-sig")


def _forecasts(request):
    return {"model": "chronos2", "forecasts": [{
        "origin": origin, "sku_id": sku_id, "forecast_date": (date.fromisoformat(origin) + offset * WEEK).isoformat(),
        "p10": 1, "p50": 2, "p90": 4,
    } for origin in request["origins"] for sku_id in sorted({row["sku_id"] for row in request["history"]})
        for offset in range(request["horizon_weeks"])]}


def test_csv_window_and_forecast_request_preserve_recorded_sales():
    parsed = audit.parse_csv(_csv(_rows()))
    payload = audit.forecast_payload(parsed, "tenant")

    assert parsed.origins == tuple(ORIGIN + offset * WEEK for offset in range(8))
    assert payload["tenant_id"] == "tenant"
    assert len(payload["history"]) == 51
    assert max(row["week"] for row in payload["history"]) < payload["origins"][-1]
    row = next(row for row in payload["history"] if row["week"] == ORIGIN.isoformat())
    assert row == {"sku_id": "A", "week": ORIGIN.isoformat(), "units_sold": 2.0, "in_stock_frac": .25}


@pytest.mark.parametrize(("mutate", "error"), [
    (lambda rows: rows + rows[:1], "Duplicate SKU-week"),
    (lambda rows: [{**row, "week": row["week"] + timedelta(days=1)} for row in rows], "Monday"),
    (lambda rows: rows[:12] + rows[13:] + [{**rows[-1], "week": rows[-1]["week"] + WEEK}], "consecutive"),
    (lambda rows: [{**row, "opening_stock_units": ""} for row in rows], "opening_stock_units"),
    (lambda rows: [{**row, "baseline_order_units": ""} for row in rows], "baseline_order_units"),
    (lambda rows: rows[:1] + [{**rows[1], "currency": "USD"}] + rows[2:], "currency must be consistent"),
    (lambda rows: [{**rows[0], "units_sold": "NaN"}] + rows[1:], "units_sold must be"),
])
def test_csv_rejects_missing_ambiguous_or_invalid_evidence(mutate, error):
    with pytest.raises(audit.AuditInputError, match=error):
        audit.parse_csv(_csv(mutate(_rows())))


def test_replay_uses_matched_opening_stock_and_scheduled_orders(monkeypatch):
    parsed = audit.parse_csv(_csv(_rows()))
    data = _forecasts(audit.forecast_payload(parsed, "tenant"))
    inventory_seen = []

    def plan(*, sku, band, policy):
        inventory_seen.append((sku.on_hand_units, sku.inbound_units))
        assert band.p50[0] == 2
        assert policy.review_period_days == 7
        qty = 2 if len(inventory_seen) == 1 else 0
        return SimpleNamespace(suggested_po_units=qty, warnings=())

    monkeypatch.setattr(decision_engine, "plan_inventory", plan, raising=False)
    result = audit.run_audit(parsed, data)

    assert inventory_seen[:3] == [(2, 0), (2, 0), (0, 0)]
    assert result["baseline"] == {"unmet_units": 0, "stockout_weeks": 0, "fill_rate_pct": 100}
    assert result["sanket"]["unmet_units"] == 2
    assert result["sanket"]["fill_rate_pct"] == pytest.approx(66.67)
    assert result["savings"]["stockout_weeks_avoided"] == -1
    assert result["savings"]["fill_rate_delta_pct"] == pytest.approx(-33.33)
    currency = result["currencies"][0]
    assert currency["savings"]["working_capital_released"] == 525
    assert currency["savings"]["holding_cost_saved"] == pytest.approx(20.14)
    assert currency["savings"]["stockout_cost_saved"] == -6


def test_missing_economics_withhold_only_affected_currency_and_units_still_report(monkeypatch):
    parsed = audit.parse_csv(_csv([*_rows(), *_rows("B", "USD", "")]))
    data = _forecasts(audit.forecast_payload(parsed, "tenant"))
    monkeypatch.setattr(decision_engine, "plan_inventory", lambda **_: SimpleNamespace(suggested_po_units=0, warnings=()), raising=False)
    result = audit.run_audit(parsed, data)

    inr, usd = result["currencies"]
    assert inr["currency"] == "INR"
    assert usd["currency"] == "USD"
    assert inr["savings"]["working_capital_released"] == 525
    assert usd["savings"]["working_capital_released"] is None
    assert usd["missing_unit_cost_skus"] == 1
    assert result["sanket"]["unmet_units"] == 8


@pytest.mark.parametrize("mutate", [lambda rows: rows[:-1], lambda rows: rows + rows[:1],
                                   lambda rows: [{**rows[0], "p90": 0.5}, *rows[1:]]])
def test_unpaired_or_invalid_prediction_rows_are_unavailable(mutate):
    parsed = audit.parse_csv(_csv(_rows()))
    data = _forecasts(audit.forecast_payload(parsed, "tenant"))
    data["forecasts"] = mutate(data["forecasts"])
    with pytest.raises(audit.AuditForecastError, match="Forecast service returned"):
        audit.run_audit(parsed, data)


def test_fractional_inventory_does_not_create_a_phantom_stockout(monkeypatch):
    rows = _rows()
    rows[44].update(units_sold=0.1, opening_stock_units=0.3, baseline_order_units=0)
    rows[45].update(units_sold=0.2)
    parsed = audit.parse_csv(_csv(rows))
    data = _forecasts(audit.forecast_payload(parsed, "tenant"))
    monkeypatch.setattr(decision_engine, "plan_inventory", lambda **_: SimpleNamespace(suggested_po_units=0, warnings=()))

    result = audit.run_audit(parsed, data)

    assert result["baseline"] == {"unmet_units": 0, "stockout_weeks": 0, "fill_rate_pct": 100}
    assert result["sanket"] == result["baseline"]


async def test_working_capital_audit_endpoint_is_scoped_and_fails_closed(client, signed_in_workspace, monkeypatch):
    tenant_id, headers = await signed_in_workspace()
    path = "/api/v1/roi/working-capital-audit"
    requests = []

    def forecast(request):
        assert request.url.path == "/forecast/audit"
        assert request.headers["authorization"].startswith("Bearer ")
        requests.append(json.loads(request.content))
        return httpx.Response(200, json=_forecasts(requests[-1]))

    async with httpx.AsyncClient(transport=httpx.MockTransport(forecast)) as ml_client:
        monkeypatch.setattr(client._transport.app.state, "http", ml_client)
        files = {"file": ("audit.csv", _csv(_rows()), "text/csv")}
        unauthorized = await client.post(path, files=files)
        assert unauthorized.status_code == 401
        invalid = await client.post(path, headers=headers, files={"file": ("audit.csv", b"not an audit", "text/csv")})
        assert invalid.status_code == 422
        response = await client.post(path, headers=headers, files=files)

    assert response.status_code == 200, response.text
    assert response.json()["provenance"] == "simulated"
    assert response.json()["first_week"] == ORIGIN.isoformat()
    assert len(requests) == 1
    assert requests[0]["tenant_id"] == str(tenant_id)


async def test_upload_stream_stops_at_limit_and_missing_ml_produces_no_report(client, signed_in_workspace, monkeypatch):
    _, headers = await signed_in_workspace()
    path = "/api/v1/roi/working-capital-audit"
    requests = []
    upload_consumed = False

    async def chunks():
        nonlocal upload_consumed
        yield b'--bound\r\nContent-Disposition: form-data; name="file"; filename="oversize.csv"\r\n\r\n'
        for _ in range(40):
            yield b"x" * 65536
        upload_consumed = True
        yield b"\r\n--bound--\r\n"

    def forecast(request):
        requests.append(request)
        return httpx.Response(200, json={"model": "chronos2", "forecasts": []})

    async with httpx.AsyncClient(transport=httpx.MockTransport(forecast)) as ml_client:
        monkeypatch.setattr(client._transport.app.state, "http", ml_client)
        oversized = await client.post(path, headers={**headers, "Content-Type": "multipart/form-data; boundary=bound"}, content=chunks())
        assert oversized.status_code == 413
        assert not upload_consumed
        assert not requests
        files = {"file": ("audit.csv", _csv(_rows()), "text/csv")}
        incomplete = await client.post(path, headers=headers, files=files)

    assert len(requests) == 1
    assert incomplete.status_code == 503
