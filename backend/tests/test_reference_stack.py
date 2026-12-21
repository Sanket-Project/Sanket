from pathlib import Path

import yaml

INFRA = Path(__file__).resolve().parents[2] / "infra"
BASE = INFRA / "kubernetes/base"


def deployments(file):
    return [
        doc["spec"]["template"]["spec"]["containers"][0]
        for doc in yaml.safe_load_all((BASE / file).read_text())
        if doc and doc["kind"] == "Deployment"
    ]


def test_reference_platform_settings():
    (api,) = deployments("backend.yaml")
    worker, release = deployments("workers.yaml")
    for component in [api, worker]:
        env = {v["name"]: v for v in component["env"]}
        assert (
            env["PLATFORM_DATABASE_URL"]["valueFrom"]["secretKeyRef"]["key"]
            == "PLATFORM_DATABASE_URL"
        )
        assert env["DB_PGBOUNCER_MODE"]["value"] == "true"
        assert "SENTRY_DSN" in env
    assert {"ML_SENTRY_DSN", "ML_ENVIRONMENT"} <= {v["name"] for v in release["env"]}
    values = {v["name"]: v.get("value") for v in api["env"]}
    assert [values[k] for k in ("WORKERS", "DB_POOL_SIZE", "DB_MAX_OVERFLOW")] == ["2", "5", "3"]
    assert api["resources"]["limits"]["memory"] == "2Gi"


def test_reference_edge_and_restore():
    ingress = next(yaml.safe_load_all((BASE / "ingress.yaml").read_text()))
    paths = ingress["spec"]["rules"][0]["http"]["paths"]
    assert any(p["path"] == "/ws" and p["backend"]["service"]["name"] == "backend" for p in paths)
    assert "pgvector" in (INFRA / "cron/backup-validation-cronjob.yaml").read_text()
    for manifest in BASE.glob("*.yaml"):
        assert ":latest" not in manifest.read_text()
