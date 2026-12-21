"""SANKET ML Inference API.

Endpoints:
  GET  /health             — liveness probe + which zero-shot model is preloaded
  POST /forecast           — approved tenant hybrid or Chronos fallback
  POST /forecast/zero-shot — explicit zero-shot path, never touches artifacts

The Chronos pipeline is preloaded during FastAPI lifespan startup (controlled
by ML_CHRONOS_PRELOAD_ON_STARTUP) so the first request after boot is fast.
"""

from __future__ import annotations

import hmac
import re
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path
from typing import Literal

import structlog
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field, field_validator, model_validator

from sanket_ml.config import MLSettings, get_ml_settings
from sanket_ml.data.calendar import current_week_start
from sanket_ml.error_tracking import init_error_tracking
from sanket_ml.inference.audit import AuditForecastRequest, audit_forecasts
from sanket_ml.inference.guard import TenantInferenceBusyError
from sanket_ml.inference.service import InferenceService
from sanket_ml.inference.tenant_artifact import VERSION_PATTERN, load_tenant_hybrid
from sanket_ml.inference.tenant_forecast import tenant_hybrid_forecast
from sanket_ml.inference.throttle import ThrottleRejectionError, build_throttle
from sanket_ml.inference.zero_shot import (
    ZeroShotForecaster,
    chronos_loaded,
    get_chronos_pipeline,
)
from sanket_ml.training.release_evidence import release_evidence

log = structlog.get_logger(__name__)


# ──────────────────────────────────────────────────────────────────────────
# Schemas
# ──────────────────────────────────────────────────────────────────────────


class ForecastRequest(BaseModel):
    tenant_id: uuid.UUID
    industry: str = Field(pattern=r"^(fashion|electronics|pharma|agrocenter|hardware)$")
    horizon: int = Field(ge=1, le=104)
    artifact_path: str | None = None
    # Stable queue request identity, persisted for crash-safe retries.
    refresh_id: uuid.UUID | None = None

    # Zero-shot controls (only used if no trained artifact is found, or when
    # the caller forces the zero-shot path).
    force_zero_shot: bool = False
    zero_shot_model: Literal["chronos"] = "chronos"
    # Optional in-request context: { sku_id: [historical values, oldest → newest] }.
    # If omitted, zero-shot pulls history from historical_sales via RLS-scoped query.
    series_context: dict[str, list[float]] | None = None
    # Accepted for compatibility with callers that sent a sampling budget.
    num_samples: int | None = Field(default=None, ge=20, le=500)
    # The baseline of a hybrid scenario. Saved as mode "hybrid", so it can never
    # become the forecast planners act on or take their advice away.
    scenario_baseline: bool = False
    # Explicit backtest: forecast as if it were the Monday `history_end`, using
    # only history before it. Forces the zero-shot path (a trained artifact may
    # have been fit on later data, which would leak the answer).
    history_end: date | None = None
    # Hybrid scenarios only: also forecast SKUs with short history and estimate
    # never-sold SKUs from similar ones, each labelled with its basis.
    estimate_missing: bool = False

    @model_validator(mode="after")
    def _estimates_only_for_scenarios(self) -> ForecastRequest:
        # An estimate must never become the forecast planners act on, nor be
        # scored for accuracy as part of a backtest.
        if self.estimate_missing and (not self.scenario_baseline or self.history_end is not None):
            raise ValueError("estimate_missing is only allowed for a live hybrid scenario baseline")
        return self

    @field_validator("history_end")
    @classmethod
    def _monday_in_the_past(cls, v: date | None) -> date | None:
        if v is None:
            return v
        if v.weekday() != 0:
            raise ValueError("history_end must be a Monday (the start of a UTC week)")
        if v > current_week_start():
            raise ValueError("history_end cannot be after the current week")
        return v


class ZeroShotForecastRequest(BaseModel):
    """Explicit zero-shot request — same shape minus artifact handling."""
    tenant_id: uuid.UUID
    industry: str = Field(pattern=r"^(fashion|electronics|pharma|agrocenter|hardware)$")
    horizon: int = Field(ge=1, le=104)
    model: Literal["chronos"] = "chronos"
    series_context: dict[str, list[float]] | None = None
    # Accepted for compatibility with callers that sent a sampling budget.
    num_samples: int | None = Field(default=None, ge=20, le=500)


