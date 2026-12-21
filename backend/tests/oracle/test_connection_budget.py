import re

from app.config import Settings
from app.core.database import Database
from tests.oracle.conftest import load_compose


def test_oracle_connection_budget(oracle_dir):
    services = load_compose()["services"]
    total = 0
    for name in ("backend", "worker"):
        env = services[name]["environment"]
        url = "postgresql+asyncpg://localhost/test"
        db = Database(
            Settings(
                _env_file=None,
                jwt_secret="x" * 48,
                database_url=url,
                platform_database_url=url,
                scheduler_database_url=url,
                db_pool_size=int(env["DB_POOL_SIZE"]),
                db_max_overflow=int(env["DB_MAX_OVERFLOW"]),
                enable_platform_pool=env.get("ENABLE_PLATFORM_POOL", "true"),
                enable_scheduler_pool=env.get("ENABLE_SCHEDULER_POOL", "true"),
            )
        )
        if name == "worker":
            assert db.platform_engine is None
            assert db._scheduler_engine is None
        else:
            assert db.platform_engine
            assert db._scheduler_engine
        pools = [e.pool for e in (db._engine, db.platform_engine, db._scheduler_engine) if e]
        total += int(env.get("WORKERS", 1)) * sum(p.size() + p._max_overflow for p in pools)
    for name, processes in [("ml-api", 1), ("release-worker", 2)]:
        env = services[name]["environment"]
        size = int(env["ML_DB_POOL_SIZE"]) + int(env["ML_DB_MAX_OVERFLOW"])
        if name == "ml-api":
            assert size >= 2 * int(env["ML_INFERENCE_MAX_CONCURRENT"])
        total += size * processes
    config = (oracle_dir / "postgres/postgresql.conf").read_text()
    limit = int(re.search(r"^max_connections = (\d+)", config, re.M)[1])
    reserved = int(re.search(r"^superuser_reserved_connections = (\d+)", config, re.M)[1])
    assert total <= min(45, limit - reserved - 8)
