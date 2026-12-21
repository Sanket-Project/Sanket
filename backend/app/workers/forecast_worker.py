"""arq worker for durable, out-of-process hybrid forecast runs.

Run it alongside the API:

    cd backend
    .venv\\Scripts\\python.exe -m arq app.workers.forecast_worker.WorkerSettings

The worker holds its own Database engine, httpx client, and a publish-only
realtime manager (events are fanned out to WebSocket clients by the API
replicas that consume the same Redis pub/sub). Jobs survive an API restart
because they live in Redis until a worker picks them up.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

import httpx
import structlog
from arq.connections import RedisSettings
from pydantic import ValidationError
from sqlalchemy import update

# Side-effect import so SQLAlchemy registers every ORM model before any query.
import app.models  # noqa: F401
from app.config import get_settings
from app.core.database import Database
from app.models.trend import HybridForecastRun
from app.realtime.connection_manager import ConnectionManager
from app.schemas.trends import HybridForecastRequest
from app.services.hybrid_forecast import execute_hybrid_run
from app.services.notifications.weekly import run_weekly_summary
from app.services.persisted_forecasts import execute_baseline_refresh

log = structlog.get_logger(__name__)


async def run_baseline_forecast(ctx: dict, refresh_id: str, tenant_id: str) -> str:
    await execute_baseline_refresh(ctx, refresh_id, tenant_id)
    return refresh_id


async def run_company_trends(ctx: dict, tenant_id: str, industry_code: str) -> dict:
    from app.services.company_trends import refresh_company_interest

    return await refresh_company_interest(ctx["db"], tenant_id, industry_code)


async def run_hybrid_forecast(
    ctx: dict,
    run_id: str,
    tenant_id: str,
    industry_code: str,
    body_dict: dict,
) -> str:
    """arq task: compute a hybrid forecast and persist it to its run row."""
    try:
        body = HybridForecastRequest.model_validate(body_dict)
    except ValidationError:
        # Queued requests can outlive a deployment's request contract. Record a
        # terminal state rather than abandoning an indefinitely pending run or
        # exposing the rejected request's contents in a stored exception.
        async with ctx["db"].session(str(tenant_id)) as session:
            await session.execute(
                update(HybridForecastRun)
                .where(
                    HybridForecastRun.id == uuid.UUID(run_id),
                    HybridForecastRun.tenant_id == uuid.UUID(tenant_id),
                    HybridForecastRun.status.in_(("pending", "running")),
                )
                .values(
                    status="failed",
                    completed_at=datetime.now(UTC),
                    error="Queued forecast is incompatible with the current scenario-only policy; review and rerun it.",
                )
            )
        log.warning("forecast_worker.request_rejected", run_id=run_id)
        return run_id
    await execute_hybrid_run(
        db=ctx["db"],
        http_client=ctx["http"],
        realtime=ctx["realtime"],
        run_id=uuid.UUID(run_id),
        tenant_id=uuid.UUID(tenant_id),
        industry_code=industry_code,
        body=body,
    )
    return run_id


async def startup(ctx: dict) -> None:
    settings = get_settings()
    from app.core.error_tracking import init_error_tracking
    from app.core.logging import configure_logging

    configure_logging(settings)
    init_error_tracking(settings)
    ctx["db"] = Database(settings)
    from app.services.llm.client import ProviderClient
    from app.services.llm.policy import PolicyStore
    from app.services.llm.service import AIService
    from app.services.llm.state import AIState
    from app.services.llm.telemetry import Telemetry

    ctx["ai"] = AIService(
        settings,
        PolicyStore(ctx["db"]),
        AIState(ctx["redis"], settings),
        ProviderClient(settings),
        Telemetry(ctx["db"], settings),
    )
    ctx["http"] = httpx.AsyncClient(
        timeout=settings.ml_api_timeout_s,
        limits=httpx.Limits(max_keepalive_connections=10, max_connections=20),
    )
    realtime = ConnectionManager(redis_url=settings.redis_url)
    await realtime.connect_publisher()
    ctx["realtime"] = realtime
    log.info("forecast_worker.startup", ml_timeout_s=settings.ml_api_timeout_s)


async def shutdown(ctx: dict) -> None:
    await ctx["realtime"].shutdown()
    await ctx["ai"].aclose()
    await ctx["http"].aclose()
    await ctx["db"].close()
    log.info("forecast_worker.shutdown")


def _redis_settings() -> RedisSettings:
    settings = get_settings()
    if not settings.redis_url:
        raise RuntimeError(
            "REDIS_URL is required for the arq forecast worker. "
            "Set it in backend/.env (e.g. redis://localhost:6379/0) and run "
            "`docker compose up -d redis`."
        )
    return RedisSettings.from_dsn(settings.redis_url)


class WorkerSettings:
    """arq entrypoint — `arq app.workers.forecast_worker.WorkerSettings`."""

    functions = [run_hybrid_forecast, run_baseline_forecast, run_company_trends, run_weekly_summary]
    on_startup = startup
    on_shutdown = shutdown
    redis_settings = _redis_settings()
    # Chronos inference is slow; allow generous headroom before arq aborts a job.
    job_timeout = get_settings().forecast_job_timeout_s
    # CPU-only inference has a substantial per-job memory footprint.
    max_jobs = 1
    health_check_interval = 15
    keep_result = 3600