class ForecastRow(BaseModel):
    sku_id: str
    forecast_date: str
    p10: float
    p50: float
    p90: float


class ForecastResponse(BaseModel):
    run_id: uuid.UUID
    n_predictions: int
    source: Literal["trained", "chronos_zero_shot", "timesfm_zero_shot"]
    context_source: Literal["request", "database", "artifact"] = "artifact"
    n_series: int | None = None
    rows: list[ForecastRow]
    #: Weekly calendar of `forecast_date` (each is a week start), when known.
    calendar: str | None = None
    #: Exclusive end of the history the model saw (Monday, UTC).
    history_end: date | None = None
    first_forecast_week: date | None = None
    #: Active SKUs that were not forecast, with the reason.
    omitted: list[dict] = Field(default_factory=list)
    #: Weeks between the end of history and `first_forecast_week` that the
    #: model forecast through (sales history ended before last week).
    bridged_weeks: int = 0
    #: Hybrid only: SKUs forecast from short history or estimated from similar SKUs.
    estimated: list[dict] = Field(default_factory=list)


class ReleaseVerificationRequest(BaseModel):
    tenant_id: uuid.UUID
    industry: Literal["fashion", "electronics", "pharma", "agrocenter", "hardware"]
    version: str = Field(pattern=VERSION_PATTERN, min_length=43, max_length=43)
    horizon_weeks: int = Field(ge=1, le=26)


# ──────────────────────────────────────────────────────────────────────────
# App factory
# ──────────────────────────────────────────────────────────────────────────


def make_require_service_token(settings: MLSettings):
    """Build a FastAPI dependency that enforces the shared service token.

    Constant-time comparison; rejects browser/anonymous callers. When no token
    is configured and ``require_auth`` is on (the default), the service refuses
    to serve — fail closed rather than silently accept everyone.
    """

    async def _require_service_token(
        authorization: str | None = Header(default=None),
    ) -> None:
        expected = settings.service_token
        if not expected:
            if settings.require_auth:
                log.error("ml.auth.unconfigured")
                raise HTTPException(status_code=503, detail="ML service auth not configured")
            return
        presented = ""
        if authorization and authorization.startswith("Bearer "):
            presented = authorization[7:]
        if not (presented and hmac.compare_digest(presented, expected)):
            raise HTTPException(status_code=401, detail="unauthorized")

    return _require_service_token


