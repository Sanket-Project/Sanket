from __future__ import annotations

import json
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import text

ADMIN = "/api/v1/release-admin"
VERSION = "2026-11-16-" + "a" * 32


class Queue:
    def __init__(self):
        self.jobs = set()
        self.available = True

    async def enqueue_job(self, name, job_id, tenant_id, attempt, *, _queue_name, _job_id):
        if not self.available:
            raise ConnectionError("private Redis diagnostics")
        self.jobs.add((name, job_id, tenant_id, attempt, _queue_name, _job_id))


def train(**overrides):
    return {
        "kind": "train",
        "horizon_weeks": 26,
        "idempotency_key": str(uuid4()),
        "reason": "new_evidence",
        **overrides,
    }


async def owner_headers(client, db_session, tenant):
    row = (
        await db_session.execute(
            text("""
        UPDATE users SET role='owner' WHERE tenant_id=:tenant RETURNING email
    """),
            {"tenant": tenant},
        )
    ).one()
    slug = await db_session.scalar(
        text("SELECT slug FROM tenants WHERE id=:tenant"), {"tenant": tenant}
    )
    await db_session.commit()
    response = await client.post(
        "/api/v1/auth/dev-login",
        json={
            "email": row.email,
            "password": "GoodPass123!",
            "tenant_slug": slug,
        },
    )
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


