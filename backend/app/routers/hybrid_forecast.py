"""Trend-fused probabilistic forecast endpoint.

POST /forecast/hybrid → computes baseline P10/P50/P90 (from the existing
historical ML stack) and fuses it with the latest external trend signals
to produce trend-aware quantiles + named scenarios.

If `include_alerts=true`, the shortage detector runs against current
inventory positions and any resulting alerts are persisted + broadcast.
"""
from __future__ import annotations

import hashlib
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal as D
from typing import Any

import httpx
import numpy as np
import pandas as pd
import structlog
from fastapi import APIRouter, Request
from sqlalchemy import select

from app.config import get_settings
from app.models.enums import IndustryCode
from app.models.product import Sku
from app.models.trend import HybridForecastRun, TrendSignal
from app.routers.industry_router import ActiveIndustry, TenantId, UserId
from app.services.inventory import InventorySnapshot, current_levels, resolve_on_hand
from app.schemas.trends import (
    HybridForecastOut,
    HybridForecastRequest,
    HybridForecastSeriesOut,
    ScenarioOut,
    TrendScoreOut,
)
from prisma_ml.alerts import AlertPublisher, InventoryPosition, ShortageDetector
from prisma_ml.fusion import HybridForecaster, SignalRecord
from prisma_ml.models.base import ForecastQuantiles

log = structlog.get_logger(__name__)
router = APIRouter(prefix="/forecast", tags=["forecast"])


@dataclass
class _FakeSku:
    """Stand-in SKU used when no real SKUs exist (demo mode)."""
    id: uuid.UUID
    sku_code: str
    safety_stock: float = 100.0
    lead_time_days: float = 14.0
    unit_cost: float = 10.0


async def _fetch_ml_baseline(
    tenant_id: uuid.UUID,
    industry: str,
    horizon_weeks: int,
    http_client: httpx.AsyncClient | None = None,
) -> dict | None:
    """Call ml-api:8001/forecast for the real probabilistic baseline.

    Returns the parsed JSON body (ForecastResponse shape) on success, or None
    if the ML service is unreachable / errored — caller then falls back to
    the synthetic generator.

    Prefers the shared `http_client` from app.state (connection pooling);
    falls back to creating a one-shot client if not provided.
    """
    settings = get_settings()
    url = f"{settings.ml_api_url.rstrip('/')}/forecast"
    payload = {
        "tenant_id": str(tenant_id),
        "industry": industry,
        "horizon": horizon_weeks,
        "force_zero_shot": False,
    }
    try:
        if http_client is not None:
            r = await http_client.post(url, json=payload, timeout=settings.ml_api_timeout_s)
        else:
            async with httpx.AsyncClient(timeout=settings.ml_api_timeout_s) as client:
                r = await client.post(url, json=payload)
        r.raise_for_status()
        return r.json()
    except httpx.TimeoutException:
        log.warning("hybrid.ml_api.timeout", url=url, timeout=settings.ml_api_timeout_s)
    except httpx.ConnectError as exc:
        log.warning("hybrid.ml_api.unreachable", url=url, error=str(exc))
    except httpx.HTTPStatusError as exc:
        log.warning(
            "hybrid.ml_api.http_error",
            url=url,
            status=exc.response.status_code,
            body=exc.response.text[:200],
        )
    except Exception as exc:
        log.exception("hybrid.ml_api.unexpected", error=str(exc))
    return None


def _synthetic_baseline_for_sku(
    sku_id: str,
    horizon_weeks: int,
    base_demand: float,
) -> tuple[list[datetime], np.ndarray, np.ndarray, np.ndarray]:
    """Deterministic synthetic baseline — used only when ml-api is unreachable.

    Generates a gently seasonal pattern around `base_demand` with widening
    P10/P90 bands further out in time (uncertainty grows with horizon).

    Uses hashlib for a stable, process-independent seed (fixes the previous
    hash(sku_id) which is not stable across Python versions/processes).
    """
    seed = int(hashlib.md5(sku_id.encode(), usedforsecurity=False).hexdigest(), 16) & 0xFFFFFFFF
    rng = np.random.default_rng(seed)
    weeks = np.arange(horizon_weeks)
    seasonality = 1.0 + 0.10 * np.sin(2 * np.pi * weeks / 26)
    trend_drift = 1.0 + 0.005 * weeks
    p50 = base_demand * seasonality * trend_drift
    spread = base_demand * (0.15 + 0.01 * weeks)
    p10 = np.maximum(p50 - spread, base_demand * 0.3)
    p90 = p50 + spread + rng.normal(0, base_demand * 0.05, size=horizon_weeks)
    start = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    ds = [start + timedelta(weeks=int(w)) for w in weeks]
    return ds, p10, p50, p90


