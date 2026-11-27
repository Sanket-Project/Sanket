"""Exercise the actual ML startup guard against a fresh migrated test database."""
import os
import subprocess
import sys
from pathlib import Path

from testcontainers.postgres import PostgresContainer

backend = Path(__file__).resolve().parents[2] / "backend"
child = '''
import os
from sqlalchemy import create_engine
from sanket_ml.inference.service import InferenceService
url = os.environ["READINESS_DISPOSABLE_DATABASE_URL"]
for label, args in [("app_role", {"options": "-c role=sanket_app"}), ("superuser", {})]:
    service = object.__new__(InferenceService)
    service._engine = create_engine(url, connect_args=args)
    try:
        service.assert_tenant_isolation()
        assert label == "app_role"
        print(label + ": accepted")
    except RuntimeError:
        assert label == "superuser"
        print(label + ": rejected")
    finally:
        service._engine.dispose()
'''
with PostgresContainer("pgvector/pgvector:pg16", driver="asyncpg") as pg:
    env = dict(os.environ)
    url = pg.get_connection_url()
    env["DATABASE_URL"] = url
    env["MIGRATION_DATABASE_URL"] = url
    migrated = subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"],
                              cwd=backend, env=env, capture_output=True, text=True)
    if migrated.returncode:
        raise RuntimeError("Disposable migration failed: " + migrated.stderr[-1000:])
    env["READINESS_DISPOSABLE_DATABASE_URL"] = url.replace("postgresql+asyncpg://", "postgresql+psycopg2://")
    result = subprocess.run([str(backend / "ml/.venv/Scripts/python.exe"), "-c", child],
                            cwd=backend, env=env, capture_output=True, text=True)
    print(result.stdout)
    if result.returncode:
        print(result.stderr[-2000:])
        raise SystemExit(result.returncode)
print("PASS: actual ML isolation guard on migrated disposable PostgreSQL")
