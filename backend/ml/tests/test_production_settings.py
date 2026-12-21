import pytest
from pydantic import ValidationError
from sanket_ml.config import MLSettings

VALID = dict(
    environment="production",
    require_auth=True,
    service_token="unit-fixture-service-token-with-entropy-only",
    database_url="postgresql://db/service",
    database_async_url="postgresql+asyncpg://db/service",
    metrics_token="metrics-test",
)


@pytest.mark.parametrize(
    "override",
    [
        {"require_auth": False},
        {"service_token": "short"},
        {"database_url": "postgresql://user:changeme@db/test"},
    ],
)
def test_production_refuses_unsafe_config(override):
    with pytest.raises(ValidationError):
        MLSettings(_env_file=None, **(VALID | override))


def test_hidden_docs(monkeypatch):
    from sanket_ml.inference import api

    monkeypatch.setattr(api, "get_ml_settings", lambda: MLSettings(_env_file=None, **VALID))
    assert api.create_app().openapi_url is None
