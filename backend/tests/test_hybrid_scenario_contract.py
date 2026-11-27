from datetime import UTC, datetime

import pytest
from pydantic import ValidationError

from app.schemas.trends import HybridForecastOut, HybridForecastRequest


def test_unvalidated_hybrid_cannot_request_operational_alerts():
    assert HybridForecastRequest().include_alerts is False
    with pytest.raises(ValidationError):
        HybridForecastRequest(include_alerts=True)


def test_hybrid_response_explicitly_identifies_unvalidated_scenarios():
    now = datetime.now(UTC)
    out = HybridForecastOut.model_validate({"industry": "fashion", "horizon_weeks": 1, "generated_at": now,
        "trend": {"industry": "fashion", "score": 0.1, "volatility": None, "sample_count": 1, "by_kind": {}, "drivers": [], "horizon_days": 7, "as_of": now},
        "explanation": {"median_shift_pct": 0.1, "band_change_pct": 0, "baseline_band_mean": 1, "adjusted_band_mean": 1.1},
        "scenarios": {}, "series": []})
    assert out.model_dump()["validation_status"] == "unvalidated_scenario"


async def test_old_or_constructed_hybrid_requests_cannot_generate_alerts():
    import uuid

    from app.services.hybrid_forecast import compute_hybrid_forecast

    body = HybridForecastRequest.model_construct(include_alerts=True)
    with pytest.raises(ValueError, match="scenario"):
        await compute_hybrid_forecast(db=None, http_client=None, realtime=None,
            run_id=uuid.uuid4(), tenant_id=uuid.uuid4(), industry_code="fashion", body=body)