@router.post("/hybrid", response_model=HybridForecastOut)
async def hybrid_forecast(
    body: HybridForecastRequest,
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    user_id: UserId,
) -> HybridForecastOut:
    db = request.app.state.db
    # Use the shared httpx client if available (avoids connection churn)
    http_client: httpx.AsyncClient | None = getattr(
        getattr(request, "app", None).state, "http", None
    )
    industry = IndustryCode(ctx.code)

    # ── 1. Load target SKUs ─────────────────────────────────────────────────
    async with db.session(str(tenant_id)) as session:
        sku_q = select(Sku).where(
            Sku.tenant_id == tenant_id,
            Sku.industry == industry,
            Sku.is_active == True,  # noqa: E712
        )
        if body.sku_ids:
            sku_q = sku_q.where(Sku.id.in_(body.sku_ids))
        sku_q = sku_q.limit(50)
        rows = await session.execute(sku_q)
        sku_list = list(rows.scalars().all()) if hasattr(rows, "scalars") else list(rows or [])

    if not sku_list:
        # Synthesize a portfolio-level SKU so the endpoint stays demoable
        sku_list = [
            _FakeSku(
                id=uuid.uuid4(),
                sku_code=f"DEMO-{industry.value.upper()}",
                safety_stock=100.0,
                lead_time_days=14.0,
                unit_cost=10.0,
            )
        ]

    # ── 2. Build baseline ForecastQuantiles ─────────────────────────────────
    # Try the real ML inference service first (trained artifact, then Chronos
    # zero-shot fallback handled by ml-api). On failure, fall back to a
    # synthetic curve per SKU so the endpoint stays responsive offline.
    horizon_weeks = body.horizon_weeks
    all_unique_id: list[str] = []
    all_ds: list[datetime] = []
    all_p10: list[float] = []
    all_p50: list[float] = []
    all_p90: list[float] = []
    per_sku_baseline: dict[str, dict[str, list[float]]] = {}
    baseline_source = "synthetic"

    ml_response = await _fetch_ml_baseline(
        tenant_id, ctx.code, horizon_weeks, http_client=http_client
    )
    sku_id_filter = {str(s.id) for s in sku_list}

    if ml_response and ml_response.get("rows"):
        # Group ML rows by sku_id, retain only the SKUs we asked about
        grouped: dict[str, list[dict]] = {}
        for row in ml_response["rows"]:
            sid = row["sku_id"]
            if sku_id_filter and sid not in sku_id_filter:
                continue
            grouped.setdefault(sid, []).append(row)

        if grouped:
            baseline_source = ml_response.get("source", "trained")
            for sid, rows in grouped.items():
                rows.sort(key=lambda r: r["forecast_date"])
                rows = rows[:horizon_weeks]
                ds_local = [datetime.fromisoformat(r["forecast_date"]) for r in rows]
                p10_arr = np.array([float(r["p10"]) for r in rows])
                p50_arr = np.array([float(r["p50"]) for r in rows])
                p90_arr = np.array([float(r["p90"]) for r in rows])
                n = len(rows)
                all_unique_id.extend([sid] * n)
                all_ds.extend(ds_local)
                all_p10.extend(p10_arr.tolist())
                all_p50.extend(p50_arr.tolist())
                all_p90.extend(p90_arr.tolist())
                per_sku_baseline[sid] = {"p50": p50_arr.tolist()}
            log.info(
                "hybrid.baseline.ml",
                source=baseline_source,
                series=len(grouped),
                rows=len(ml_response["rows"]),
            )

    # If ML returned nothing for our SKUs (or was unreachable), synthesize
    if not all_unique_id:
        log.info("hybrid.baseline.synthetic_fallback", reason="ml_empty_or_unreachable")
        for sku in sku_list:
            base_demand = float(sku.safety_stock or 100) / max(
                float(sku.lead_time_days or 14), 1.0
            ) * 10.0
            ds, p10, p50, p90 = _synthetic_baseline_for_sku(
                str(sku.id), horizon_weeks, base_demand=base_demand
            )
            all_unique_id.extend([str(sku.id)] * horizon_weeks)
            all_ds.extend(ds)
            all_p10.extend(p10.tolist())
            all_p50.extend(p50.tolist())
            all_p90.extend(p90.tolist())
            per_sku_baseline[str(sku.id)] = {"p50": p50.tolist()}

    baseline = ForecastQuantiles(
        unique_id=all_unique_id,
        ds=[pd.Timestamp(d) for d in all_ds],
        p10=np.array(all_p10),
        p50=np.array(all_p50),
        p90=np.array(all_p90),
        model_name=f"phase6_baseline:{baseline_source}",
    )

    # ── 3. Load recent signals ──────────────────────────────────────────────
    cutoff = datetime.now(UTC) - timedelta(days=7)
    async with db.session(str(tenant_id)) as session:
        sig_q = select(TrendSignal).where(
            TrendSignal.industry == industry,
            TrendSignal.captured_at >= cutoff,
        )
        sig_rows = await session.execute(sig_q)
        sigs_db = list(sig_rows.scalars().all()) if hasattr(sig_rows, "scalars") else list(sig_rows or [])

    signal_records: list[SignalRecord] = []
    for s in sigs_db:
        try:
            signal_records.append(
                SignalRecord(
                    source=s.source.value if hasattr(s.source, "value") else str(s.source),
                    kind=s.kind.value if hasattr(s.kind, "value") else str(s.kind),
                    series_key=s.series_key,
                    industry=s.industry.value if hasattr(s.industry, "value") else str(s.industry),
                    normalized_score=float(s.normalized_score),
                    confidence=float(s.confidence),
                    captured_at=s.captured_at,
                    category_tags=list(s.category_tags or []),
                )
            )
        except Exception:
            continue

    # ── 4. Fuse ─────────────────────────────────────────────────────────────
    fuser = HybridForecaster()
    result = fuser.fuse(
        industry=ctx.code,
        baseline=baseline,
        signals=signal_records,
        horizon_days=horizon_weeks * 7,
    )

    # ── 5. Persist hybrid run audit row ─────────────────────────────────────
    async with db.session(str(tenant_id)) as session:
        run = HybridForecastRun(
            id=uuid.uuid4(),
            tenant_id=tenant_id,
            industry=industry,
            base_run_id=None,
            horizon_weeks=horizon_weeks,
            trend_score=D(str(round(result.trend.score, 4))),
            signal_volatility=D(str(round(result.trend.volatility, 4))),
            alpha=D(str(result.params.alpha)),
            beta=D(str(result.params.beta)),
            scenarios={k: v.to_dict() for k, v in result.scenarios.items()},
            drivers=result.trend.drivers,
        )
        session.add(run)

    # ── 6. (Optional) shortage alerts ───────────────────────────────────────
    alerts_count = 0
    if body.include_alerts:
        # Pull the real warehouse stock for these SKUs. Precedence per SKU:
        # request override > recorded inventory_levels > safety_stock×2 estimate.
        sku_uuids = [s.id for s in sku_list if isinstance(getattr(s, "id", None), uuid.UUID)]
        inv_map: dict[str, InventorySnapshot] = {}
        try:
            async with db.session(str(tenant_id)) as session:
                inv_map = await current_levels(
                    session,
                    tenant_id=tenant_id,
                    industry=ctx.code,
                    sku_ids=sku_uuids or None,
                )
        except Exception:
            log.warning("hybrid.inventory.load_failed", exc_info=True)

        positions: list[InventoryPosition] = []
        per_sku_demand: dict[str, tuple[float, float, float]] = {}
        on_hand_sources: dict[str, int] = {}
        for sku in sku_list:
            sku_id = str(sku.id)
            override = body.inventory_overrides.get(sku_id, {})
            snapshot = inv_map.get(sku_id)
            on_hand, on_hand_source = resolve_on_hand(
                override_units=override.get("on_hand_units"),
                snapshot=snapshot,
                safety_stock_units=float(sku.safety_stock or 0),
            )
            on_hand_sources[on_hand_source] = on_hand_sources.get(on_hand_source, 0) + 1
            default_inbound = snapshot.inbound_units if snapshot else 0.0
            positions.append(
                InventoryPosition(
                    sku_id=sku_id,
                    sku_code=getattr(sku, "sku_code", sku_id),
                    on_hand_units=on_hand,
                    inbound_units=float(override.get("inbound_units", default_inbound)),
                    safety_stock_units=float(sku.safety_stock or 0),
                    lead_time_days=float(sku.lead_time_days or 14),
                )
            )
            mask = [u == sku_id for u in result.adjusted.unique_id]
            arr10 = np.array([v for v, m in zip(result.adjusted.p10, mask) if m])
            arr50 = np.array([v for v, m in zip(result.adjusted.p50, mask) if m])
            arr90 = np.array([v for v, m in zip(result.adjusted.p90, mask) if m])
            if len(arr50) == 0:
                continue
            # convert weekly -> daily
            per_sku_demand[sku_id] = (
                float(arr10.mean()) / 7.0,
                float(arr50.mean()) / 7.0,
                float(arr90.mean()) / 7.0,
            )

        log.info(
            "hybrid.inventory.resolved",
            tenant=str(tenant_id),
            industry=ctx.code,
            n_positions=len(positions),
            on_hand_sources=on_hand_sources,
        )

        detector = ShortageDetector()
        alerts = detector.scan_portfolio(
            industry=ctx.code,
            positions=positions,
            per_sku_demand=per_sku_demand,
            trend=result.trend,
            horizon_days=horizon_weeks * 7,
        )
        if alerts:
            realtime = getattr(request.app.state, "realtime", None)
            publisher = AlertPublisher(realtime=realtime)
            async with db.session(str(tenant_id)) as session:
                inserted = await publisher.publish_many(
                    session=session,
                    tenant_id=tenant_id,
                    alerts=alerts,
                )
            alerts_count = len(inserted)

    # ── 7. Shape response ──────────────────────────────────────────────────
    series_payload: list[HybridForecastSeriesOut] = []
    sku_lookup = {str(s.id): s for s in sku_list}
    for sku_id in {u for u in result.adjusted.unique_id}:
        mask = [u == sku_id for u in result.adjusted.unique_id]
        ds = [str(d) for d, m in zip(result.adjusted.ds, mask) if m]
        series_payload.append(
            HybridForecastSeriesOut(
                sku_id=sku_id,
                sku_code=getattr(sku_lookup.get(sku_id), "sku_code", None),
                ds=ds,
                p10=[float(v) for v, m in zip(result.adjusted.p10, mask) if m],
                p50=[float(v) for v, m in zip(result.adjusted.p50, mask) if m],
                p90=[float(v) for v, m in zip(result.adjusted.p90, mask) if m],
                baseline_p50=per_sku_baseline.get(sku_id, {}).get("p50", []),
            )
        )

    scenarios = {
        name: ScenarioOut(**s.to_dict()) for name, s in result.scenarios.items()
    }

    return HybridForecastOut(
        industry=industry,
        horizon_weeks=horizon_weeks,
        generated_at=datetime.now(UTC),
        trend=TrendScoreOut(
            industry=industry,
            score=result.trend.score,
            volatility=result.trend.volatility,
            sample_count=result.trend.sample_count,
            by_kind=result.trend.by_kind,
            drivers=result.trend.drivers,
            demand_factors=getattr(result.trend, "demand_factors", []),
            horizon_days=result.trend.horizon_days,
            as_of=datetime.now(UTC),
        ),
        explanation=result.explanation,
        scenarios=scenarios,
        series=series_payload,
        alerts_generated=alerts_count,
        data_source=baseline_source,
    )
