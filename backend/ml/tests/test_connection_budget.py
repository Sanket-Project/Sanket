from sanket_ml.config import MLSettings
from sanket_ml.data.loader import ExternalSignalLoader
from sanket_ml.inference.service import InferenceService
from sanket_ml.inference.zero_shot import ZeroShotForecaster


def test_inference_uses_one_bounded_pool():
    settings = MLSettings(_env_file=None, db_pool_size=2, db_max_overflow=1)
    service = InferenceService(settings)
    engine = service._engine
    assert service.loader._engine is engine
    assert ZeroShotForecaster(settings).loader._engine is engine
    assert ExternalSignalLoader(settings)._engine is engine
    assert (engine.pool.size(), engine.pool._max_overflow) == (2, 1)


def test_ml_connection_limits():
    from unittest.mock import patch
    import sanket_ml.database as database

    with patch.object(database, "create_engine") as create:
        database._pool.__wrapped__(123, "postgresql://localhost/test", 3, 2)
    kwargs = create.call_args.kwargs
    assert kwargs["pool_recycle"] == 1800
    assert "statement_timeout=120000" in kwargs["connect_args"]["options"]
    assert "idle_in_transaction_session_timeout=300000" in kwargs["connect_args"]["options"]
