"""Database-facing side of the decision engine.

Pulls the real inputs — latest completed forecast run, weekly sales history,
recorded stock, SKU economics, open shortage alerts — feeds them to the pure
:mod:`app.services.decision_engine`, and persists the result.

Nothing here fabricates a number. If a tenant has no completed forecast run the
builder returns an empty result and says why, because a recommendation invented
from a placeholder forecast is worse than no recommendation at all.
"""

from __future__ import annotations

import math
import uuid
from dataclasses import dataclass, field, replace
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any, cast

import structlog
from sqlalchemy import func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.calendar import week_bucket
from app.models.alert import ShortageAlert
from app.models.enums import AlertStatus, DecisionStatus, IndustryCode
from app.models.forecast import ForecastResult, ForecastRun
from app.models.inventory import InventoryLevel
from app.models.product import Sku
from app.models.recommendation import Recommendation
from app.models.sales import HistoricalSale
from app.services.decision_engine import (
    DEFAULT_LEAD_TIME_DAYS,
    Decision,
    DemandBand,
    PolicyConfig,
    Reason,
    SkuEconomics,
    decide,
    plan_inventory,
)
from app.services.forecast_confidence import (
    ConfidenceScore,
    features_from_series,
    score_confidence,
)
from app.services.planning_inputs import (
    FORECAST_MAX_AGE_DAYS,
    STALE_STOCK_DAYS,
    future_forecast_bands,
    is_run_fresh,
    run_age_days,
    stock_is_stale,
)

log = structlog.get_logger(__name__)

HISTORY_WEEKS = 104


@dataclass(frozen=True, slots=True)
class BuildResult:
    decisions: list[Decision]
    run_id: uuid.UUID | None
    skus_evaluated: int
    reason: str | None = None  # populated when nothing could be produced
    #: SKUs left out because an input was missing or out of date, with why.
    skipped: list[dict[str, str]] = field(default_factory=list)
    #: Per SKU id, when the forecast or stock behind its decision goes stale.
    valid_until: dict[str, datetime] = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)


def load_policy(tenant_settings: dict | None) -> PolicyConfig:
    """Read the tenant's ordering policy out of ``Tenant.settings['decisions']``.

    Defaults are deliberately conservative: 97% service level is the number most
    distributors quote to their customers, and a 28-day review cycle matches a
    monthly PO run.
    """
    raw = (tenant_settings or {}).get("decisions") or {}
    base = PolicyConfig()
    try:
        return PolicyConfig(
            service_level=float(raw.get("service_level", base.service_level)),
            review_period_days=int(raw.get("review_period_days", base.review_period_days)),
            holding_cost_pct=float(raw.get("holding_cost_pct", base.holding_cost_pct)),
            min_confidence_to_act=int(raw.get("min_confidence_to_act", base.min_confidence_to_act)),
            min_allocation_units=int(raw.get("min_allocation_units", base.min_allocation_units)),
            min_transfer_units=int(raw.get("min_transfer_units", base.min_transfer_units)),
            transfer_lead_time_days=int(
                raw.get("transfer_lead_time_days", base.transfer_lead_time_days)
            ),
            transfer_cost_per_unit=(
                None
                if raw.get("transfer_cost_per_unit") is None
                else float(raw["transfer_cost_per_unit"])
            ),
        )
    except (TypeError, ValueError):
        log.warning("decisions.policy.invalid", raw=raw)
        return base


async def latest_completed_run(
    session: AsyncSession, tenant_id: uuid.UUID, industry: IndustryCode
) -> ForecastRun | None:
    """The latest forecast a planner should act on.

    Explicit backtests (metrics.mode = "backtest") are forecasts of the past
    made after the fact; they must never become the run that drives decisions,
    confidence, coverage or the forecast export.
    """
    mode = ForecastRun.metrics["mode"].astext
    return await session.scalar(
        select(ForecastRun)
        .where(
            ForecastRun.tenant_id == tenant_id,
            ForecastRun.industry == industry,
            ForecastRun.status == "completed",
            or_(mode.is_(None), mode.not_in(("backtest", "hybrid", "scenario"))),
        )
        .order_by(ForecastRun.completed_at.desc())
        .limit(1)
    )