def _resolve_artifact_dir(settings: MLSettings, req: ForecastRequest) -> Path | None:
    """Return the artifact dir to use, or None if nothing trained yet.

    A caller-supplied ``artifact_path`` is contained to ``artifact_root`` so a
    crafted path cannot traverse outside the artifact store.
    """
    root = (settings.artifact_root / str(req.tenant_id) / req.industry).resolve()
    if req.artifact_path:
        p = Path(req.artifact_path).resolve()
        if not p.is_relative_to(root):
            log.warning("forecast.artifact_path.rejected", path=str(req.artifact_path))
            return None
        return p if p.exists() else None
    base = settings.artifact_root / str(req.tenant_id) / req.industry
    if not base.exists():
        return None
    candidates = sorted(
        (p for p in base.iterdir() if p.is_dir()),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    return candidates[0] if candidates else None


def _rows_from_quantiles(fc) -> list[ForecastRow]:
    return [
        ForecastRow(
            sku_id=u,
            forecast_date=str(d.date() if hasattr(d, "date") else d),
            p10=float(fc.p10[i]),
            p50=float(fc.p50[i]),
            p90=float(fc.p90[i]),
        )
        for i, (u, d) in enumerate(zip(fc.unique_id, fc.ds))
    ]


def create_app() -> FastAPI:
    settings = get_ml_settings()
    service = InferenceService(settings)
    zero_shot = ZeroShotForecaster(settings)
    throttle = build_throttle(settings)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # Before the isolation check, so a failed startup can be reported too.
        init_error_tracking(settings)
        if settings.require_auth:
            await run_in_threadpool(service.assert_tenant_isolation)
        # Preload Chronos at startup so the first /forecast call after a cold
        # boot doesn't pay the model-download tax. Failures here are logged
        # but non-fatal — the first request will retry the load.
        app.state.chronos_ready = False
        if settings.chronos_preload_on_startup:
            try:
                get_chronos_pipeline(settings)
                app.state.chronos_ready = True
                log.info("startup.chronos.preloaded")
            except Exception as exc:
                log.warning("startup.chronos.preload_failed", error_type=type(exc).__name__)
        else:
            log.info("startup.chronos.preload_skipped")
        yield
        log.info("shutdown.complete")

    app = FastAPI(
        title="SANKET ML Inference",
        openapi_url=None if settings.environment == "production" else "/openapi.json",
        docs_url=None if settings.environment == "production" else "/docs",
        redoc_url=None if settings.environment == "production" else "/redoc",
        version="0.2.0",
        lifespan=lifespan,
    )

    require_service_token = make_require_service_token(settings)
    auth = [Depends(require_service_token)]
    release_auth = make_require_service_token(settings.model_copy(update={"require_auth": True}))

    def _reject(exc: ThrottleRejectionError) -> HTTPException:
        """Translate an admission-control rejection into HTTP 429 + Retry-After."""
        return HTTPException(
            status_code=429,
            detail=f"inference overloaded: {exc.reason}",
            headers={"Retry-After": str(exc.retry_after_s)},
        )

    # ── health ────────────────────────────────────────────────────────────
    def model_ready() -> bool:
        if not getattr(app.state, "chronos_ready", False):
            app.state.chronos_ready = chronos_loaded(settings)
        return app.state.chronos_ready

    @app.get("/health")
    async def health() -> dict:
        return {
            "status": "ok",
            "service": "sanket-ml-inference",
            "chronos_preloaded": model_ready(),
            "chronos_repo": settings.chronos_repo,
            "device": settings.device,
            "throttle": throttle.stats(),
        }

    @app.get("/ready")
    async def ready() -> JSONResponse:
        ready_now = not settings.chronos_preload_on_startup or model_ready()
        return JSONResponse(status_code=200 if ready_now else 503,
                            content={"status": "ready" if ready_now else "chronos_unavailable"})

    @app.post("/internal/releases/verify", dependencies=[Depends(release_auth)])
    def verify_candidate(req: ReleaseVerificationRequest) -> dict:
        if not settings.tenant_hybrid_enabled:
            raise HTTPException(status_code=409, detail="Tenant model releases are disabled in this runtime")
        try:
            candidate = load_tenant_hybrid(settings, req.tenant_id, req.industry, current_week_start(),
                                           req.horizon_weeks, version=req.version)
        except Exception as exc:
            log.warning("model_release.candidate_rejected", error_type=type(exc).__name__)
            raise HTTPException(status_code=409, detail="Candidate is unavailable or does not satisfy the release gate") from exc
        return {"version": req.version, "trained_through": candidate.trained_through.isoformat(),
                "horizon_weeks": candidate.horizon, "report": release_evidence(candidate)}

    # ── Prometheus metrics ──────────────────────────────────────────────────
    # Hand-rendered text exposition (no extra dependency). Exposes admission-
    # control counters so SanketInferenceLoadShedding can fire on real data.
    @app.get("/metrics")
    async def metrics(authorization: str = Header(default="")) -> PlainTextResponse:
        if settings.metrics_token and not hmac.compare_digest(
            authorization.encode(), f"Bearer {settings.metrics_token}".encode()
        ):
            raise HTTPException(status_code=401, detail="unauthorized")
        s = throttle.stats()
        lines = [
            "# TYPE sanket_ml_chronos_loaded gauge",
            f"sanket_ml_chronos_loaded {int(model_ready())}",
            "# HELP sanket_ml_inference_accepted_total Forecasts admitted by the throttle.",
            "# TYPE sanket_ml_inference_accepted_total counter",
            f"sanket_ml_inference_accepted_total {s['accepted_total']}",
            "# HELP sanket_ml_inference_rejected_total Forecasts rejected by admission control.",
            "# TYPE sanket_ml_inference_rejected_total counter",
        ]
        for reason, count in s["rejected_total"].items():
            lines.append(f'sanket_ml_inference_rejected_total{{reason="{reason}"}} {count}')
        lines += [
            "# HELP sanket_ml_inference_inflight Forecasts currently executing or queued.",
            "# TYPE sanket_ml_inference_inflight gauge",
            f"sanket_ml_inference_inflight {s['inflight']}",
        ]
        return PlainTextResponse("\n".join(lines) + "\n")

    # ── primary forecast endpoint ─────────────────────────────────────────
    @app.post("/forecast", response_model=ForecastResponse, dependencies=auth)
    async def forecast(req: ForecastRequest) -> ForecastResponse:
        # Admission control wraps the whole compute path: a tenant over its rate,
        # or a replica past its queue capacity, is rejected with 429 BEFORE any
        # CPU is spent. Heavy synchronous inference runs in a thread pool so the
        # semaphore actually bounds concurrency (sync calls would otherwise block
        # the event loop and serialise everything anyway).
        try:
            async with throttle.slot(str(req.tenant_id)):
                return await run_in_threadpool(_guarded, req, _forecast_inner)
        except ThrottleRejectionError as exc:
            raise _reject(exc) from exc

    def _guarded(req, compute):
        try:
            with service.tenant_slot(req.tenant_id):
                refresh_id = getattr(req, "refresh_id", None)
                if refresh_id is not None:
                    saved = service.find_refresh(req.tenant_id, refresh_id)
                    if saved is not None:
                        persisted_version = saved.get("artifact_version")
                        approved = (saved.get("source") == "trained"
                                    and saved.get("validation_status") == "validated_tenant_hybrid"
                                    and isinstance(persisted_version, str)
                                    and re.fullmatch(VERSION_PATTERN, persisted_version) is not None)
                        if saved.get("source") != "chronos_zero_shot" and not approved:
                            raise HTTPException(status_code=503, detail="Saved model is not approved for serving")
                        expected = getattr(req, "history_end", None) or current_week_start()
                        if saved.get("first_forecast_week") != expected.isoformat():
                            raise HTTPException(status_code=422, detail="Saved forecast origin is stale; request a new refresh")
                        return ForecastResponse.model_validate(saved)
                return compute(req)
        except TenantInferenceBusyError as exc:
            raise HTTPException(status_code=409, detail=str(exc), headers={"Retry-After": "5"}) from exc

    def _forecast_inner(req: ForecastRequest) -> ForecastResponse:
        origin = req.history_end or current_week_start()
        zs = None
        if (settings.tenant_hybrid_enabled and not req.history_end and not req.force_zero_shot
                and not req.scenario_baseline and req.series_context is None):
            try:
                active = service.active_release_version(req.tenant_id, req.industry)
                if active:
                    zs = tenant_hybrid_forecast(settings, req.tenant_id, req.industry, origin, req.horizon, version=active)
            except Exception as exc:
                log.warning("forecast.tenant_hybrid.unavailable", tenant=str(req.tenant_id), error_type=type(exc).__name__)
        try:
            if zs is None:
                zs = zero_shot.forecast(
                    tenant_id=req.tenant_id,
                    industry=req.industry,
                    horizon=req.horizon,
                    model=req.zero_shot_model,
                    series_context=None if req.history_end else req.series_context,
                    history_end=req.history_end,
                    estimate_missing=req.estimate_missing,
                )
        except ValueError as exc:
            # No history at all → genuinely cannot forecast. 422 surfaces in UI cleanly.
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except RuntimeError as exc:
            # Foundation model package missing or failed to load.
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except Exception as exc:
            log.exception("forecast.zero_shot.failed")
            raise HTTPException(status_code=500, detail="internal forecast error") from exc

        # Persist alongside trained runs for audit parity
        _validate_model_output(zs, origin)
        trained = zs.source_model == "trained"
        mode = "backtest" if req.history_end else "hybrid" if req.scenario_baseline else "trained" if trained else "zero_shot"
        try:
            run_id = service.persist_forecast(
                tenant_id=req.tenant_id,
                industry=req.industry,
                fc=zs.forecast,
                horizon=req.horizon,
                model_stack=["tenant_hybrid" if trained else zs.source_model],
                run_metadata={
                    "mode": mode,
                    **({"refresh_id": str(req.refresh_id)} if req.refresh_id else {}),
                    "model": zs.source_model,
                    "context_source": zs.context_source,
                    "n_series": zs.n_series,
                    "used_observations": zs.used_observations,
                    **_calendar_metadata(zs),
                },
            )
        except Exception as exc:
            log.warning("forecast.zero_shot.persist_failed", error=str(exc))
            raise HTTPException(status_code=503, detail="Forecast persistence failed") from exc

        return _zero_shot_response(run_id, zs)

    # ── explicit zero-shot endpoint ───────────────────────────────────────
    @app.post("/forecast/zero-shot", response_model=ForecastResponse, dependencies=auth)
    async def zero_shot_endpoint(req: ZeroShotForecastRequest) -> ForecastResponse:
        try:
            async with throttle.slot(str(req.tenant_id)):
                return await run_in_threadpool(_guarded, req, _zero_shot_inner)
        except ThrottleRejectionError as exc:
            raise _reject(exc) from exc

    def _zero_shot_inner(req: ZeroShotForecastRequest) -> ForecastResponse:
        try:
            zs = zero_shot.forecast(
                tenant_id=req.tenant_id,
                industry=req.industry,
                horizon=req.horizon,
                model=req.model,
                series_context=req.series_context,
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except Exception as exc:
            log.exception("forecast.zero_shot.failed")
            raise HTTPException(status_code=500, detail="internal forecast error") from exc

        _validate_model_output(zs, current_week_start())
        try:
            run_id = service.persist_forecast(
                tenant_id=req.tenant_id,
                industry=req.industry,
                fc=zs.forecast,
                horizon=req.horizon,
                model_stack=[zs.source_model],
                run_metadata={
                    "mode": "zero_shot_explicit",
                    "model": zs.source_model,
                    "context_source": zs.context_source,
                    "n_series": zs.n_series,
                    **_calendar_metadata(zs),
                },
            )
        except Exception as exc:
            log.warning("forecast.zero_shot.persist_failed", error=str(exc))
            raise HTTPException(status_code=503, detail="Forecast persistence failed") from exc

        return _zero_shot_response(run_id, zs)

    @app.post("/forecast/audit", dependencies=auth)
    async def forecast_audit(req: AuditForecastRequest) -> dict:
        try:
            async with throttle.slot(str(req.tenant_id)):
                return await run_in_threadpool(_guarded, req, _audit_inner)
        except ThrottleRejectionError as exc:
            raise _reject(exc) from exc

    def _audit_inner(req: AuditForecastRequest) -> dict:
        try:
            return audit_forecasts(req, settings)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except Exception as exc:
            log.warning("forecast.audit.failed", error_type=type(exc).__name__)
            raise HTTPException(status_code=503, detail="Audit forecast is unavailable") from exc

    return app


#: Omitted SKUs kept on the run row; the full count is always recorded.
_MAX_OMITTED_PERSISTED = 500


def _validate_model_output(zs, expected_origin: date) -> None:
    if zs.first_forecast_week != expected_origin:
        raise HTTPException(status_code=422, detail="Sales history does not reach the requested forecast origin; update history or choose an explicit backtest")
    try:
        zs.forecast.validate()
    except ValueError as exc:
        log.error("forecast.invalid_output", error=str(exc))
        raise HTTPException(status_code=503, detail="Model returned invalid forecast quantiles") from exc


def _calendar_metadata(zs) -> dict:
    """What a later accuracy check needs to know about this run."""
    return {
        "model_lineage": zs.lineage,
        "validation_status": "validated_tenant_hybrid" if zs.source_model == "trained" else "unvalidated",
        "calendar": zs.calendar if zs.history_end else None,
        "history_end": zs.history_end.isoformat() if zs.history_end else None,
        "first_forecast_week": (
            zs.first_forecast_week.isoformat() if zs.first_forecast_week else None
        ),
        "omitted_count": len(zs.omitted),
        "omitted": zs.omitted[:_MAX_OMITTED_PERSISTED],
        "bridged_weeks": getattr(zs, "bridged_weeks", 0),
        "estimated_count": len(getattr(zs, "estimated", None) or []),
        # Which stored rows are estimates (short history / similar SKUs), not model fits.
        "estimated": (getattr(zs, "estimated", None) or [])[:_MAX_OMITTED_PERSISTED],
    }


def _zero_shot_response(run_id: uuid.UUID, zs) -> ForecastResponse:
    return ForecastResponse(
        run_id=run_id,
        n_predictions=len(zs.forecast.unique_id),
        source=zs.source_model,  # type: ignore[arg-type]
        context_source=zs.context_source,  # type: ignore[arg-type]
        n_series=zs.n_series,
        rows=_rows_from_quantiles(zs.forecast),
        calendar=zs.calendar if zs.history_end else None,
        history_end=zs.history_end,
        first_forecast_week=zs.first_forecast_week,
        omitted=zs.omitted,
        bridged_weeks=getattr(zs, "bridged_weeks", 0),
        estimated=getattr(zs, "estimated", None) or [],
    )


app = create_app()
