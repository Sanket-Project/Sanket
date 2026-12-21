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
