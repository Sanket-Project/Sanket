"""The running build must be identifiable from outside.

Regression cover for the process failure behind docs/audit/03 liability 4:
two rounds of payment fixes were reviewed and signed off as shipped while the
running backend predated all of them. Nothing the reviewer could query would
have contradicted that. `git_sha` is what makes the claim falsifiable, so it
is tested like any other contract.
"""

from __future__ import annotations

import pytest

from app.config import Settings, get_settings
from tests.platform_fixtures import (  # noqa: F401
    customer_headers,
    make_operator,
    operator_headers,
    operator_tenant,
)


@pytest.mark.asyncio
async def test_health_reports_the_build_it_is_running(client):
    """/health must be answerable without a token — deploy smoke tests have none."""
    r = await client.get("/health")

    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert "git_sha" in body, "/health must expose the commit it was built from"
    assert isinstance(body["git_sha"], str)
    assert body["git_sha"], "git_sha must never be empty — use 'unknown' instead"


@pytest.mark.parametrize("status", [200, 503])
async def test_public_readiness(client, monkeypatch, status):
    import httpx

    calls = []

    async def probe(url, **kwargs):
        calls.append(url)
        return httpx.Response(status)

    monkeypatch.setattr(client._transport.app.state.http, "get", probe)
    r = await client.get("/api/v1/health")
    assert r.status_code == status
    assert calls == [f"{get_settings().ml_api_url}/ready"]


async def test_diagnostics_require_exact_token(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "ops_health_token", "probe")
    for value, expected in [("", 401), ("probeX", 401), ("probe", 200)]:
        r = await client.get("/health/detailed", headers={"X-Internal-Token": value})
        assert r.status_code == expected


async def test_diagnostics_check_platform_membership(client, customer_headers, operator_headers):  # noqa: F811 - pytest fixtures
    _, _, owner = await customer_headers("owner")
    sandbox = await client.post("/api/v1/auth/sandbox-session")
    assert sandbox.status_code == 200
    viewer = {"Authorization": f"Bearer {sandbox.json()['access_token']}"}
    _, operator = await operator_headers()
    for headers, expected in [(owner, 403), (viewer, 403), (operator, 200)]:
        r = await client.get("/health/detailed", headers=headers)
        assert r.status_code == expected


def test_git_sha_defaults_to_unknown_not_to_a_plausible_looking_value():
    """An unset GIT_SHA must be obviously absent, never mistakable for a real commit.

    A default like "0000000" or "" would render in the UI as though provenance
    were known. "unknown" is the honest answer and the frontend styles it as a
    warning.
    """
    assert Settings(git_sha="unknown").git_sha == "unknown"
    assert Settings().git_sha == "unknown"


# ── Liveness (production remediation 2026-12-15, P2-7) ──────────────────────
# Liveness and readiness both probed /health, which checks the database. A
# database blip therefore made Kubernetes restart every healthy API pod at
# once. /livez answers "is this process serving?" and nothing else.


@pytest.mark.asyncio
async def test_livez_does_not_touch_the_database(client, monkeypatch):
    async def database_down() -> bool:
        raise AssertionError("/livez must not query the database")

    monkeypatch.setattr(client._transport.app.state.db, "healthcheck", database_down)

    r = await client.get("/livez")

    assert r.status_code == 200
    assert r.json() == {"status": "alive"}


def test_probes_split_liveness_from_readiness():
    from pathlib import Path

    import yaml

    manifest = (
        Path(__file__).resolve().parents[2] / "infra" / "kubernetes" / "base" / "backend.yaml"
    )
    docs = [
        d
        for d in yaml.safe_load_all(manifest.read_text(encoding="utf-8"))
        if d and d.get("kind") == "Deployment"
    ]
    container = docs[0]["spec"]["template"]["spec"]["containers"][0]

    assert container["livenessProbe"]["httpGet"]["path"] == "/livez"
    assert container["readinessProbe"]["httpGet"]["path"] == "/health"
    assert container["livenessProbe"]["timeoutSeconds"] == 3
    assert container["readinessProbe"]["timeoutSeconds"] == 3
