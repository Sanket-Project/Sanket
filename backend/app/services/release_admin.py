"""Access staged release state through the same scoped session as forecasts."""

# ruff: noqa: S608
# SQL interpolation is limited to static fragments. All request values are bound.

from __future__ import annotations

import asyncio
import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID

import httpx
import structlog
from fastapi import HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models.enums import IndustryCode
from app.services.audit import record
from app.services.industry_config import resolve_effective_config

log = structlog.get_logger(__name__)
RELEASE_QUEUE = "sanket:release"
MAX_TRAINING_HORIZON = 26
SCOPE = "tenant_id=:tenant AND industry=CAST(:industry AS industry_code)"
JOB_FIELDS = "id, kind, status, created_at, updated_at, attempt, horizon_weeks, error_code, artifact_version, report"
Reason = Literal[
    "new_evidence",
    "scheduled_review",
    "recover_interrupted",
    "recover_failure",
    "performance_regression",
    "incident_recovery",
    "model_validation",
    "operator_request",
]


class Command(BaseModel):
    model_config = ConfigDict(extra="forbid")

    idempotency_key: UUID
    reason: Reason


class QueueCommand(Command):
    kind: Literal["train", "evaluate"]
    horizon_weeks: int = Field(ge=2, le=MAX_TRAINING_HORIZON, strict=True)


class ActivationCommand(Command):
    expected_active_version: str | None = Field(pattern=r"^\d{4}-\d{2}-\d{2}-[a-f0-9]{32}$")


class PromoteCommand(ActivationCommand):
    version: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}-[a-f0-9]{32}$")


@dataclass(frozen=True)
class Scope:
    tenant: UUID
    industry: str
    actor: UUID

    @property
    def params(self) -> dict:
        return {"tenant": self.tenant, "industry": self.industry}

    def session(self, request: Request):
        return request.app.state.db.session(str(self.tenant))


async def check_industry(request: Request, scope: Scope) -> None:
    async with scope.session(request) as session:
        industry = await session.scalar(
            text("SELECT industry::text FROM tenants WHERE id=:tenant"), scope.params
        )
    if industry != scope.industry:
        raise HTTPException(403, "Workspace industry has changed. Sign in again.")


async def _lock_scope(session: AsyncSession, scope: Scope) -> None:
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:scope, 0))"),
        {
            "scope": f"model-release:{scope.tenant}:{scope.industry}",
        },
    )


async def _state(session: AsyncSession, scope: Scope) -> dict:
    row = (
        (
            await session.execute(
                text(f"""SELECT active_version, previous_version, updated_at
        FROM model_release_state WHERE {SCOPE}"""),
                scope.params,
            )
        )
        .mappings()
        .first()
    )
    return (
        dict(row) if row else {"active_version": None, "previous_version": None, "updated_at": None}
    )


async def _job(session: AsyncSession, scope: Scope, job_id: UUID) -> dict:
    row = (
        (
            await session.execute(
                text(f"""SELECT {JOB_FIELDS}, lease_expires_at
        FROM model_release_jobs WHERE {SCOPE} AND id=:id FOR UPDATE"""),
                {**scope.params, "id": job_id},
            )
        )
        .mappings()
        .first()
    )
    if row is None:
        raise HTTPException(404, "Release job not found")
    return dict(row)


def _fingerprint(action: str, command: Command, job_id: UUID | None = None) -> str:
    command_data = command.model_dump_json(exclude={"idempotency_key"})
    return hashlib.sha256(f"{action}:{job_id}:{command_data}".encode()).hexdigest()


async def _replay(
    session: AsyncSession, scope: Scope, command: Command, fingerprint: str
) -> dict | None:
    row = (
        await session.execute(
            text(f"""SELECT fingerprint, result FROM model_release_commands
        WHERE {SCOPE} AND actor_id=:actor AND idempotency_key=:key"""),
            {
                **scope.params,
                "actor": scope.actor,
                "key": command.idempotency_key,
            },
        )
    ).one_or_none()
    if row and row.fingerprint != fingerprint:
        raise HTTPException(409, "That request key already belongs to another release action")
    return row.result if row else None


