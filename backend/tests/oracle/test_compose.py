"""The production stack: one VM, only Caddy on the internet (spec: The stack)."""

from __future__ import annotations

import re

import pytest
import yaml

from tests.oracle.conftest import ORACLE_PATH, load_compose

MEMORY = {
    "caddy": "128m",
    "frontend": "128m",
    "backend": "1536m",
    "worker": "1024m",
    "ml-api": "5120m",
    "postgres": "2048m",
    "redis": "384m",
}
APP_IMAGES = {
    "frontend": "${FRONTEND_IMAGE}",
    "backend": "${BACKEND_IMAGE}",
    "worker": "${BACKEND_IMAGE}",
    "ml-api": "${ML_IMAGE}",
    "release-worker": "${ML_IMAGE}",
}
SECRET_KEY = re.compile(r"SECRET|TOKEN|PASSWORD|KEY|DSN")
VAR_REF = re.compile(r"^\$\{[A-Z0-9_]+\}$")


@pytest.fixture(scope="module")
def services() -> dict:
    return load_compose()["services"]


def test_only_caddy_publishes_ports(services):
    assert services["caddy"]["ports"] == ["80:80", "443:443"]
    for name, svc in services.items():
        if name in ("caddy", "prometheus", "grafana", "alertmanager"):
            continue
        assert "ports" not in svc, f"{name} publishes ports"
    for name in ("prometheus", "grafana", "alertmanager"):
        assert services[name]["ports"], name
        assert all(str(p).startswith("127.0.0.1:") for p in services[name]["ports"]), name


def test_every_service_is_bounded(services):
    for name, svc in services.items():
        # Refusing an undersized training host must not create an endless restart loop.
        expected = "on-failure:3" if name == "release-worker" else "unless-stopped"
        assert svc["restart"] == expected, name
        assert svc.get("mem_limit"), f"{name} has no memory limit"
        if name in MEMORY:
            assert svc["mem_limit"] == MEMORY[name], name
        check = svc.get("healthcheck")
        assert check, f"{name} has no healthcheck"
        assert not check.get("disable"), f"{name} disables its healthcheck"
        assert svc["logging"] == {
            "driver": "json-file",
            "options": {"max-size": "10m", "max-file": "3"},
        }, name
    assert "--check" in services["worker"]["healthcheck"]["test"]


def test_images_are_pinned(services):
    for name, svc in services.items():
        image = svc["image"]
        if name in APP_IMAGES:
            assert image == APP_IMAGES[name], name
            continue
        assert ":" in image, f"{name}: {image} has no tag"
        assert not image.endswith(":latest"), f"{name}: {image}"


def test_production_env_without_inline_secrets(services):
    for name in ("backend", "worker"):
        assert services[name]["environment"]["APP_ENV"] == "production", name
    for name, svc in services.items():
        for key, value in (svc.get("environment") or {}).items():
            if SECRET_KEY.search(key) and key != "FIREBASE_CREDENTIALS_PATH":
                assert VAR_REF.match(str(value)), f"{name}.{key} is not a ${{VAR}} reference"


def test_backend_counts_both_proxies(services):
    # Caddy adds the client to X-Forwarded-For and nginx adds Caddy: the client
    # is two hops back, or every visitor shares one rate limit.
    for name in ("backend", "worker"):
        assert services[name]["environment"]["TRUSTED_PROXY_COUNT"] == "2", name


def test_optional_services_are_profiled(services):
    assert services["release-worker"]["profiles"] == ["model-release"]
    assert services["prometheus"]["profiles"] == ["monitoring"]
    assert services["grafana"]["profiles"] == ["monitoring"]
    for name, svc in services.items():
        if name not in (
            "release-worker",
            "prometheus",
            "grafana",
            "alertmanager",
            "node-exporter",
            "postgres-exporter",
            "redis-exporter",
        ):
            assert "profiles" not in svc, name


def test_redis_requires_password(services):
    command = " ".join(services["redis"]["command"])
    assert "requirepass" in command
    assert "appendonly yes" in command
    # The password stays an environment variable inside the container, so it
    # never shows in `ps` or in the container's recorded command.
    assert "$$REDIS_PASSWORD" in command
    assert services["redis"]["environment"]["REDIS_PASSWORD"] == "${REDIS_PASSWORD}"