@pytest.mark.asyncio
async def test_admin_reads_require_current_workspace_role(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    response = await client.get(f"{ADMIN}/overview", headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()["scope"] == {"tenant_id": str(tenant), "industry": "fashion"}
    assert response.json()["services"]
    assert (await client.get(f"{ADMIN}/models")).status_code == 401
    await db_session.execute(
        text("UPDATE users SET role='viewer' WHERE tenant_id=:tenant"), {"tenant": tenant}
    )
    await db_session.commit()
    for endpoint in ("overview", "jobs", "models", "lineage", "audits"):
        assert (await client.get(f"{ADMIN}/{endpoint}", headers=headers)).status_code == 403
    assert (await client.post(f"{ADMIN}/jobs", headers=headers, json=train())).status_code == 403


@pytest.mark.asyncio
async def test_queued_jobs_replay_and_foreign_ids_are_denied(
    client, signed_in_workspace, app_role_db, monkeypatch
):
    tenant, headers = await signed_in_workspace()
    _, other = await signed_in_workspace("electronics")
    queue = Queue()
    app = client._transport.app
    monkeypatch.setattr(app.state, "arq", queue)
    monkeypatch.setattr(app.state, "db", app_role_db)

    command = train()
    first = await client.post(f"{ADMIN}/jobs", headers=headers, json=command)
    assert first.status_code == 202, first.text
    job_id = first.json()["id"]
    repeated = await client.post(f"{ADMIN}/jobs", headers=headers, json=command)
    assert repeated.status_code == 202
    assert repeated.json()["id"] == job_id
    assert len(queue.jobs) == 1
    assert next(iter(queue.jobs))[:5] == (
        "run_model_release",
        job_id,
        str(tenant),
        1,
        "sanket:release",
    )
    changed = await client.post(
        f"{ADMIN}/jobs", headers=headers, json={**command, "kind": "evaluate"}
    )
    assert changed.status_code == 409
    assert (await client.post(f"{ADMIN}/jobs", headers=headers, json=train())).status_code == 409
    assert (await client.get(f"{ADMIN}/jobs", headers=other)).json()["jobs"] == []
    retry = {"idempotency_key": str(uuid4()), "reason": "recover_failure"}
    assert (
        await client.post(f"{ADMIN}/jobs/{job_id}/retry", headers=other, json=retry)
    ).status_code == 404


@pytest.mark.asyncio
async def test_queue_outage_leaves_recoverable_job(client, signed_in_workspace, monkeypatch):
    _, headers = await signed_in_workspace()
    queue = Queue()
    queue.available = False
    monkeypatch.setattr(client._transport.app.state, "arq", queue)
    payload = train()
    error = await client.post(f"{ADMIN}/jobs", headers=headers, json=payload)
    assert error.status_code == 503
    assert "diagnostics" not in error.text
    listing = await client.get(f"{ADMIN}/jobs", headers=headers)
    assert listing.json()["jobs"][0]["status"] == "queued"
    queue.available = True
    recovered = await client.post(f"{ADMIN}/jobs", headers=headers, json=payload)
    assert recovered.status_code == 202
    assert recovered.json()["id"] == listing.json()["jobs"][0]["id"]
    assert len(queue.jobs) == 1


@pytest.mark.asyncio
async def test_worker_lease_expiry_can_retry_and_preserves_old_attempt(
    client, db_session, signed_in_workspace, monkeypatch
):
    tenant, headers = await signed_in_workspace()
    queue = Queue()
    monkeypatch.setattr(client._transport.app.state, "arq", queue)
    first = await client.post(f"{ADMIN}/jobs", headers=headers, json=train())
    job_id = first.json()["id"]
    await db_session.execute(
        text("""
        UPDATE model_release_jobs SET status='running', attempt=1,
            lease_expires_at=now()-interval '1 second' WHERE tenant_id=:tenant
    """),
        {"tenant": tenant},
    )
    await db_session.commit()
    failed = await client.get(f"{ADMIN}/jobs", headers=headers)
    assert failed.json()["jobs"][0]["error_code"] == "worker_interrupted"
    command = {"idempotency_key": str(uuid4()), "reason": "recover_interrupted"}
    retried = await client.post(f"{ADMIN}/jobs/{job_id}/retry", headers=headers, json=command)
    assert retried.status_code == 202, retried.text
    assert retried.json()["id"] != job_id
    again = await client.post(f"{ADMIN}/jobs/{job_id}/retry", headers=headers, json=command)
    assert again.json()["id"] == retried.json()["id"]
    assert len(queue.jobs) == 2


@pytest.mark.asyncio
async def test_owner_promotion_rechecks_artifact_and_audits_rollback(
    client, db_session, signed_in_workspace, monkeypatch
):
    tenant, admin = await signed_in_workspace()
    command = {
        "idempotency_key": str(uuid4()),
        "reason": "model_validation",
        "expected_active_version": None,
        "version": VERSION,
    }
    # Checked before owner_headers promotes this same member: the database
    # role, not the token's, decides access (production remediation P1-3).
    assert (await client.post(f"{ADMIN}/promote", headers=admin, json=command)).status_code == 403
    owner = await owner_headers(client, db_session, tenant)
    other_tenant, _ = await signed_in_workspace()
    await db_session.execute(
        text("""
        INSERT INTO model_release_jobs (tenant_id, industry, kind, status, horizon_weeks, artifact_version, report)
        VALUES (:tenant, 'fashion', 'train', 'succeeded', 26, :version, '{"promotable": true}')
    """),
        {"tenant": other_tenant, "version": VERSION},
    )
    await db_session.commit()
    assert (await client.post(f"{ADMIN}/promote", headers=owner, json=command)).status_code == 404
    await db_session.execute(
        text("""
        INSERT INTO model_release_jobs (tenant_id, industry, kind, status, horizon_weeks, artifact_version, report)
        VALUES (:tenant, 'fashion', 'train', 'succeeded', 26, :version, '{"promotable": true}')
    """),
        {"tenant": tenant, "version": VERSION},
    )
    await db_session.commit()
    valid = False
    checks = []

    def verify(request):
        checks.append(json.loads(request.content))
        assert request.url.path == "/internal/releases/verify"
        if not valid:
            return httpx.Response(409, json={"detail": "private diagnostic"})
        return httpx.Response(
            200, json={"version": VERSION, "horizon_weeks": 26, "report": {"promotable": True}}
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(verify)) as ml:
        monkeypatch.setattr(client._transport.app.state, "http", ml)
        rejected = await client.post(f"{ADMIN}/promote", headers=owner, json=command)
        assert rejected.status_code == 409
        assert "diagnostic" not in rejected.text
        valid = True
        promoted = await client.post(f"{ADMIN}/promote", headers=owner, json=command)
        assert promoted.status_code == 200, promoted.text
        assert promoted.json()["active_version"] == VERSION
        changed = text("SELECT changed_at FROM forecast_input_changes WHERE tenant_id=:tenant")
        promoted_revision = await db_session.scalar(changed, {"tenant": tenant})
        assert promoted_revision is not None
        stale_click = await client.post(
            f"{ADMIN}/promote", headers=owner, json={**command, "idempotency_key": str(uuid4())}
        )
        assert stale_click.status_code == 409
        assert (
            await client.post(f"{ADMIN}/promote", headers=owner, json=command)
        ).json() == promoted.json()
        assert await db_session.scalar(changed, {"tenant": tenant}) == promoted_revision
        rollback = {
            "idempotency_key": str(uuid4()),
            "reason": "performance_regression",
            "expected_active_version": VERSION,
        }
        rolled_back = await client.post(f"{ADMIN}/rollback", headers=owner, json=rollback)
    assert rolled_back.status_code == 200
    assert rolled_back.json()["active_version"] is None
    assert await db_session.scalar(changed, {"tenant": tenant}) > promoted_revision
    assert (
        checks
        == [
            {
                "tenant_id": str(tenant),
                "industry": "fashion",
                "version": VERSION,
                "horizon_weeks": 26,
            }
        ]
        * 2
    )
    rows = (
        await db_session.execute(
            text("""
        SELECT action, old_value, new_value FROM audit_log WHERE tenant_id=:tenant
        AND entity_type='model_release' ORDER BY id
    """),
            {"tenant": tenant},
        )
    ).all()
    assert [row.action for row in rows] == ["model_release.promote", "model_release.rollback"]
    assert rows[1].old_value["active_version"] == VERSION
    assert rows[1].new_value["reason"] == "performance_regression"


@pytest.mark.asyncio
async def test_csv_failure_records_only_permitted_metadata(client, signed_in_workspace):
    _, headers = await signed_in_workspace()
    _, other = await signed_in_workspace()
    rejected = await client.post(
        "/api/v1/roi/working-capital-audit",
        headers=headers,
        files={"file": ("private-file-name.csv", b"customer-content", "text/csv")},
    )
    assert rejected.status_code == 422
    response = await client.get(f"{ADMIN}/audits", headers=headers)
    assert response.status_code == 200, response.text
    audit = response.json()["audits"][0]
    assert audit["status"] == "failed"
    assert audit["elapsed_ms"] >= 0
    assert audit["upload_bytes"] == len(b"customer-content")
    assert "customer-content" not in response.text
    assert "private-file-name" not in response.text
    assert (await client.get(f"{ADMIN}/audits", headers=other)).json()["audits"] == []