async def forecast_bands(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    run_id: uuid.UUID,
    *,
    from_week: date | None = None,
) -> dict[uuid.UUID, DemandBand]:
    """Weekly p10/p50/p90 per SKU, ordered forward from the earliest date.

    Rows for the same (sku, date) from several models are averaged — the fusion
    layer already picks a winner where it can, and averaging is the honest
    fallback when it has not.
    """
    rows = (
        await session.execute(
            select(
                ForecastResult.sku_id,
                ForecastResult.forecast_date,
                func.avg(ForecastResult.p10).label("p10"),
                func.avg(ForecastResult.p50).label("p50"),
                func.avg(ForecastResult.p90).label("p90"),
            )
            .where(
                ForecastResult.run_id == run_id,
                ForecastResult.tenant_id == tenant_id,
                *([ForecastResult.forecast_date >= from_week] if from_week else []),
            )
            .group_by(ForecastResult.sku_id, ForecastResult.forecast_date)
            .order_by(ForecastResult.sku_id, ForecastResult.forecast_date)
        )
    ).fetchall()

    buckets: dict[uuid.UUID, tuple[list[float], list[float], list[float]]] = {}
    for r in rows:
        p10s, p50s, p90s = buckets.setdefault(r.sku_id, ([], [], []))
        p10s.append(float(r.p10 or 0))
        p50s.append(float(r.p50 or 0))
        p90s.append(float(r.p90 or 0))

    return {
        sku_id: DemandBand(p10=p10s, p50=p50s, p90=p90s)
        for sku_id, (p10s, p50s, p90s) in buckets.items()
    }


async def weekly_history(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    industry: IndustryCode,
    sku_ids: list[uuid.UUID],
) -> dict[uuid.UUID, tuple[list[float], datetime | None]]:
    """Dense weekly demand per SKU plus the last sale timestamp.

    Weeks with no sales are filled with explicit zeros — the confidence scorer
    keys off the zero ratio, which a sparse series would hide entirely.
    """
    if not sku_ids:
        return {}

    cutoff = datetime.now(UTC) - timedelta(weeks=HISTORY_WEEKS)
    week = week_bucket(HistoricalSale.sale_time.expression).label("week")
    rows = (
        await session.execute(
            select(
                HistoricalSale.sku_id,
                week,
                func.sum(HistoricalSale.units_sold).label("units"),
                func.max(HistoricalSale.sale_time).label("last_sale"),
            )
            .where(
                HistoricalSale.tenant_id == tenant_id,
                HistoricalSale.industry == industry,
                HistoricalSale.sku_id.in_(sku_ids),
                HistoricalSale.sale_time >= cutoff,
            )
            .group_by(HistoricalSale.sku_id, week)
            .order_by(HistoricalSale.sku_id, week)
        )
    ).fetchall()

    per_sku: dict[uuid.UUID, dict[datetime, float]] = {}
    last_sale: dict[uuid.UUID, datetime] = {}
    for r in rows:
        per_sku.setdefault(r.sku_id, {})[r.week] = float(r.units or 0)
        prev = last_sale.get(r.sku_id)
        if r.last_sale is not None and (prev is None or r.last_sale > prev):
            last_sale[r.sku_id] = r.last_sale

    out: dict[uuid.UUID, tuple[list[float], datetime | None]] = {}
    for sku_id, weeks in per_sku.items():
        first = min(weeks)
        last = max(weeks)
        dense: list[float] = []
        cursor = first
        while cursor <= last:
            dense.append(weeks.get(cursor, 0.0))
            cursor = cursor + timedelta(weeks=1)
        out[sku_id] = (dense, last_sale.get(sku_id))
    return out


async def _open_alerts(
    session: AsyncSession, tenant_id: uuid.UUID, industry: IndustryCode
) -> dict[uuid.UUID, uuid.UUID]:
    rows = (
        await session.execute(
            select(ShortageAlert.sku_id, ShortageAlert.id)
            .where(
                ShortageAlert.tenant_id == tenant_id,
                ShortageAlert.industry == industry,
                ShortageAlert.status.in_([AlertStatus.open, AlertStatus.acknowledged]),
                ShortageAlert.sku_id.isnot(None),
            )
            .order_by(ShortageAlert.fired_at.desc())
        )
    ).fetchall()
    # Newest alert wins per SKU.
    mapping: dict[uuid.UUID, uuid.UUID] = {}
    for sku_id, alert_id in rows:
        mapping.setdefault(sku_id, alert_id)
    return mapping


