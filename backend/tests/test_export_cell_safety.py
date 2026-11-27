from __future__ import annotations

import csv
import io
import uuid
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime
from types import SimpleNamespace

import pytest

from app.routers.export import _csv_response


def _request(result):
    class Session:
        async def execute(self, query):
            return result
    class Db:
        @asynccontextmanager
        async def session(self, tenant):
            yield Session()
    return SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db=Db())))


@pytest.mark.parametrize("value", ["=1+1", "+SUM(1)", "-1+1", "@SUM(1)", " \t=1+1", "\r=1+1", "\n@x", "\x00=1+1"])
async def test_csv_export_neutralizes_untrusted_formulas(value):
    response = _csv_response(["name", "units"], [{"name": value, "units": -2}], "test.csv")
    body = "".join([chunk.decode() if isinstance(chunk, bytes) else chunk async for chunk in response.body_iterator])
    row = list(csv.DictReader(io.StringIO(body)))[0]
    assert row["name"] == "'" + value
    assert row["units"] == "-2"


async def test_csv_export_preserves_regular_text_and_numeric_values():
    response = _csv_response(["name", "units"], [{"name": "SKU-1", "units": 2.5}], "test.csv")
    body = "".join([chunk.decode() if isinstance(chunk, bytes) else chunk async for chunk in response.body_iterator])
    assert list(csv.DictReader(io.StringIO(body))) == [{"name": "SKU-1", "units": "2.5"}]


async def test_signal_csv_uses_formula_protection():
    from app.routers.export import export_signals_csv
    signal = SimpleNamespace(id=uuid.uuid4(), source="test", kind="test", series_key="=1+1",
        industry="fashion", normalized_score=2, confidence=3, raw_value=None,
        category_tags=[], region="@unsafe", captured_at=datetime.now(UTC))
    result = SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: [signal]))
    response = await export_signals_csv(_request(result), SimpleNamespace(code="fashion"), uuid.uuid4())
    body = "".join([chunk.decode() if isinstance(chunk, bytes) else chunk async for chunk in response.body_iterator])
    row = list(csv.DictReader(io.StringIO(body)))[0]
    assert row["series_key"] == "'=1+1"
    assert row["region"] == "'@unsafe"


async def test_forecast_xlsx_keeps_sku_formula_literal(monkeypatch):
    from unittest.mock import AsyncMock

    import openpyxl

    from app.routers import export
    monkeypatch.setattr(export, "latest_completed_run", AsyncMock(return_value=SimpleNamespace(id=uuid.uuid4(), metrics={})))
    fc = SimpleNamespace(sku_id=uuid.uuid4(), forecast_date=date(2026, 10, 26), p10=1, p50=2, p90=3, model_name="model")
    response = await export.export_forecast_xlsx(_request(SimpleNamespace(fetchall=lambda: [(fc, "=1+1")])), SimpleNamespace(code="fashion"), uuid.uuid4())
    body = b"".join([chunk async for chunk in response.body_iterator])
    wb = openpyxl.load_workbook(io.BytesIO(body))
    assert wb.active["B2"].value == "'=1+1"
    assert wb.active["B2"].data_type == "s"
    assert wb.active["E2"].value == 2
