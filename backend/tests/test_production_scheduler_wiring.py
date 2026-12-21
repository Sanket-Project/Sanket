"""Production hands background tenant discovery its own discovery-only login.

``Database.worker_tenant_ids`` raises in production without SCHEDULER_DATABASE_URL,
so the deployment must wire it, and the release must refuse to roll out until the
secret behind it exists (fail closed rather than fail every 30 seconds).
"""

import re
from pathlib import Path
from types import SimpleNamespace

import yaml

from app.core import database as database_module

REPO = Path(__file__).resolve().parents[2]
K8S = REPO / "infra/kubernetes"
SECRET = "sanket-scheduler-db-url"


def _documents(path: Path) -> list[dict]:
    return [doc for doc in yaml.safe_load_all(path.read_text(encoding="utf-8")) if doc]


def _api_env() -> dict[str, dict]:
    backend = next(
        doc
        for doc in _documents(K8S / "base/backend.yaml")
        if doc["kind"] == "Deployment" and doc["metadata"]["name"] == "backend"
    )
    api = next(c for c in backend["spec"]["template"]["spec"]["containers"] if c["name"] == "api")
    return {item["name"]: item for item in api["env"]}


def test_backend_reads_the_scheduler_login_from_its_own_required_secret():
    ref = _api_env()["SCHEDULER_DATABASE_URL"]["valueFrom"]["secretKeyRef"]
    assert ref["name"] == SECRET
    assert ref["key"] == "SCHEDULER_DATABASE_URL"
    assert not ref.get("optional", False), (
        "an optional ref would let the pod boot and fail every tick"
    )


def test_scheduler_login_is_kept_apart_from_the_app_login():
    env = _api_env()
    app_ref = env["DATABASE_URL"]["valueFrom"]["secretKeyRef"]
    scheduler_ref = env["SCHEDULER_DATABASE_URL"]["valueFrom"]["secretKeyRef"]
    assert scheduler_ref["name"] != app_ref["name"]


def test_deploy_refuses_to_roll_out_until_the_scheduler_secret_exists():
    workflow = yaml.safe_load((REPO / ".github/workflows/deploy.yml").read_text(encoding="utf-8"))
    steps = [step for job in workflow["jobs"].values() for step in job.get("steps", [])]
    check = next(step for step in steps if step.get("name") == "Check provisioned dependencies")
    required = re.search(
        r"for name in ([^;]+); do\s+kubectl -n \"\$NAMESPACE\" get secret", check["run"]
    )
    assert required, "the required-secret loop moved; update this test with it"
    assert SECRET in required.group(1).split()


def test_example_secret_names_the_discovery_role_on_the_reachable_pooler():
    secret = next(
        doc
        for doc in _documents(K8S / "base/secrets.yaml.example")
        if doc["kind"] == "Secret" and doc["metadata"]["name"] == SECRET
    )
    url = secret["stringData"]["SCHEDULER_DATABASE_URL"]
    assert url.startswith("postgresql+asyncpg://sanket_scheduler:")
    # API pods may only reach PostgreSQL through the pooler (base/ingress.yaml).
    assert "@postgres-pooler-rw:" in url


def test_scheduler_engine_is_safe_behind_the_transaction_pooler(monkeypatch):
    """Production routes API traffic through PgBouncer in transaction mode, where
    asyncpg's cached server-side prepared statements break. The discovery engine
    must disable them exactly like the main engine does."""
    calls = []
    real = database_module.create_async_engine

    def recording_create_async_engine(url, **kwargs):
        calls.append((str(url), kwargs))
        return real(url, **kwargs)

    monkeypatch.setattr(database_module, "create_async_engine", recording_create_async_engine)
    settings = SimpleNamespace(
        db_pgbouncer_mode=True,
        enable_scheduler_pool=True,
        enable_platform_pool=True,
        database_url="postgresql+asyncpg://sanket_app:unit@pooler:5432/sanket",
        scheduler_database_url="postgresql+asyncpg://sanket_scheduler:unit@pooler:5432/sanket",
        platform_database_url=None,
        db_pool_size=1,
        db_max_overflow=0,
        db_pool_timeout=5,
        db_echo=False,
    )
    database_module.Database(settings)
    scheduler = [kwargs for url, kwargs in calls if "sanket_scheduler" in url]
    assert len(scheduler) == 1
    assert scheduler[0].get("connect_args") == {
        "statement_cache_size": 0,
        "prepared_statement_cache_size": 0,
    }


def test_all_direct_postgres_pools_bound_queries_and_connection_age():
    from unittest.mock import patch

    from app.config import Settings

    url = "postgresql+asyncpg://localhost/test"
    settings = Settings(
        _env_file=None,
        jwt_secret="x" * 48,
        database_url=url,
        platform_database_url=url,
        scheduler_database_url=url,
    )
    with patch.object(database_module, "create_async_engine") as create:
        database_module.Database(settings)
    assert create.call_count == 3
    for call, limit in zip(create.call_args_list, [120000, 120000, 15000], strict=True):
        assert call.kwargs["pool_recycle"] == 1800
        assert call.kwargs["connect_args"]["server_settings"] == {
            "statement_timeout": str(limit),
            "idle_in_transaction_session_timeout": "300000",
        }