def confidence_for(
    band: DemandBand,
    history: tuple[list[float], datetime | None] | None,
    run: ForecastRun,
) -> tuple[ConfidenceScore, float | None]:
    weekly, last_sale = history or ([], None)
    days_since = None
    if last_sale is not None:
        ref = last_sale if last_sale.tzinfo else last_sale.replace(tzinfo=UTC)
        days_since = max(0, (datetime.now(UTC) - ref).days)

    metrics = run.metrics or {}
    wape = metrics.get("wape") if isinstance(metrics, dict) else None
    models = run.model_stack or []

    features = features_from_series(
        weekly_units=weekly,
        days_since_last_sale=days_since,
        p10_sum=sum(band.p10),
        p50_sum=sum(band.p50),
        p90_sum=sum(band.p90),
        backtest_wape=float(wape) if isinstance(wape, (int, float)) else None,
        models_in_ensemble=max(1, len(models)),
        zero_shot=any("chronos" in str(m).lower() or "zero_shot" in str(m).lower() for m in models),
    )
    trailing = (sum(weekly[-8:]) / len(weekly[-8:])) if len(weekly) >= 4 else None
    return score_confidence(features), trailing


def _planning_number(
    attributes: dict,
    key: str,
    *,
    positive: bool = False,
    whole: bool = False,
) -> float | None:
    value = attributes.get(key)
    if value is None:
        return None
    message = f"SKU attribute {key} must be a valid {'positive' if positive else 'nonnegative'} {'integer' if whole else 'number'}."
    if isinstance(value, bool):
        raise ValueError(message)
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError) as exc:
        raise ValueError(message) from exc
    if (
        not math.isfinite(number)
        or number < 0
        or positive
        and number == 0
        or whole
        and not number.is_integer()
    ):
        raise ValueError(message)
    return number


def validated_weekly_lineage(metrics: dict | None) -> dict:
    if not metrics or metrics.get("validation_status") != "validated_tenant_hybrid":
        return {}
    lineage = metrics.get("model_lineage")
    if isinstance(lineage, dict) and lineage.get("interval_validation") == "held_out_empirical":
        return lineage
    return {}