async def _save_command(
    session: AsyncSession, scope: Scope, command: Command, fingerprint: str, result: dict
) -> None:
    await session.execute(
        text("""INSERT INTO model_release_commands
        (tenant_id, industry, actor_id, idempotency_key, fingerprint, result)
        VALUES (:tenant, CAST(:industry AS industry_code), :actor, :key, :fingerprint, CAST(:result AS jsonb))"""),
        {
            **scope.params,
            "actor": scope.actor,
            "key": command.idempotency_key,
            "fingerprint": fingerprint,
            "result": json.dumps(result),
        },
    )


async def _audit_action(
    session: AsyncSession,
    scope: Scope,
    action: str,
    entity: str,
    entity_id: str | None,
    command: Command,
    old: dict | None,
    new: dict,
) -> None:
    await record(
        session,
        tenant_id=scope.tenant,
        industry=IndustryCode(scope.industry),
        user_id=scope.actor,
        action=f"model_release.{action}",
        entity_type=entity,
        entity_id=entity_id,
        old_value=old,
        new_value={**new, "reason": command.reason},
        strict=True,
    )


async def _retire_expired(session: AsyncSession, scope: Scope) -> None:
    await session.execute(
        text(f"""UPDATE model_release_jobs SET status='failed', error_code='worker_interrupted',
        lease_expires_at=NULL, updated_at=now() WHERE {SCOPE} AND status='running' AND lease_expires_at <= now()"""),
        scope.params,
    )


async def _new_job(session: AsyncSession, scope: Scope, kind: str, horizon: int) -> dict:
    row = (
        (
            await session.execute(
                text(f"""INSERT INTO model_release_jobs
        (tenant_id, industry, kind, status, horizon_weeks)
        VALUES (:tenant, CAST(:industry AS industry_code), :kind, 'queued', :horizon)
        ON CONFLICT (tenant_id, industry) WHERE status IN ('queued','running') DO NOTHING
        RETURNING {JOB_FIELDS}"""),
                {**scope.params, "kind": kind, "horizon": horizon},
            )
        )
        .mappings()
        .first()
    )
    if row is None:
        raise HTTPException(409, "There is already a release job in progress for this workspace")
    return dict(row)


async def _dispatch(request: Request, scope: Scope, job: dict) -> dict:
    if job["status"] != "queued":
        return job
    queue = getattr(request.app.state, "arq", None)
    job_id = str(job["id"])
    attempt = job["attempt"] + 1
    try:
        if queue is None:
            raise ConnectionError
        async with asyncio.timeout(3):
            await queue.enqueue_job(
                "run_model_release",
                job_id,
                str(scope.tenant),
                attempt,
                _queue_name=RELEASE_QUEUE,
                _job_id=f"model-release:{job_id}:{attempt}",
            )
    except Exception as exc:
        async with scope.session(request) as session:
            await session.execute(
                text(f"""UPDATE model_release_jobs SET error_code='queue_unavailable', updated_at=now()
                WHERE {SCOPE} AND id=:id AND status='queued'"""),
                {**scope.params, "id": job["id"]},
            )
        log.warning("model_release.dispatch_unavailable", error_type=type(exc).__name__)
        raise HTTPException(
            503, "The job was saved. Retry it when the release queue is available."
        ) from exc

    if job["error_code"] == "queue_unavailable":
        async with scope.session(request) as session:
            await session.execute(
                text(f"""UPDATE model_release_jobs SET error_code=NULL, updated_at=now()
                WHERE {SCOPE} AND id=:id AND status='queued' AND error_code='queue_unavailable'"""),
                {**scope.params, "id": job["id"]},
            )
        job["error_code"] = None
    return job


