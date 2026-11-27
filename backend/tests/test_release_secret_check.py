"""The deploy refuses to migrate or roll out while a secret the pods need is unusable.

Required keys are derived from the rendered release itself, so a new
secretKeyRef cannot be forgotten in a hand-kept list.
"""

import base64
import importlib.util
import re
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

REPO = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location(
    "check_release_secrets", REPO / "infra/kubernetes/check_release_secrets.py"
)
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)

APP_URL = "postgresql+asyncpg://sanket_app:unit-app-pw@postgres-pooler-rw:5432/sanket"
SCHEDULER_URL = "postgresql+asyncpg://sanket_scheduler:unit-sched-pw@postgres-pooler-rw:5432/sanket"


def pod(env=(), env_from=(), volumes=()):
    return {"kind": "Deployment", "metadata": {"name": "api"}, "spec": {"template": {"spec": {
        "containers": [{"name": "api", "env": list(env), "envFrom": list(env_from)}],
        "volumes": list(volumes),
    }}}}


def ref(secret, key, optional=None):
    selector = {"name": secret, "key": key, **({"optional": optional} if optional is not None else {})}
    return {"name": key, "valueFrom": {"secretKeyRef": selector}}


def secret(name, **data):
    return {"kind": "Secret", "metadata": {"name": name},
            "data": {k: base64.b64encode(v.encode()).decode() for k, v in data.items()}}


def fetcher(*docs):
    by_name = {d["metadata"]["name"]: d for d in docs}
    return lambda name: by_name.get(name)


# ── deriving what the release needs ─────────────────────────────────────────

def test_required_keys_come_from_refs_volumes_and_env_from_but_skip_optional():
    cron = {"kind": "CronJob", "spec": {"jobTemplate": {"spec": {"template": {"spec": {
        "initContainers": [{"name": "init", "env": [ref("backup", "AWS_KEY")]}], "containers": []}}}}}}
    docs = [
        pod(env=[ref("app", "JWT_SECRET"), ref("app", "DEEPSEEK_API_KEY", optional=True)],
            env_from=[{"secretRef": {"name": "bulk"}}, {"secretRef": {"name": "extra", "optional": True}}],
            volumes=[{"name": "conf", "secret": {"secretName": "redis", "items": [{"key": "redis.conf", "path": "r"}]}},
                     {"name": "fb", "secret": {"secretName": "firebase", "optional": True}}]),
        cron,
        {"kind": "Ingress", "spec": {"tls": [{"hosts": ["x"], "secretName": "issued-by-cert-manager"}]}},
    ]
    assert checker.required_keys(docs) == {
        "app": {"JWT_SECRET"}, "bulk": set(), "redis": {"redis.conf"}, "backup": {"AWS_KEY"},
    }


@pytest.mark.skipif(not shutil.which("kubectl"), reason="kubectl renders the real overlay")
def test_the_real_production_release_requires_every_secret_the_pods_read():
    rendered = subprocess.run(  # noqa: S603 — installed kubectl, fixed repository path
        [shutil.which("kubectl"), "kustomize", str(REPO / "infra/kubernetes/overlays/production")],
        check=True, capture_output=True, text=True,
    ).stdout
    required = checker.required_keys([d for d in yaml.safe_load_all(rendered) if d])
    assert "SCHEDULER_DATABASE_URL" in required["sanket-scheduler-db-url"]
    assert {"INTEGRATION_ENCRYPTION_KEY", "ML_SERVICE_TOKEN", "JWT_SECRET"} <= required["sanket-secrets"]
    assert "METRICS_TOKEN" in required["sanket-metrics"]
    assert {"DATABASE_URL", "ML_DATABASE_URL"} <= required["sanket-db-url"]
    assert "REDIS_URL" in required["sanket-redis"]
    assert "ML_ARTIFACT_SIGNING_KEY" in required["sanket-model-release"]
    assert "DEEPSEEK_API_KEY" not in required["sanket-secrets"], "optional refs are not required"


# ── checking the cluster's secrets against it ──────────────────────────────

def test_complete_secrets_pass(capsys):
    need = {"sanket-db-url": {"DATABASE_URL"}, "sanket-scheduler-db-url": {"SCHEDULER_DATABASE_URL"}}
    fetch = fetcher(secret("sanket-db-url", DATABASE_URL=APP_URL),
                    secret("sanket-scheduler-db-url", SCHEDULER_DATABASE_URL=SCHEDULER_URL))
    assert checker.problems(need, fetch) == []