async def build_decisions(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    industry: str,
    policy: PolicyConfig,
    sku_ids: list[uuid.UUID] | None = None,
    now: datetime | None = None,
) -> BuildResult:
    """Compute (but do not persist) every decision for a tenant + industry.

    Uses the shared readiness contract (:mod:`app.services.planning_inputs`): a
    run older than ``FORECAST_MAX_AGE_DAYS`` produces nothing, only the current
    and future forecast weeks count as demand, and a SKU whose stock is missing
    or older than ``STALE_STOCK_DAYS`` is skipped with a reason — never treated
    as holding zero.
    """
    ind = IndustryCode(industry)
    now = now or datetime.now(UTC)

    run = await latest_completed_run(session, tenant_id, ind)
    if run is None:
        return BuildResult(
            decisions=[],
            run_id=None,
            skus_evaluated=0,
            reason=(
                "No completed forecast run yet. Generate a forecast first — "
                "recommendations are derived from it, never estimated."
            ),
        )

    if not is_run_fresh(run, now):
        age = run_age_days(run, now)
        return BuildResult(
            decisions=[],
            run_id=run.id,
            skus_evaluated=0,
            reason=(
                f"The latest forecast completed {age:g} days ago — older than "
                f"{FORECAST_MAX_AGE_DAYS} days. Generate a new forecast before recomputing "
                "decisions."
                if age is not None
                else "The latest forecast run has no completion time. Generate a new forecast."
            ),
        )

    bands = await future_forecast_bands(session, tenant_id, run.id, now)
    if sku_ids:
        wanted = set(sku_ids)
        bands = {k: v for k, v in bands.items() if k in wanted}
    if not bands:
        return BuildResult(
            decisions=[],
            run_id=run.id,
            skus_evaluated=0,
            reason=(
                "The latest forecast run has no SKU-level results for the current or future weeks."
            ),
        )

    ids = list(bands)[: get_settings().forecast_max_skus]
    sku_rows = (
        (
            await session.execute(
                select(Sku).where(
                    Sku.tenant_id == tenant_id,
                    Sku.industry == ind,
                    Sku.id.in_(ids),
                    Sku.is_active.is_(True),
                )
            )
        )
        .scalars()
        .all()
    )
    skus = {s.id: s for s in sku_rows}
    if not skus:
        return BuildResult(
            decisions=[],
            run_id=run.id,
            skus_evaluated=0,
            reason="No active SKUs matched the latest forecast run.",
        )

    levels = (
        (
            await session.execute(
                select(InventoryLevel).where(
                    InventoryLevel.tenant_id == tenant_id,
                    InventoryLevel.industry == ind,
                    InventoryLevel.sku_id.in_(list(skus)),
                )
            )
        )
        .scalars()
        .all()
    )
    by_sku: dict[uuid.UUID, list[InventoryLevel]] = {}
    for lvl in levels:
        by_sku.setdefault(lvl.sku_id, []).append(lvl)
    history = await weekly_history(session, tenant_id, ind, list(skus))

    decisions: list[Decision] = []
    skipped: list[dict[str, str]] = []
    valid_until: dict[str, datetime] = {}
    completed_at = cast(
        datetime, run.completed_at
    )  # _run_problem above rejects missing completion.
    completed = completed_at if completed_at.tzinfo else completed_at.replace(tzinfo=UTC)
    run_valid_until = completed + timedelta(days=FORECAST_MAX_AGE_DAYS)
    lineage = validated_weekly_lineage(run.metrics)
    raw_calibrated = lineage.get("calibrated_sku_ids")
    calibrated_ids = (
        {uid for uid in raw_calibrated if isinstance(uid, str)}
        if isinstance(raw_calibrated, list)
        else set()
    )
    explanations = lineage.get("sku_explanations")
    sku_explanations = explanations if isinstance(explanations, dict) else {}
    calibrated_ids.update(sku_explanations)
    conf_by_sku: dict[uuid.UUID, tuple[int, str]] = {}
    for sku_id, sku in skus.items():
        band = bands[sku_id]
        confidence, trailing = confidence_for(band, history.get(sku_id), run)
        conf_by_sku[sku_id] = (confidence.score, confidence.band)
        rows = by_sku.get(sku_id, [])
        stock_problem = _stock_problem(rows, now)
        if stock_problem:
            skipped.append({"sku_code": sku.sku_code, "reason": stock_problem})
            continue

        oldest_stock = min(
            lvl.as_of if lvl.as_of.tzinfo else lvl.as_of.replace(tzinfo=UTC) for lvl in rows
        )
        valid_until[str(sku_id)] = min(
            run_valid_until, oldest_stock + timedelta(days=STALE_STOCK_DAYS)
        )

        try:
            attributes = sku.attributes or {}
            lead_time_std = _planning_number(attributes, "lead_time_std_days")
            if lead_time_std is None:
                lead_time_variance = _planning_number(attributes, "lead_time_variance_days2")
                if lead_time_variance is not None:
                    lead_time_std = math.sqrt(lead_time_variance)
            shelf_life = _planning_number(attributes, "shelf_life_days", positive=True, whole=True)
            econ = SkuEconomics(
                sku_id=str(sku_id),
                sku_code=sku.sku_code,
                on_hand_units=sum(float(lvl.on_hand_units or 0) for lvl in rows),
                reserved_units=sum(float(lvl.reserved_units or 0) for lvl in rows),
                inbound_units=sum(float(lvl.inbound_units or 0) for lvl in rows),
                lead_time_days=sku.lead_time_days
                if sku.lead_time_days is not None
                else DEFAULT_LEAD_TIME_DAYS,
                moq=int(sku.moq or 1),
                unit_cost=float(sku.unit_cost or 0),
                unit_price=float(sku.unit_price or 0),
                currency=sku.currency or "INR",
                configured_safety_stock=int(sku.safety_stock or 0),
                cost_known=sku.unit_cost is not None,
                price_known=sku.unit_price is not None,
                lead_time_assumed=sku.lead_time_days is None,
                lead_time_std_days=lead_time_std,
                shelf_life_days=int(shelf_life) if shelf_life is not None else None,
                stockout_cost_per_unit=_planning_number(attributes, "stockout_cost_per_unit"),
            )
            plan = plan_inventory(sku=econ, band=band, policy=policy)
        except ValueError as exc:
            skipped.append({"sku_code": sku.sku_code, "reason": str(exc)})
            continue
        if plan.blocking_reason is not None:
            skipped.append({"sku_code": sku.sku_code, "reason": plan.blocking_reason.text})
        sku_decisions = decide(
            sku=econ,
            band=band,
            confidence=confidence,
            policy=policy,
            trailing_weekly_mean=trailing,
            plan=plan,
            weekly_interval_validation="held_out_empirical"
            if str(sku_id) in calibrated_ids
            else None,
        )
        explanation = sku_explanations.get(str(sku_id))
        if isinstance(explanation, str) and explanation.strip():
            forecast_reason = Reason("forecast_driver", explanation.strip())
            sku_decisions = [
                replace(decision, reasons=[forecast_reason, *decision.reasons])
                if decision.kind in {"purchase_order", "excess_stock"}
                else decision
                for decision in sku_decisions
            ]
        decisions.extend(sku_decisions)

    from app.services.network_decisions import build_network_decisions

    net = await build_network_decisions(
        session,
        tenant_id=tenant_id,
        industry=industry,
        run=run,
        skus=skus,
        levels=by_sku,
        confidence=conf_by_sku,
        policy=policy,
        now=now,
    )
    evaluated_ids = set(valid_until) | {d.sku_id for d in net.decisions}
    decisions.extend(net.decisions)
    skipped.extend(net.skipped)
    _sort(decisions)
    reason = None
    if not decisions and not valid_until:
        reason = (
            "No SKU has a current stock position. Import stock recorded within the last "
            f"{STALE_STOCK_DAYS} days before recomputing decisions."
        )
    return BuildResult(
        decisions=decisions,
        run_id=run.id,
        skus_evaluated=len(evaluated_ids),
        reason=reason,
        skipped=skipped,
        valid_until=valid_until,
        notes=net.notes,
    )