async def queue_job(
    request: Request, scope: Scope, command: Command, retry_id: UUID | None = None
) -> dict:
    action = "retry" if retry_id else "queue"
    fingerprint = _fingerprint(action, command, retry_id)
    async with scope.session(request) as session:
        await _lock_scope(session, scope)
        replay = await _replay(session, scope, command, fingerprint)
        if replay:
            job = await _job(session, scope, UUID(replay["id"]))
        else:
            await _retire_expired(session, scope)
            previous = await _job(session, scope, retry_id) if retry_id else None
            if previous is None:
                assert isinstance(command, QueueCommand)
                job = await _new_job(session, scope, command.kind, command.horizon_weeks)
            elif previous["status"] == "queued":
                job = previous
            elif previous["status"] == "failed":
                job = await _new_job(session, scope, previous["kind"], previous["horizon_weeks"])
            else:
                raise HTTPException(409, "Only queued or failed release jobs can be retried")
            old = {"id": str(retry_id), "status": previous["status"]} if previous else None
            await _audit_action(
                session,
                scope,
                action,
                "model_release_job",
                str(job["id"]),
                command,
                old,
                {
                    "status": job["status"],
                    "kind": job["kind"],
                    "horizon_weeks": job["horizon_weeks"],
                },
            )
            await _save_command(session, scope, command, fingerprint, {"id": str(job["id"])})
    job.pop("lease_expires_at", None)
    return await _dispatch(request, scope, job)


async def _verify(request: Request, scope: Scope, version: str, horizon: int) -> bool:
    settings = get_settings()
    try:
        response = await request.app.state.http.post(
            f"{settings.ml_api_url.rstrip('/')}/internal/releases/verify",
            headers={"Authorization": f"Bearer {settings.ml_service_token_effective}"},
            timeout=10,
            json={
                "tenant_id": str(scope.tenant),
                "industry": scope.industry,
                "version": version,
                "horizon_weeks": horizon,
            },
        )
        if response.status_code in (404, 409, 422):
            return False
        response.raise_for_status()
        payload = response.json()
        return (
            payload["version"] == version
            and payload["horizon_weeks"] >= horizon
            and payload["report"]["promotable"] is True
        )
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(503, "The model service could not verify this release") from exc


async def activate(request: Request, scope: Scope, command: ActivationCommand) -> dict:
    promoting = isinstance(command, PromoteCommand)
    action = "promote" if promoting else "rollback"
    fingerprint = _fingerprint(action, command)
    async with scope.session(request) as session:
        await _lock_scope(session, scope)
        replay = await _replay(session, scope, command, fingerprint)
        if replay is not None:
            return replay
        current = await _state(session, scope)
        horizon = (
            await resolve_effective_config(session, scope.tenant, scope.industry)
        ).effective_horizon
        active = current["active_version"]
        if active != command.expected_active_version:
            raise HTTPException(
                409, "The active version changed. Refresh and review the release again."
            )
        reason = None
        if isinstance(command, PromoteCommand):
            target = command.version
            found = await session.scalar(
                text(f"""SELECT horizon_weeks FROM model_release_jobs
                WHERE {SCOPE} AND status='succeeded' AND kind='train' AND artifact_version=:version"""),
                {**scope.params, "version": target},
            )
            if found is None:
                raise HTTPException(404, "Signed release candidate not found")
            if found < horizon:
                raise HTTPException(
                    409, f"This workspace requires a candidate evaluated for {horizon} weeks"
                )
            if not await _verify(request, scope, target, horizon):
                raise HTTPException(
                    409, "The candidate does not satisfy the current model release gate"
                )
            if target == active:
                raise HTTPException(409, "This version is already active")
        else:
            if active is None:
                raise HTTPException(409, "Chronos-2 is already active")
            target = current["previous_version"]
            if target is not None:
                try:
                    if horizon > MAX_TRAINING_HORIZON or not await _verify(
                        request, scope, target, horizon
                    ):
                        target, reason = None, "previous_version_ineligible"
                except HTTPException:
                    target, reason = None, "previous_version_unverifiable"
            else:
                reason = "no_previous_version"

        updated_at = await session.scalar(
            text("""INSERT INTO model_release_state
            (tenant_id, industry, active_version, previous_version)
            VALUES (:tenant, CAST(:industry AS industry_code), :active, :previous)
            ON CONFLICT (tenant_id, industry) DO UPDATE SET active_version=EXCLUDED.active_version,
                previous_version=EXCLUDED.previous_version, updated_at=now() RETURNING updated_at"""),
            {**scope.params, "active": target, "previous": active},
        )
        # Forecast refresh already checks this revision before reusing a saved run.
        # Move the revision atomically with the release pointer and its audit entry.
        await session.execute(
            text("""INSERT INTO forecast_input_changes (tenant_id, industry, changed_at)
            VALUES (:tenant, CAST(:industry AS industry_code), clock_timestamp())
            ON CONFLICT (tenant_id, industry) DO UPDATE SET changed_at=clock_timestamp()"""),
            scope.params,
        )
        result = {
            "active_version": target,
            "previous_version": active,
            "updated_at": updated_at.isoformat(),
            "fallback_reason": reason,
        }
        old = {"active_version": active, "previous_version": current["previous_version"]}
        await _audit_action(session, scope, action, "model_release", target, command, old, result)
        await _save_command(session, scope, command, fingerprint, result)
        return result