@pytest.mark.parametrize(("docs", "need", "named"), [
    ((), {"sanket-metrics": {"METRICS_TOKEN"}}, "sanket-metrics does not exist"),
    ((secret("sanket-metrics"),), {"sanket-metrics": {"METRICS_TOKEN"}}, "METRICS_TOKEN is missing or empty"),
    ((secret("sanket-metrics", METRICS_TOKEN="  "),), {"sanket-metrics": {"METRICS_TOKEN"}}, "missing or empty"),  # noqa: S106
    ((secret("sanket-secrets", JWT_SECRET="REPLACE_ME_WITH_64_CHAR_RANDOM_VALUE"),),  # noqa: S106
     {"sanket-secrets": {"JWT_SECRET"}}, "template placeholder"),
    ((secret("sanket-db-url", DATABASE_URL=APP_URL.replace("unit-app-pw", "changeme")),),
     {"sanket-db-url": {"DATABASE_URL"}}, "default 'changeme' password"),
])
def test_unusable_secrets_are_refused_by_name(docs, need, named):
    found = checker.problems(need, fetcher(*docs))
    assert any(named in problem for problem in found), found


def test_scheduler_login_must_be_the_discovery_role_with_its_own_password():
    need = {"sanket-db-url": {"DATABASE_URL"}, "sanket-scheduler-db-url": {"SCHEDULER_DATABASE_URL"}}
    as_app = SCHEDULER_URL.replace("sanket_scheduler", "sanket_app")
    found = checker.problems(need, fetcher(secret("sanket-db-url", DATABASE_URL=APP_URL),
                                           secret("sanket-scheduler-db-url", SCHEDULER_DATABASE_URL=as_app)))
    assert any("sanket_scheduler" in p for p in found), found
    reused = SCHEDULER_URL.replace("unit-sched-pw", "unit-app-pw")
    found = checker.problems(need, fetcher(secret("sanket-db-url", DATABASE_URL=APP_URL),
                                           secret("sanket-scheduler-db-url", SCHEDULER_DATABASE_URL=reused)))
    assert any("same password" in p for p in found), found


def test_problems_never_contain_secret_values():
    need = {"sanket-db-url": {"DATABASE_URL"}, "sanket-scheduler-db-url": {"SCHEDULER_DATABASE_URL"}}
    bad_app = APP_URL.replace("unit-app-pw", "changeme")
    reused = SCHEDULER_URL.replace("sanket_scheduler", "sanket_app").replace("unit-sched-pw", "changeme")
    text = "\n".join(checker.problems(need, fetcher(secret("sanket-db-url", DATABASE_URL=bad_app),
                                                     secret("sanket-scheduler-db-url", SCHEDULER_DATABASE_URL=reused))))
    for leaked in (bad_app, reused, "postgres-pooler-rw", "unit-sched-pw"):
        assert leaked not in text


def test_every_problem_is_reported_before_failing():
    need = {"a": {"K1"}, "b": {"K2"}}
    assert len(checker.problems(need, fetcher())) == 2


def test_unknown_flags_are_errors_not_silently_ignored():
    with pytest.raises(SystemExit) as exit_info:
        checker.main(["--manifest", "x.json", "--namespace", "ns", "--reject-default"])
    assert exit_info.value.code == 2


def test_manifests_are_read_as_kubectl_json_lists(tmp_path):
    listing = tmp_path / "release.json"
    listing.write_text('{"kind": "List", "items": [' + __import__("json").dumps(pod(env=[ref("s", "K")])) + "]}")
    assert checker.load_manifests([listing]) == [pod(env=[ref("s", "K")])]


# ── the workflow wires it in before migrating ──────────────────────────────

def _steps() -> list[dict]:
    workflow = yaml.safe_load((REPO / ".github/workflows/deploy.yml").read_text(encoding="utf-8"))
    return [step for job in workflow["jobs"].values() for step in job.get("steps", [])]


def test_deploy_checks_rendered_requirements_before_it_migrates():
    names = [step.get("name") for step in _steps()]
    check = _steps()[names.index("Check provisioned dependencies")]["run"]
    assert names.index("Check provisioned dependencies") < names.index("Migrate with the dedicated database role")
    assert re.search(r"check_release_secrets\.py --namespace \"\$NAMESPACE\"", check)
    assert '--manifest "$RUNNER_TEMP/release.json"' in check
    assert "--manifest \"$RUNNER_TEMP/migration.json\"" in check
    # Firebase refs are optional in the pod spec, but production refuses to boot without it.
    assert "--require sanket-firebase:FIREBASE_PROJECT_ID" in check