def _stock_problem(rows: list[InventoryLevel], now: datetime) -> str | None:
    """Why a SKU's stock cannot support a decision, or None when it can."""
    if not rows:
        return "No recorded stock position."
    stale = [lvl for lvl in rows if stock_is_stale(lvl.as_of, now)]
    if not stale:
        return None
    dated = [
        lvl.as_of if lvl.as_of.tzinfo else lvl.as_of.replace(tzinfo=UTC)
        for lvl in stale
        if lvl.as_of is not None
    ]
    if not dated:
        return "Stock has no as-of date; a current stock position is required."
    age = max((now - d).days for d in dated)
    return (
        f"Stock was last updated {age} days ago; a position from the last "
        f"{STALE_STOCK_DAYS} days is required."
    )


_URGENCY_RANK = {"critical": 0, "high": 1, "normal": 2, "low": 3}


def _sort(decisions: list[Decision]) -> None:
    """Most urgent first, then by money at stake — the order a planner works in."""
    decisions.sort(
        key=lambda d: (
            _URGENCY_RANK.get(d.urgency, 9),
            -float(d.economics.get("revenue_protected") or d.economics.get("capital_locked") or 0),
        )
    )


async def persist_decisions(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    industry: str,
    run_id: uuid.UUID | None,
    decisions: list[Decision],
    alerts: dict[uuid.UUID, uuid.UUID] | None = None,
    ttl_days: int = 14,
    valid_until: dict[str, datetime] | None = None,
    now: datetime | None = None,
) -> list[Recommendation]:
    """Replace the open queue with a freshly computed one.

    Open rows are expired rather than deleted so the ROI ledger keeps a complete
    history of what was offered, and accepted/dismissed rows are never touched —
    those are the user's decisions, not ours to rewrite.

    Each new row expires after ``ttl_days`` or when its inputs go stale
    (``valid_until``), whichever comes first.
    """
    ind = IndustryCode(industry)
    now = now or datetime.now(UTC)
    valid_until = valid_until or {}

    existing = (
        (
            await session.execute(
                select(Recommendation).where(
                    Recommendation.tenant_id == tenant_id,
                    Recommendation.industry == ind,
                    Recommendation.status == DecisionStatus.open,
                )
            )
        )
        .scalars()
        .all()
    )
    for row in existing:
        row.status = DecisionStatus.expired

    # Flush the supersede before inserting, so the partial unique index on
    # (tenant, sku, kind) WHERE status='open' does not trip on the old rows.
    await session.flush()

    alerts = alerts or {}
    created: list[Recommendation] = []
    for d in decisions:
        sku_uuid = uuid.UUID(d.sku_id)
        rec = Recommendation(
            tenant_id=tenant_id,
            industry=ind,
            sku_id=sku_uuid,
            run_id=run_id,
            kind=d.kind,
            location_id=uuid.UUID(d.location_id) if d.location_id else None,
            source_location_id=uuid.UUID(d.source_location_id) if d.source_location_id else None,
            status=DecisionStatus.open,
            urgency=d.urgency,
            headline=d.headline,
            recommended_units=d.recommended_units,
            baseline_units=d.baseline_units,
            confidence=d.confidence,
            confidence_band=d.confidence_band,
            unit_cost=Decimal(str(d.inputs.get("unit_cost", 0) or 0)),
            unit_price=Decimal(str(d.inputs.get("unit_price", 0) or 0)),
            currency=str(d.economics.get("currency") or "INR"),
            reasons=[r.as_dict() for r in d.reasons],
            economics=d.economics,
            inputs=d.inputs,
            linked_alert_id=alerts.get(sku_uuid),
            expires_at=min(
                now + timedelta(days=ttl_days),
                valid_until.get(d.sku_id, now + timedelta(days=ttl_days)),
            ),
        )
        session.add(rec)
        created.append(rec)

    await session.flush()
    log.info(
        "decisions.persisted",
        tenant_id=str(tenant_id),
        industry=industry,
        superseded=len(existing),
        created=len(created),
    )
    return created