async def _health(request: Request, observed_at: datetime) -> list[dict]:
    settings = get_settings()
    queue = getattr(request.app.state, "arq", None)

    async def redis_status(key: str | None = None) -> str:
        if queue is None:
            return "unavailable"
        try:
            async with asyncio.timeout(2):
                ready = await queue.exists(key) if key else await queue.ping()
            return "ready" if ready else "unavailable"
        except Exception:
            return "unavailable"

    async def ml_status() -> str:
        try:
            response = await request.app.state.http.get(
                f"{settings.ml_api_url.rstrip('/')}/health", timeout=2
            )
            if response.is_success:
                details = response.json()
                return (
                    "ready"
                    if isinstance(details, dict) and details.get("chronos_preloaded") is True
                    else "degraded"
                )
        except (httpx.HTTPError, ValueError):
            pass
        return "unavailable"

    ml, redis, forecasts, releases = await asyncio.gather(
        ml_status(),
        redis_status(),
        redis_status("arq:queue:health-check"),
        redis_status(RELEASE_QUEUE + ":health-check"),
    )
    return [
        {"name": name, "status": status, "observed_at": observed_at, "scope": "environment"}
        for name, status in (
            ("Backend", "ready"),
            ("PostgreSQL", "ready"),
            ("ML inference", ml),
            ("Redis", redis),
            ("Forecast worker", forecasts),
            ("Release worker", releases),
        )
    ]


async def overview(request: Request, scope: Scope) -> dict:
    now = datetime.now(UTC)
    async with scope.session(request) as session:
        state = await _state(session, scope)
        horizon = (
            await resolve_effective_config(session, scope.tenant, scope.industry)
        ).effective_horizon
        freshness = (
            (
                await session.execute(
                    text(f"""SELECT min(sale_time) AS history_start,
            max(sale_time) AS history_through, count(DISTINCT sku_id) AS sku_count,
            count(in_stock) AS availability_rows, count(*) AS history_rows
            FROM historical_sales WHERE {SCOPE} AND sale_time >= now() - interval '156 weeks'"""),
                    scope.params,
                )
            )
            .mappings()
            .one()
        )
        queue = (
            (
                await session.execute(
                    text(f"""SELECT count(*) FILTER (WHERE status='queued') AS queued,
            count(*) FILTER (WHERE status='running' AND lease_expires_at > now()) AS running,
            count(*) FILTER (WHERE status='failed' OR (status='running' AND lease_expires_at <= now())) AS failed
            FROM model_release_jobs WHERE {SCOPE}
                AND (status IN ('queued', 'running') OR updated_at >= now() - interval '7 days')"""),
                    scope.params,
                )
            )
            .mappings()
            .one()
        )
    settings = get_settings()
    services = await _health(request, now)
    return {
        "environment": settings.app_env,
        "build_version": settings.git_sha or None,
        "observed_at": now,
        "scope": {"tenant_id": scope.tenant, "industry": scope.industry},
        "services": services,
        "queue": dict(queue),
        "freshness": dict(freshness),
        "fallback": "Chronos-2",
        "serving_horizon_weeks": horizon,
        **state,
    }


async def list_jobs(request: Request, scope: Scope) -> dict:
    async with scope.session(request) as session:
        horizon = (
            await resolve_effective_config(session, scope.tenant, scope.industry)
        ).effective_horizon
        rows = (
            (
                await session.execute(
                    text(f"""SELECT {JOB_FIELDS},
            status='running' AND lease_expires_at <= now() AS interrupted FROM model_release_jobs
            WHERE {SCOPE} ORDER BY created_at DESC, id DESC LIMIT 50"""),
                    scope.params,
                )
            )
            .mappings()
            .all()
        )
    jobs = []
    for row in rows:
        job = dict(row)
        if job.pop("interrupted"):
            job.update(status="failed", error_code="worker_interrupted")
        jobs.append(job)
    return {"jobs": jobs, "serving_horizon_weeks": horizon}


