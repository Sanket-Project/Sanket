import runpy
from pathlib import Path

import httpx
import pytest

# app's ML path also contains a package named benchmarks.
benchmark = runpy.run_path(str(Path(__file__).parents[1] / "benchmarks" / "buying_sheet.py"))
measure, percentile95 = benchmark["measure"], benchmark["percentile95"]


def test_p95_uses_nearest_rank():
    assert percentile95(list(range(1, 21))) == 19


async def test_benchmark_checks_real_endpoint_and_ready_state():
    requests = []

    def reply(request):
        requests.append(request.url.path)
        return httpx.Response(
            200, json={"state": "ready", "coverage": {"sheet_skus": 12}, "forecast_run_id": "run"}
        )

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(reply), base_url="http://test/api/v1"
    ) as client:
        result = await measure(client, 20)
    assert requests == ["/api/v1/buying-sheet"] * 20
    assert result["samples"] == 20
    assert result["p95_seconds"] >= 0
    assert result["coverage"]["sheet_skus"] == 12


async def test_benchmark_refuses_to_time_an_empty_sheet_as_success():
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda r: httpx.Response(200, json={"state": "no_forecast"})),
        base_url="http://test/api/v1",
    ) as client:
        with pytest.raises(ValueError, match="ready"):
            await measure(client, 20)
