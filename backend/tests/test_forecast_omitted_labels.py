"""SKUs a saved forecast left out are named by their code, not their database id.

The Forecasts page lists "SKUs not forecast" with a reason. Omitted SKUs have no
forecast rows, so the label lookup (built from the forecast rows) never covered
them and the table showed raw UUIDs. Found in the forecast-first redesign, 16 Nov 2026.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime

from sqlalchemy import text

from tests.test_location_forecast_split import _forecast, _sku


async def test_omitted_skus_carry_their_code_in_both_views(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    forecast_sku = await _sku(db_session, tenant, "KUR-1")
    never_sold = await _sku(db_session, tenant, "KUR-NEW")
    run = await _forecast(db_session, tenant, forecast_sku, completed=datetime.now(UTC), weekly_p50=10)
    omitted = [{"sku_id": str(never_sold), "reason": "no_sales_history", "observations": 0}]
    await db_session.execute(
        text("UPDATE forecast_runs SET metrics = metrics || CAST(:m AS jsonb) WHERE id = :r"),
        {"m": json.dumps({"omitted": omitted, "omitted_count": 1}), "r": run},
    )
    await db_session.commit()

    for view in ("summary", "skus"):
        response = await client.get("/api/v1/forecasts/latest", params={"view": view}, headers=headers)
        assert response.status_code == 200, response.text
        forecast = response.json()["forecast"]
        assert forecast["omitted"] == omitted
        assert forecast["sku_labels"][str(never_sold)]["code"] == "KUR-NEW", view