def _site_block(caddyfile: str) -> str:
    match = re.search(r"^\{\$SANKET_DOMAIN\}\s*\{(.*)^\}", caddyfile, re.M | re.S)
    assert match, "no {$SANKET_DOMAIN} site block"
    return match.group(1)


def test_caddy_proxies_only_frontend():
    caddyfile = (ORACLE_PATH / "Caddyfile").read_text(encoding="utf-8")
    block = _site_block(caddyfile)
    targets = re.findall(r"reverse_proxy\s+(?:@\w+\s+)?(\S+)", block)
    assert targets == ["frontend:8080"]


def test_caddy_keeps_the_ml_api_off_the_internet():
    # nginx forwards /ml/* to the ML API for single-host dev; production
    # answers 404 for it before anything is proxied.
    block = _site_block((ORACLE_PATH / "Caddyfile").read_text(encoding="utf-8"))
    assert re.search(r"@internal\s+path\s+/ml\s+/ml/\*", block)
    assert re.search(r"respond\s+@internal\s+404", block)


def test_error_tracking_reaches_every_app_process(services):
    # One optional DSN for the API, its worker and the ML API; empty means off.
    for name in ("backend", "worker"):
        assert services[name]["environment"]["SENTRY_DSN"] == "${SENTRY_DSN}", name
    ml_env = services["ml-api"]["environment"]
    assert ml_env["ML_SENTRY_DSN"] == "${SENTRY_DSN}"
    assert ml_env["ML_ENVIRONMENT"] == "production"


def test_rehearsal_override_stays_local():
    folder = ORACLE_PATH / "rehearsal"
    override = yaml.safe_load((folder / "compose.override.yml").read_text(encoding="utf-8"))
    services = override["services"]
    assert services["caddy"]["environment"]["SANKET_DOMAIN"] == "sanket.localhost"
    for name in ("backend", "worker"):
        assert services[name]["environment"]["APP_ENV"] == "staging", name
    for service in services.values():
        assert "ports" not in service
        assert "image" not in service
    caddyfile = (folder / "Caddyfile").read_text(encoding="utf-8")
    assert "\ttls internal\n" in caddyfile
    assert "reverse_proxy frontend:8080" in caddyfile
    assert "respond @internal 404" in caddyfile


def test_oracle_resource_limits(services):
    for name, interval in [
        ("postgres", "120s"),
        ("worker", "90s"),
        ("backend", "30s"),
        ("ml-api", "60s"),
    ]:
        assert services[name]["stop_grace_period"] == interval
    for key in ("OMP_NUM_THREADS", "MKL_NUM_THREADS"):
        assert services["ml-api"]["environment"][key] == "1"
    assert "MemTotal" in str(services["release-worker"]["command"])


def test_release_monitoring(services):
    env = services["release-worker"]["environment"]
    assert env["ML_SENTRY_DSN"] == services["ml-api"]["environment"]["ML_SENTRY_DSN"]
    assert env["ML_ENVIRONMENT"] == "production"


def test_monitoring_delivers_and_scrapes(services):
    monitoring = ORACLE_PATH / "monitoring"
    prom = yaml.safe_load((monitoring / "prometheus.yml").read_text())
    assert prom["alerting"]["alertmanagers"][0]["static_configs"][0]["targets"] == [
        "alertmanager:9093"
    ]
    jobs = {job["job_name"]: job for job in prom["scrape_configs"]}
    for name in ["backend", "ml-api"]:
        assert jobs[name]["authorization"]["credentials_file"].endswith("metrics_token")
    assert {"postgres", "redis", "node", "caddy"} <= set(jobs)
    rules = yaml.safe_load((monitoring / "alerts.yml").read_text())
    assert len(rules["groups"][0]["rules"]) >= 11
    assert "url_file" in (monitoring / "alertmanager.yml").read_text()
    for name in ["alertmanager", "node-exporter", "postgres-exporter", "redis-exporter"]:
        assert services[name]["profiles"] == ["monitoring"]
    assert any("provisioning" in v for v in services["grafana"]["volumes"])
    assert (
        sum(
            int(s["mem_limit"].rstrip("m"))
            for name, s in services.items()
            if name != "release-worker"
        )
        < 11776
    )


def test_infrastructure_digests(services):
    for name, service in services.items():
        if name not in APP_IMAGES:
            assert re.search(r"@sha256:[a-f0-9]{64}$", service["image"])
    assert "maxmemory-policy noeviction" in str(services["redis"]["command"])