async def list_models(request: Request, scope: Scope) -> dict:
    async with scope.session(request) as session:
        state = await _state(session, scope)
        horizon = (
            await resolve_effective_config(session, scope.tenant, scope.industry)
        ).effective_horizon
        rows = (
            (
                await session.execute(
                    text(f"""SELECT id, kind, artifact_version AS version, created_at,
            horizon_weeks, left(artifact_version, 10) AS trained_through, report
            FROM model_release_jobs WHERE {SCOPE} AND status='succeeded' AND report IS NOT NULL
            ORDER BY (artifact_version IS NOT NULL AND
                artifact_version IN (:active, :previous)) DESC NULLS LAST, created_at DESC, id DESC LIMIT 30"""),
                    {
                        **scope.params,
                        "active": state["active_version"],
                        "previous": state["previous_version"],
                    },
                )
            )
            .mappings()
            .all()
        )
    candidates = []
    for row in rows:
        report = row["report"]
        size_ok = row["horizon_weeks"] >= horizon
        gates = [
            *report.get("gate", ()),
            {
                "requirement": "serving_horizon",
                "passed": size_ok,
                "detail": f"Evaluated {row['horizon_weeks']} weeks. Workspace requires {horizon} weeks.",
            },
        ]
        result = {
            **report,
            "gate": gates,
            "promotable": report.get("promotable") is True and size_ok,
        }
        candidates.append({**row, "report": result})
    return {**state, "serving_horizon_weeks": horizon, "candidates": candidates}


async def lineage(request: Request, scope: Scope) -> dict:
    async with scope.session(request) as session:
        recommendations = (
            (
                await session.execute(
                    text(f"""SELECT id, created_at, run_id AS forecast_run_id, status
            FROM recommendations WHERE {SCOPE} ORDER BY created_at DESC, id DESC LIMIT 50"""),
                    scope.params,
                )
            )
            .mappings()
            .all()
        )
        linked_runs = [
            row["forecast_run_id"] for row in recommendations if row["forecast_run_id"] is not None
        ]
        forecasts = (
            (
                await session.execute(
                    text(f"""SELECT id, created_at, horizon_weeks,
            COALESCE(metrics->>'source', metrics->>'model') AS source, metrics->>'validation_status' AS validation_status,
            metrics->'model_lineage'->>'artifact_version' AS artifact_version,
            metrics->'model_lineage'->>'weights_revision' AS checkpoint_revision
            FROM forecast_runs WHERE {SCOPE} AND (id=ANY(CAST(:linked AS uuid[])) OR id IN (
                SELECT id FROM forecast_runs WHERE {SCOPE} ORDER BY created_at DESC, id DESC LIMIT 30
            )) ORDER BY created_at DESC, id DESC"""),
                    {**scope.params, "linked": linked_runs},
                )
            )
            .mappings()
            .all()
        )
    return {
        "forecasts": [dict(row) for row in forecasts],
        "recommendations": [dict(row) for row in recommendations],
    }


async def list_audits(request: Request, scope: Scope) -> list[dict[str, Any]]:
    async with scope.session(request) as session:
        rows = (
            (
                await session.execute(
                    text(f"""SELECT id, actor_id, created_at, completed_at,
            CASE WHEN status='running' AND created_at < now() - interval '10 minutes' THEN 'failed' ELSE status END AS status,
            CASE WHEN status='running' AND created_at < now() - interval '10 minutes' THEN 'worker_interrupted'
                ELSE error_code END AS error_code, upload_bytes, elapsed_ms, row_count, sku_count, report
            FROM working_capital_audit_runs WHERE {SCOPE} ORDER BY created_at DESC, id DESC LIMIT 50"""),
                    scope.params,
                )
            )
            .mappings()
            .all()
        )
    return [dict(row) for row in rows]
