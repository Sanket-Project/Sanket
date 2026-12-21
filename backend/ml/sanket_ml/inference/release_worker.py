"""Isolated ARQ worker for workspace training and evaluation."""
from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import UUID

import structlog
from arq.connections import RedisSettings
from sqlalchemy import text
from sqlalchemy.engine import Engine

from sanket_ml.config import get_ml_settings
from sanket_ml.data.loader import HistoricalSalesLoader
from sanket_ml.database import ml_engine
from sanket_ml.error_tracking import init_error_tracking
from sanket_ml.inference.service import InferenceService
from sanket_ml.inference.tenant_artifact import INDUSTRIES, publish_tenant_hybrid
from sanket_ml.training.release_evidence import insufficient_history_evidence, release_evidence
from sanket_ml.training.tenant_hybrid import InsufficientTrainingHistoryError
from sanket_ml.training.tenant_pipeline import DEFAULT_MODELS, NATIVE, build_tenant_hybrid

log = structlog.get_logger(__name__)
QUEUE_NAME = "sanket:release"
JOB_TIMEOUT_SECONDS = 1800
LEASE_SECONDS = JOB_TIMEOUT_SECONDS + 30


def _claim(engine: Engine, job_id: UUID, tenant_id: UUID, attempt: int) -> dict | None:
    with engine.begin() as conn:
        scope = {"job_id": str(job_id), "tenant_id": str(tenant_id), "attempt": attempt, "lease": LEASE_SECONDS}
        conn.execute(text("SELECT set_config('app.current_tenant_id', :tenant_id, true)"), scope)
        row = conn.execute(text("""
            UPDATE model_release_jobs SET status = 'running', attempt = :attempt, updated_at = CURRENT_TIMESTAMP,
                lease_expires_at = CURRENT_TIMESTAMP + (:lease * INTERVAL '1 second')
            WHERE id = :job_id AND tenant_id = :tenant_id AND status = 'queued' AND attempt = :attempt - 1
            RETURNING industry, kind, horizon_weeks
        """), scope).mappings().one_or_none()
        return dict(row) if row is not None else None


def _complete(engine: Engine, job_id: UUID, tenant_id: UUID, attempt: int, *,
              report: dict | None = None, artifact_version: str | None = None, error_code: str | None = None) -> None:
    with engine.begin() as conn:
        scope = {"job_id": str(job_id), "tenant_id": str(tenant_id), "attempt": attempt,
                 "status": "failed" if error_code else "succeeded", "error_code": error_code,
                 "report": None if report is None else json.dumps(report, allow_nan=False),
                 "artifact_version": artifact_version}
        conn.execute(text("SELECT set_config('app.current_tenant_id', :tenant_id, true)"), scope)
        conn.execute(text("""
            UPDATE model_release_jobs SET status = :status, updated_at = CURRENT_TIMESTAMP, lease_expires_at = NULL,
                error_code = :error_code, report = CAST(:report AS jsonb), artifact_version = :artifact_version
            WHERE id = :job_id AND tenant_id = :tenant_id AND attempt = :attempt AND status = 'running'
                AND lease_expires_at > CURRENT_TIMESTAMP
        """), scope)


async def _compute(tenant: UUID, industry: str, kind: str, horizon: int) -> dict:
    """Use a cancellable subprocess so a retry cannot share a worker with orphaned compute."""
    with TemporaryDirectory(prefix="sanket-release-") as directory:
        result = Path(directory) / "summary.json"
        process = await asyncio.create_subprocess_exec(
            sys.executable, "-m", "sanket_ml.inference.release_worker",
            str(tenant), industry, kind, str(horizon), str(result),
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL,
        )
        try:
            if await process.wait():
                raise RuntimeError("Model release subprocess failed")
        except asyncio.CancelledError:
            try:
                process.kill()
            except ProcessLookupError:
                pass
            await process.wait()
            raise
        return json.loads(result.read_text(encoding="utf-8"))


async def run_model_release(ctx: dict, job_id: str, tenant_id: str, expected_attempt: int) -> None:
    engine, job, tenant = ctx["engine"], UUID(job_id), UUID(tenant_id)
    scoped_job = await asyncio.to_thread(_claim, engine, job, tenant, expected_attempt)
    if scoped_job is None:
        return
    try:
        result = await _compute(tenant, scoped_job["industry"], scoped_job["kind"], scoped_job["horizon_weeks"])
    except asyncio.CancelledError:
        await asyncio.to_thread(_complete, engine, job, tenant, expected_attempt, error_code="worker_interrupted")
        raise
    except Exception as exc:
        log.warning("model_release.training_failed", error_type=type(exc).__name__)
        await asyncio.to_thread(_complete, engine, job, tenant, expected_attempt, error_code="training_unavailable")
        return
    await asyncio.to_thread(_complete, engine, job, tenant, expected_attempt, **result)


async def _startup(ctx: dict) -> None:
    settings = get_ml_settings()
    init_error_tracking(settings)
    if not settings.release_redis_url:
        raise RuntimeError("Configure ML_RELEASE_REDIS_URL before starting the release worker")
    try:
        await asyncio.to_thread(InferenceService(settings).assert_tenant_isolation)
    except Exception:
        raise RuntimeError("Release worker database role could not be verified") from None
    ctx["engine"] = ml_engine(settings)


async def _shutdown(ctx: dict) -> None:
    if engine := ctx.get("engine"):
        await asyncio.to_thread(engine.dispose)


def _redis_settings() -> RedisSettings:
    secret = get_ml_settings().release_redis_url
    return RedisSettings.from_dsn(secret.get_secret_value()) if secret else RedisSettings()


class WorkerSettings:
    redis_settings = _redis_settings()
    queue_name = QUEUE_NAME
    functions = [run_model_release]
    max_jobs = 1
    max_tries = 1
    health_check_interval = 15
    job_timeout = JOB_TIMEOUT_SECONDS
    keep_result = 0
    on_startup = _startup
    on_shutdown = _shutdown


def _train(tenant: UUID, industry: str, kind: str, horizon: int) -> dict:
    import torch

    settings = get_ml_settings()
    torch.set_num_threads(settings.torch_num_threads)
    panel = HistoricalSalesLoader(settings).load(tenant, industry, min_observations=1)
    models = DEFAULT_MODELS if settings.tenant_hybrid_timestral_enabled else (NATIVE,)
    try:
        artifact = build_tenant_hybrid(panel.data, settings, horizon=horizon, models=models)
    except InsufficientTrainingHistoryError:
        return {"report": insufficient_history_evidence(horizon)}

    report = release_evidence(artifact)
    if kind != "train" or not report["promotable"]:
        return {"report": report}
    try:
        location = publish_tenant_hybrid(settings, tenant, industry, artifact)
    except (ValueError, OSError):
        return {"report": report, "error_code": "candidate_storage_unavailable"}
    return {"report": report, "artifact_version": location.name}


def _main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tenant", type=UUID)
    parser.add_argument("industry", choices=INDUSTRIES)
    parser.add_argument("kind", choices=("train", "evaluate"))
    parser.add_argument("horizon", type=int, choices=range(2, 27))
    parser.add_argument("result", type=Path)
    args = parser.parse_args()
    result = _train(args.tenant, args.industry, args.kind, args.horizon)
    args.result.write_text(json.dumps(result, allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    _main()
