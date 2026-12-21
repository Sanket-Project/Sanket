"""Opt-in error tracking for the ML API, scrubbed like the backend's logs."""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from sanket_ml import error_tracking
from sanket_ml.config import MLSettings
from sanket_ml.inference import api as api_module

DSN = "https://examplePublicKey@o0.ingest.sentry.io/0"
REDACTED = error_tracking.REDACTED


@pytest.fixture
def init_calls(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []
    monkeypatch.setattr(error_tracking.sentry_sdk, "init", lambda **kw: calls.append(kw))
    return calls


def test_off_without_dsn(init_calls):
    assert error_tracking.init_error_tracking(MLSettings()) is False
    assert init_calls == []


def test_on_with_dsn_and_no_personal_data(init_calls, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("GIT_SHA", "abc1234")
    settings = MLSettings(
        _env_file=None,
        sentry_dsn=DSN,
        environment="production",
        metrics_token="test-only",
        require_auth=True,
        database_url="postgresql://db/service",
        database_async_url="postgresql+asyncpg://db/service",
        service_token="unit-fixture-service-token-with-entropy-only",
    )
    assert error_tracking.init_error_tracking(settings) is True
    (options,) = init_calls
    assert options["dsn"] == DSN
    assert options["environment"] == "production"
    assert options["release"] == "abc1234"
    assert options["traces_sample_rate"] == 0.0
    assert options["before_send"] is error_tracking.before_send
    collect = options["data_collection"]
    assert collect["user_info"] is False
    assert collect["http_headers"] == {"request": {"mode": "off"}}
    assert collect["http_bodies"] == []
    assert collect["stack_frame_variables"] is False
    assert collect["database_query_data"] is False


def test_an_unknown_build_sends_no_release(init_calls, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("GIT_SHA", raising=False)
    error_tracking.init_error_tracking(MLSettings(sentry_dsn=DSN))
    assert init_calls[0]["release"] is None
    assert init_calls[0]["environment"] == "development"


def test_before_send_scrubs_secrets():
    event = {
        "request": {
            "url": "http://ml-api:8001/forecast?token=abc&page=2",
            "query_string": "token=abc&page=2",
            "headers": {"Authorization": "Bearer abc", "Accept": "application/json"},
        },
        "extra": {"service_token": "abc", "rows": 3},
        "exception": {
            "values": [
                {"type": "OperationalError", "value": "could not connect to postgresql://u:pw@h/db"}
            ]
        },
    }
    out = error_tracking.before_send(event, {})
    assert out is not None
    assert out["request"]["query_string"] == f"token={REDACTED}&page=2"
    assert out["request"]["headers"] == {"Authorization": REDACTED, "Accept": "application/json"}
    assert out["extra"] == {"service_token": REDACTED, "rows": 3}
    assert (
        out["exception"]["values"][0]["value"]
        == f"could not connect to postgresql://u:{REDACTED}@h/db"
    )
    assert "abc" not in str(out)


def test_the_api_starts_tracking(monkeypatch: pytest.MonkeyPatch):
    seen: list[object] = []
    settings = MLSettings(require_auth=False, chronos_preload_on_startup=False)
    monkeypatch.setattr(api_module, "get_ml_settings", lambda: settings)
    monkeypatch.setattr(api_module, "init_error_tracking", seen.append)
    with TestClient(api_module.create_app()):
        pass
    assert seen == [settings]