async def refresh(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    industry: str,
    tenant_settings: dict | None,
    now: datetime | None = None,
) -> tuple[BuildResult, list[Recommendation]]:
    """Recompute and persist the decision queue in one call.

    Whenever a forecast run exists the open queue is replaced — including by an
    empty one. A refresh that finds the inputs stale, or finds nothing to do,
    must not leave the previous recommendations open and acceptable.
    """
    now = now or datetime.now(UTC)
    policy = load_policy(tenant_settings)
    from app.services.location_forecast import ensure_location_split

    run = await latest_completed_run(session, tenant_id, IndustryCode(industry))
    if run is not None and is_run_fresh(run, now):
        split = await ensure_location_split(
            session, tenant_id=tenant_id, industry=industry, run=run, now=now
        )
        if split is not None:
            # The splitter updates metrics with SQL; refresh the ORM identity
            # before the network builder checks its degraded flag.
            await session.refresh(run)
    result = await build_decisions(
        session, tenant_id=tenant_id, industry=industry, policy=policy, now=now
    )
    if result.run_id is None:
        return result, []
    alerts = await _open_alerts(session, tenant_id, IndustryCode(industry))
    rows = await persist_decisions(
        session,
        tenant_id=tenant_id,
        industry=industry,
        run_id=result.run_id,
        decisions=result.decisions,
        alerts=alerts,
        valid_until=result.valid_until,
        now=now,
    )
    # A card may only say "No action needed" once decisions have run for this forecast.
    await session.execute(
        text(
            "UPDATE forecast_runs SET metrics = COALESCE(metrics, CAST('{}' AS jsonb)) "
            "|| jsonb_build_object('decisions_refreshed_at', CAST(:at AS text)) "
            "WHERE id = :run AND tenant_id = :t"
        ),
        {"at": now.isoformat(), "run": result.run_id, "t": tenant_id},
    )
    return result, rows


def _known_money(rec: Recommendation, key: str) -> float | None:
    inputs = rec.inputs or {}
    if key in inputs and inputs[key] is None:
        return None
    return float(getattr(rec, key) or 0)


def serialize(rec: Recommendation, *, sku_code: str | None = None) -> dict[str, Any]:
    return {
        "id": str(rec.id),
        "sku_id": str(rec.sku_id),
        "sku_code": sku_code,
        "kind": str(rec.kind),
        "location_id": str(rec.location_id) if rec.location_id else None,
        "source_location_id": str(rec.source_location_id) if rec.source_location_id else None,
        "status": str(rec.status),
        "urgency": str(rec.urgency),
        "headline": rec.headline,
        "recommended_units": rec.recommended_units,
        "baseline_units": rec.baseline_units,
        "accepted_units": rec.accepted_units,
        "confidence": rec.confidence,
        "confidence_band": rec.confidence_band,
        "currency": rec.currency,
        # The columns are NOT NULL, so an unknown cost/price is stored as 0;
        # the inputs blob records whether it was known.
        "unit_cost": _known_money(rec, "unit_cost"),
        "unit_price": _known_money(rec, "unit_price"),
        "reasons": rec.reasons,
        "economics": rec.economics,
        "inputs": rec.inputs,
        "linked_alert_id": str(rec.linked_alert_id) if rec.linked_alert_id else None,
        "created_at": rec.created_at.isoformat() if rec.created_at else None,
        "decided_at": rec.decided_at.isoformat() if rec.decided_at else None,
        "expires_at": rec.expires_at.isoformat() if rec.expires_at else None,
    }
