"""Everything the "Why this advice?" pop-up shows, loaded only when it opens."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import IndustryCode
from app.models.forecast import ForecastRun
from app.models.location import Location
from app.services.coverage import coverage
from app.services.decision_builder import confidence_for, validated_weekly_lineage, weekly_history
from app.services.decision_engine import DemandBand
from app.services.forecast_board import (
    SkuMeta,
    forecast_weeks,
    load_inputs,
    recent_weeks,
    trend_pct,
)
from app.services.hybrid_board import HybridRun, latest_hybrid
from app.services.locations import display_name, normalize_code
from app.services.sku_advice import Advice, DecisionView, primary, with_cover
from app.services.sku_explanation import (
    BUYING_SHEET_NOTE,
    lead_sentence,
    order_working,
    other_action,
    plain_readiness,
    speed_sentence,
)

_TITLES = {
    "purchase_order": "Why order {units:,} units?",
    "allocation": "Why send {units:,} units?",
    "transfer": "Why move {units:,} units?",
    "excess_stock": "Why stop reordering?",
    "no_sales": "Why clear this stock?",
}


def _title(advice: Advice, decision: DecisionView | None) -> str:
    if advice.state == "check":
        return "Why check before ordering?"
    if advice.state == "blocked":
        return "Why there's no advice yet"
    if advice.state == "none":
        return "Why no action is needed"
    if advice.state == "decided":
        return "What you decided"
    return _TITLES[advice.kind or "purchase_order"].format(units=decision.units if decision else 0)


async def _facts(
    session: AsyncSession,
    run: ForecastRun,
    decision: DecisionView | None,
    sku_id: uuid.UUID,
    meta: SkuMeta,
    ind: IndustryCode,
    now: datetime,
    tenant_id: uuid.UUID,
) -> tuple[list[str], list[str]]:
    """The facts and the plain reasons the forecast data lost points.

    The score shown is the one the decision was made with, the same figure the card's check note prints.
    It is only recomputed when there is no decision, so the pop-up cannot contradict the card.
    """
    history = (await recent_weeks(session, tenant_id, ind, [meta], now)).get(sku_id, [])
    forecast = (await forecast_weeks(session, tenant_id, run.id, [sku_id], now)).get(sku_id, [])
    facts: list[str] = []
    trend = trend_pct(history)
    if trend:
        facts.append(f"Sales {'rose' if trend > 0 else 'fell'} {abs(trend)}% over the last 4 weeks")
    if history and forecast:
        recent = sum(point["units"] for point in history[-4:]) / len(history[-4:])
        expected = sum(point["p50"] for point in forecast[:4]) / len(forecast[:4])
        facts.append(
            f"You've sold about {recent:.0f} a week recently, and we expect about {expected:.0f}"
        )
    explanations = validated_weekly_lineage(run.metrics).get("sku_explanations")
    explanation = explanations.get(str(sku_id)) if isinstance(explanations, dict) else None
    if forecast and isinstance(explanation, str) and explanation.strip():
        facts.append(explanation.strip())
    shown = decision.confidence if decision is not None else None
    reasons: list[str] = []
    if forecast:
        weekly = await weekly_history(session, tenant_id, ind, [sku_id])
        band = DemandBand(
            p10=[p["p10"] for p in forecast],
            p50=[p["p50"] for p in forecast],
            p90=[p["p90"] for p in forecast],
        )
        score, _ = confidence_for(band, weekly.get(sku_id), run)
        reasons = plain_readiness(score)
        if shown is None:
            shown = score.score
    if shown is not None:
        facts.append(f"Forecast data score is {shown} out of 100")
    return facts, reasons


async def _warehouses(
    session: AsyncSession, tenant_id: uuid.UUID, industry: str, sku_id: uuid.UUID, now: datetime
) -> tuple[list[dict], float | None, bool]:
    cover = await coverage(
        session, tenant_id=tenant_id, industry=industry, now=now, sku_ids=[sku_id]
    )
    if not cover["skus"]:
        return [], None, False
    item = cover["skus"][0]
    places = (
        (await session.execute(select(Location).where(Location.tenant_id == tenant_id)))
        .scalars()
        .all()
    )
    names = {place.code: display_name(place.code, place.name) for place in places}
    rows = []
    for level in item["locations"]:
        code = normalize_code(level["location"]) or level["location"]
        rows.append(
            {
                "name": names.get(code, display_name(code, level["location"])),
                "available_units": level["available_units"],
                "weekly_units": level["location_demand"]["weekly_units"],
                "cover_days": level["cover_days"],
                "status": level["status"],
            }
        )
    rows.sort(key=lambda row: row["name"])
    return rows, item["sku_wide"]["cover_days"], bool(item["lead_time_assumed"])


def _hybrid_block(run: HybridRun | None) -> dict[str, Any] | None:
    if run is None:
        return None
    return {
        "shift_pct": run.shift_pct,
        "drivers": run.drivers,
        "message": f"Trend signals moved every SKU by the same {run.shift_pct:+.1f}%. "
        "This has not been proven to improve accuracy.",
    }


async def why(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    industry: str,
    sku_id: uuid.UUID,
    source: str = "baseline",
    now: datetime | None = None,
) -> dict[str, Any] | None:
    now = now or datetime.now(UTC)
    inputs = await load_inputs(session, tenant_id=tenant_id, industry=industry, now=now)
    sid = str(sku_id)
    rank = inputs.company.ranking.ranks.get(sid)
    run = inputs.run
    if run is None or rank is None:
        return None
    meta = inputs.company.meta[sid]
    decisions = inputs.open_decisions.get(sid, [])
    decision = primary(decisions)
    hybrid = (
        await latest_hybrid(session, tenant_id, IndustryCode(industry))
        if source == "hybrid"
        else None
    )
    warehouses, cover_days, assumed = await _warehouses(session, tenant_id, industry, sku_id, now)
    advice = with_cover(inputs.advice[sid], cover_days)
    facts, reasons = await _facts(
        session, run, decision, sku_id, meta, IndustryCode(industry), now, tenant_id
    )
    flags: list[str] = []
    if meta.available_units is not None and meta.available_units <= 0:
        flags.append("This SKU is out of stock, so recent sales may be lower than real demand.")
    if assumed:
        flags.append("The supplier's lead time is assumed, not recorded.")
    if decision is not None and decision.kind == "purchase_order":
        flags.append(BUYING_SHEET_NOTE)
    others = [
        other_action(item, inputs.min_confidence) for item in decisions if item is not decision
    ]
    working = (
        order_working(decision.inputs, decision.units)
        if decision is not None and decision.kind == "purchase_order"
        else []
    )
    return {
        "title": _title(advice, decision),
        "sku_code": meta.sku_code,
        "product_name": meta.product_name,
        "variant": meta.variant,
        "group": rank.group,
        "lead": lead_sentence(advice, decision),
        "speed": speed_sentence(rank.units_per_week, rank.faster_than_pct, rank.no_recent_sales),
        "working": working,
        "facts": facts,
        "readiness_reasons": reasons,
        "warehouses": warehouses,
        "other_actions": others,
        "flags": flags,
        "decision_id": advice.decision_id,
        "run_id": str(run.id),
        "hybrid": _hybrid_block(hybrid),
    }
