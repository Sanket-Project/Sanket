"""Opt-in error tracking (Sentry-compatible), scrubbed like the logs.

Spec 2026-12-16 Oracle free hosting: off unless SENTRY_DSN is set; never
sends personal data; secrets are redacted with the log redaction rules.
"""

from __future__ import annotations

from typing import Any

import pytest

from app.config import Settings
from app.core import error_tracking
from app.core.logging import REDACTED

DSN = "https://examplePublicKey@o0.ingest.sentry.io/0"


@pytest.fixture
def init_calls(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []
    monkeypatch.setattr(error_tracking.sentry_sdk, "init", lambda **kw: calls.append(kw))
    return calls


def settings(**overrides: Any) -> Settings:
    return Settings(_env_file=None, jwt_secret="x" * 32, **overrides)


def test_off_without_dsn(init_calls):
    assert error_tracking.init_error_tracking(settings()) is False
    assert init_calls == []


def test_an_empty_dsn_is_off(init_calls):
    # .env.example and the VM's .env carry SENTRY_DSN= until the owner sets one.
    assert error_tracking.init_error_tracking(settings(sentry_dsn=" ")) is False
    assert init_calls == []


def test_on_with_dsn_and_no_pii(init_calls):
    assert error_tracking.init_error_tracking(settings(sentry_dsn=DSN, git_sha="abc1234")) is True
    (options,) = init_calls
    assert options["dsn"] == DSN
    assert options["environment"] == "development"
    assert options["release"] == "abc1234"
    assert options["traces_sample_rate"] == 0.0
    assert options["before_send"] is error_tracking.before_send


def test_collects_nothing_personal(init_calls):
    # sentry-sdk 3 replaced send_default_pii with data_collection, whose
    # defaults collect most things; each category that can carry a person's
    # data or a tenant's rows is switched off here.
    error_tracking.init_error_tracking(settings(sentry_dsn=DSN))
    (options,) = init_calls
    assert "send_default_pii" not in options
    collect = options["data_collection"]
    assert collect["user_info"] is False
    assert collect["cookies"] == {"mode": "off"}
    assert collect["http_headers"] == {"request": {"mode": "off"}}
    assert collect["http_bodies"] == []
    assert collect["url_query_params"] == {"mode": "off"}
    assert collect["database_query_data"] is False
    assert collect["queues"] is False
    assert collect["stack_frame_variables"] is False
    assert collect["gen_ai"] == {"inputs": False, "outputs": False}


def test_the_sdk_accepts_the_collection_settings():
    from sentry_sdk.data_collection import _resolve_data_collection

    resolved = _resolve_data_collection({"data_collection": error_tracking.DATA_COLLECTION})
    assert resolved["user_info"] is False
    assert resolved["stack_frame_variables"] is False


def test_an_unknown_build_sends_no_release(init_calls):
    error_tracking.init_error_tracking(settings(sentry_dsn=DSN))
    assert init_calls[0]["release"] is None


def test_traces_sample_rate_is_bounded():
    with pytest.raises(ValueError, match="traces_sample_rate"):
        settings(sentry_traces_sample_rate=1.5)


def test_before_send_scrubs_secrets():
    event = {
        "request": {
            "url": "https://sanket.example.com/api/v1/items?token=abc&page=2",
            "query_string": "token=abc&page=2",
            "headers": {"Authorization": "Bearer abc", "Accept": "application/json"},
        },
        "extra": {"password": "x", "rows": 3},
        "exception": {
            "values": [
                {
                    "type": "OperationalError",
                    "value": "could not connect to postgresql://u:pw@h/db",
                }
            ]
        },
        "breadcrumbs": {"values": [{"message": "GET /ws?token=abc"}]},
    }
    out = error_tracking.before_send(event, {})
    assert out is not None
    assert out["request"]["query_string"] == f"token={REDACTED}&page=2"
    assert out["request"]["url"].endswith(f"?token={REDACTED}&page=2")
    assert out["request"]["headers"] == {"Authorization": REDACTED, "Accept": "application/json"}
    assert out["extra"] == {"password": REDACTED, "rows": 3}
    assert (
        out["exception"]["values"][0]["value"]
        == f"could not connect to postgresql://u:{REDACTED}@h/db"
    )
    assert "abc" not in str(out)
    assert ":pw@" not in str(out)


# --- wiring ------------------------------------------------------------------


async def test_the_api_starts_tracking_before_anything_else(monkeypatch: pytest.MonkeyPatch):
    from types import SimpleNamespace
    from unittest.mock import AsyncMock

    from fastapi import FastAPI

    from app import main
    from app.core.database import Database

    order: list[str] = []
    config = SimpleNamespace(is_production=True, redis_url=None)
    db = AsyncMock(spec=Database)
    db.assert_tenant_isolation_enforced.side_effect = RuntimeError("stop here")
    monkeypatch.setattr(main, "get_settings", lambda: config)
    monkeypatch.setattr(main, "configure_logging", lambda s: order.append("logging"))
    monkeypatch.setattr(
        main, "init_error_tracking", lambda s: order.append("tracking") or s is config
    )
    monkeypatch.setattr(main, "Database", lambda s: order.append("database") or db)
    with pytest.raises(RuntimeError, match="stop here"):
        async with main.lifespan(FastAPI()):
            pytest.fail("startup should have stopped")
    assert order == ["logging", "tracking", "database"]


async def test_the_worker_starts_tracking(monkeypatch: pytest.MonkeyPatch):
    from types import SimpleNamespace

    import app.core.logging
    from app.config import get_settings

    # Importing the worker module builds its Redis settings.
    monkeypatch.setenv("REDIS_URL", "redis://127.0.0.1:9")
    get_settings.cache_clear()
    try:
        from app.workers import forecast_worker
    finally:
        get_settings.cache_clear()

    seen: list[object] = []
    config = SimpleNamespace()
    monkeypatch.setattr(forecast_worker, "get_settings", lambda: config)
    monkeypatch.setattr(app.core.logging, "configure_logging", lambda s: None)
    monkeypatch.setattr(error_tracking, "init_error_tracking", seen.append)

    def stop(_settings: object) -> None:
        raise RuntimeError("stop here")

    monkeypatch.setattr(forecast_worker, "Database", stop)
    with pytest.raises(RuntimeError, match="stop here"):
        await forecast_worker.startup({})
    assert seen == [config]


# --- the ML API's copy -------------------------------------------------------


def _ml_error_tracking():
    import importlib.util
    from pathlib import Path

    path = Path(__file__).resolve().parents[1] / "ml" / "sanket_ml" / "error_tracking.py"
    spec = importlib.util.spec_from_file_location("ml_error_tracking_copy", path)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_the_ml_copy_matches_the_log_redaction():
    # The ML image cannot import app.core.logging, so it carries a copy.
    from app.core import logging as logs

    ml = _ml_error_tracking()
    assert ml.REDACTED == logs.REDACTED
    assert ml._SECRET_WORDS == logs._SECRET_WORDS
    assert ml._SECRET_SUFFIXES == logs._SECRET_SUFFIXES
    assert ml._URL_CREDENTIALS.pattern == logs._URL_CREDENTIALS.pattern
    assert ml._URL_CREDENTIALS.flags == logs._URL_CREDENTIALS.flags
    assert ml._QUERY_PARAM.pattern == logs._QUERY_PARAM.pattern
    assert ml.DATA_COLLECTION == error_tracking.DATA_COLLECTION
    samples: list[Any] = [
        "postgresql://u:p@ss@h/db?sslmode=require",
        "/ws?token=abc&page=2&access_token=x",
        {"client_secret": "s", "X-Api-Key": "k", "has_password": True, "input_tokens": 3},
        ["redis://:pw@redis:6379/0", ("Cookie", {"refresh_token": "r"})],
    ]
    for sample in samples:
        assert ml._scrub(sample) == logs._scrub(sample), sample
