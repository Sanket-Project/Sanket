"""The Good / Mid / Low board: rank every SKU, then load detail for one page of cards."""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.calendar import current_week_start, week_bucket, week_start, week_start_instant
from app.models.enums import IndustryCode
from app.models.forecast import ForecastResult, ForecastRun
from app.models.inventory import InventoryLevel
from app.models.location import Location
from app.models.product import Product, Sku
from app.models.recommendation import Recommendation
from app.models.sales import HistoricalSale
from app.models.tenant import Tenant
from app.services.coverage import coverage
from app.services.decision_builder import latest_completed_run, load_policy
from app.services.hybrid_board import HybridRun, hybrid_weeks, latest_hybrid
from app.services.locations import display_name
from app.services.planning_inputs import is_run_fresh, run_age_days, stock_is_stale
from app.services.sales_window import first_sales, sku_sales_windows
from app.services.sku_advice import (
    ACTION_KINDS,
    Advice,
    DecisionView,
    advise,
    needs_action,
    sort_key,
    summary_bucket,
    with_cover,
)
from app.services.sku_performance import Ranking, SkuSales, rank_skus

GROUPS = ("good", "mid", "low", "new")
CARDS_PER_GROUP = 6
HISTORY_WEEKS = 12
FORECAST_WEEKS = 8


@dataclass(frozen=True, slots=True)
class SkuMeta:
    sku_id: uuid.UUID
    sku_code: str
    product_name: str
    description: str | None
    variant: str | None
    available_units: float | None
    units_90: float
    first_sale: datetime | None


@dataclass(frozen=True, slots=True)
class CompanyRanking:
    ranking: Ranking
    meta: dict[str, SkuMeta]
    stock: dict[uuid.UUID, Any]
    latest_stock: datetime | None


@dataclass(slots=True)
class BoardInputs:
    run: ForecastRun | None
    company: CompanyRanking
    advice: dict[str, Advice] = field(default_factory=dict)
    open_decisions: dict[str, list[DecisionView]] = field(default_factory=dict)
    page_block: str | None = None
    min_confidence: int = 60


def _variant(attributes: dict | None) -> str | None:
    attrs = attributes or {}
    parts = [str(attrs[key]) for key in ("color", "size") if attrs.get(key)]
    return " ".join(parts) or None


async def company_ranking(
    session: AsyncSession, *, tenant_id: uuid.UUID, industry: str, now: datetime
) -> CompanyRanking:
    ind = IndustryCode(industry)
    rows = (
        await session.execute(
            select(
                Sku.id, Sku.sku_code, Sku.description, Sku.attributes, Sku.created_at, Product.name
            )
            .join(Product, Product.id == Sku.product_id)
            .where(
                Sku.tenant_id == tenant_id,
                Sku.industry == ind,
                Sku.is_active.is_(True),
                Product.tenant_id == tenant_id,
            )
        )
    ).all()
    windows = await sku_sales_windows(session, tenant_id, ind, now)
    firsts = await first_sales(session, tenant_id, ind, now)
    stock_rows = (
        await session.execute(
            select(
                InventoryLevel.sku_id,
                func.sum(
                    func.greatest(0, InventoryLevel.on_hand_units - InventoryLevel.reserved_units)
                ).label("available"),
                func.min(InventoryLevel.as_of).label("oldest"),
                func.max(InventoryLevel.as_of).label("newest"),
            )
            .where(InventoryLevel.tenant_id == tenant_id, InventoryLevel.industry == ind)
            .group_by(InventoryLevel.sku_id)
        )
    ).all()
    stock = {row.sku_id: row for row in stock_rows}
    meta: dict[str, SkuMeta] = {}
    sales: list[SkuSales] = []
    for row in rows:
        window = windows.get(row.id)
        level = stock.get(row.id)
        units = float(window.units_90) if window else 0.0
        available = float(level.available or 0) if level else None
        sales.append(SkuSales(str(row.id), units, firsts.get(row.id), available, row.created_at))
        meta[str(row.id)] = SkuMeta(
            row.id,
            row.sku_code,
            row.name,
            row.description,
            _variant(row.attributes),
            available,
            units,
            firsts.get(row.id),
        )
    newest = [row.newest for row in stock_rows if row.newest is not None]
    return CompanyRanking(rank_skus(sales, now), meta, stock, max(newest) if newest else None)


async def _decisions(
    session: AsyncSession, tenant_id: uuid.UUID, ind: IndustryCode, run_id: uuid.UUID, now: datetime
) -> tuple[dict[str, list[DecisionView]], dict[str, DecisionView]]:
    rows = (
        (
            await session.execute(
                select(Recommendation).where(
                    Recommendation.tenant_id == tenant_id,
                    Recommendation.industry == ind,
                    Recommendation.run_id == run_id,
                    Recommendation.status.in_(("open", "accepted", "dismissed")),
                )
            )
        )
        .scalars()
        .all()
    )
    ids = {lid for rec in rows for lid in (rec.location_id, rec.source_location_id) if lid}
    places = (
        (await session.execute(select(Location).where(Location.id.in_(ids)))).scalars().all()
        if ids
        else []
    )
    # Keyed by id, but looked up with a decision's optional location ids.
    names: dict[uuid.UUID | None, str] = {
        place.id: display_name(place.code, place.name) for place in places
    }
    current: dict[str, list[DecisionView]] = {}
    decided: dict[str, DecisionView] = {}
    for rec in rows:
        sku, status = str(rec.sku_id), str(rec.status)
        view = DecisionView(
            id=str(rec.id),
            kind=str(rec.kind),
            urgency=str(rec.urgency),
            confidence=rec.confidence,
            units=rec.recommended_units,
            inputs=rec.inputs or {},
            economics=rec.economics or {},
            destination=names.get(rec.location_id),
            source=names.get(rec.source_location_id),
            status=status,
            decided_at=rec.decided_at,
        )
        if status == "open":
            if rec.expires_at is None or rec.expires_at > now:
                current.setdefault(sku, []).append(view)
        elif view.kind in ACTION_KINDS:
            decided[sku] = view
    return current, decided


def _page_block(run: ForecastRun, now: datetime) -> str | None:
    if not is_run_fresh(run, now):
        age = run_age_days(run, now)
        return (
            f"The forecast is {age:.0f} days old. Refresh it to get advice."
            if age is not None
            else "Refresh the forecast to get advice."
        )
    if not (run.metrics or {}).get("decisions_refreshed_at"):
        return "Advice hasn't been worked out for this forecast yet."
    return None


def _sku_block(level: Any, has_forecast: bool, now: datetime) -> str | None:
    if not has_forecast:
        return "No forecast for this SKU yet."
    if level is None:
        return "No stock recorded for this SKU."
    if stock_is_stale(level.oldest, now):
        oldest = level.oldest if level.oldest.tzinfo else level.oldest.replace(tzinfo=UTC)
        return f"Stock was last updated {(now - oldest).days} days ago."
    return None


async def load_inputs(
    session: AsyncSession, *, tenant_id: uuid.UUID, industry: str, now: datetime
) -> BoardInputs:
    ind = IndustryCode(industry)
    company = await company_ranking(session, tenant_id=tenant_id, industry=industry, now=now)
    run = await latest_completed_run(session, tenant_id, ind)
    if run is None:
        return BoardInputs(None, company)
    tenant = await session.get(Tenant, tenant_id)
    min_confidence = load_policy(tenant.settings if tenant else None).min_confidence_to_act
    forecast_ids = set(
        (
            await session.execute(
                select(ForecastResult.sku_id)
                .where(
                    ForecastResult.tenant_id == tenant_id,
                    ForecastResult.run_id == run.id,
                    ForecastResult.forecast_date >= current_week_start(now),
                )
                .distinct()
            )
        )
        .scalars()
        .all()
    )
    current, decided = await _decisions(session, tenant_id, ind, run.id, now)
    if not is_run_fresh(run, now):
        current = {}  # Advice waits for a fresh forecast, and the pop-up must say the same.
    block = _page_block(run, now)
    advice: dict[str, Advice] = {}
    for sid, rank in company.ranking.ranks.items():
        meta = company.meta[sid]
        has_forecast = meta.sku_id in forecast_ids or rank.no_recent_sales
        reason = _sku_block(company.stock.get(meta.sku_id), has_forecast, now)
        if reason is None and not rank.no_recent_sales:
            reason = block
        advice[sid] = advise(
            rank=rank,
            decisions=current.get(sid, []),
            decided=decided.get(sid),
            blocked_reason=reason,
            available_units=meta.available_units,
            min_confidence=min_confidence,
        )
    return BoardInputs(run, company, advice, current, block, min_confidence)


def _matches(inputs: BoardInputs, sid: str, search: str, needs: bool, filter_: str | None) -> bool:
    meta, advice = inputs.company.meta[sid], inputs.advice[sid]
    if (
        search
        and search.lower()
        not in f"{meta.sku_code} {meta.product_name} {meta.description or ''}".lower()
    ):
        return False
    if needs and not needs_action(advice):
        return False
    return filter_ is None or summary_bucket(advice) == filter_


def ordered_ids(
    inputs: BoardInputs, group: str, search: str, needs: bool, filter_: str | None
) -> list[str]:
    ranks = inputs.company.ranking.ranks
    ids = [
        sid
        for sid, rank in ranks.items()
        if (group == "all" or rank.group == group) and _matches(inputs, sid, search, needs, filter_)
    ]
    ids.sort(
        key=lambda sid: (
            sort_key(inputs.advice[sid]),
            -ranks[sid].units_per_week,
            inputs.company.meta[sid].sku_code,
        )
    )
    return ids


async def recent_weeks(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    ind: IndustryCode,
    meta: list[SkuMeta],
    now: datetime,
) -> dict[uuid.UUID, list[dict]]:
    """The last complete weeks. Zero is an observed zero; weeks before the first sale are left out."""
    if not meta:
        return {}
    this_week = current_week_start(now)
    start = this_week - timedelta(weeks=HISTORY_WEEKS)
    week = week_bucket(HistoricalSale.sale_time).label("week")
    rows = (
        await session.execute(
            select(HistoricalSale.sku_id, week, func.sum(HistoricalSale.units_sold).label("units"))
            .where(
                HistoricalSale.tenant_id == tenant_id,
                HistoricalSale.industry == ind,
                HistoricalSale.sku_id.in_([m.sku_id for m in meta]),
                HistoricalSale.sale_time >= week_start_instant(start),
                HistoricalSale.sale_time < week_start_instant(this_week),
            )
            .group_by(HistoricalSale.sku_id, week)
        )
    ).all()
    units = {(row.sku_id, row.week.date()): float(row.units or 0) for row in rows}
    out: dict[uuid.UUID, list[dict]] = {}
    for item in meta:
        if item.first_sale is None:
            out[item.sku_id] = []
            continue
        cursor = max(start, week_start(item.first_sale))
        points = []
        while cursor < this_week:
            points.append(
                {"week": cursor.isoformat(), "units": units.get((item.sku_id, cursor), 0.0)}
            )
            cursor += timedelta(weeks=1)
        out[item.sku_id] = points
    return out


async def forecast_weeks(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    run_id: uuid.UUID,
    ids: list[uuid.UUID],
    now: datetime,
) -> dict[uuid.UUID, list[dict]]:
    if not ids:
        return {}
    rows = (
        await session.execute(
            text("""
        SELECT sku_id, forecast_date, avg(p10) p10, avg(p50) p50, avg(p90) p90
        FROM forecast_results
        WHERE tenant_id=:t AND run_id=:r AND forecast_date>=:week AND sku_id=ANY(CAST(:ids AS uuid[]))
        GROUP BY sku_id, forecast_date ORDER BY sku_id, forecast_date
    """),
            {"t": tenant_id, "r": run_id, "week": current_week_start(now), "ids": ids},
        )
    ).all()
    out: dict[uuid.UUID, list[dict]] = {}
    for row in rows:
        points = out.setdefault(row.sku_id, [])
        if len(points) < FORECAST_WEEKS:
            points.append(
                {
                    "week": row.forecast_date.isoformat(),
                    "p10": float(row.p10),
                    "p50": float(row.p50),
                    "p90": float(row.p90),
                }
            )
    return out


def trend_pct(history: list[dict]) -> int | None:
    """Last 4 complete weeks against the 4 before."""
    if len(history) < 8:
        return None
    recent = sum(point["units"] for point in history[-4:])
    earlier = sum(point["units"] for point in history[-8:-4])
    return None if earlier <= 0 else round((recent - earlier) / earlier * 100)


async def _cards(
    session: AsyncSession,
    inputs: BoardInputs,
    ids: list[str],
    *,
    run: ForecastRun,
    tenant_id: uuid.UUID,
    industry: str,
    now: datetime,
    hybrid: HybridRun | None = None,
) -> dict[str, dict]:
    if not ids:
        return {}
    ind = IndustryCode(industry)
    meta = [inputs.company.meta[sid] for sid in ids]
    uuids = [item.sku_id for item in meta]
    history = await recent_weeks(session, tenant_id, ind, meta, now)
    forecast = (
        await hybrid_weeks(session, tenant_id, hybrid.id, uuids, now, FORECAST_WEEKS)
        if hybrid
        else await forecast_weeks(session, tenant_id, run.id, uuids, now)
    )
    cover = await coverage(session, tenant_id=tenant_id, industry=industry, now=now, sku_ids=uuids)
    cover_days = {item["sku_id"]: item["sku_wide"]["cover_days"] for item in cover["skus"]}
    cards: dict[str, dict] = {}
    for sid, item in zip(ids, meta, strict=True):
        rank = inputs.company.ranking.ranks[sid]
        advice = with_cover(inputs.advice[sid], cover_days.get(sid))
        cards[sid] = {
            "sku_id": sid,
            "sku_code": item.sku_code,
            "product_name": item.product_name,
            "variant": item.variant,
            "group": rank.group,
            "speed": {
                "units_per_week": round(rank.units_per_week, 1),
                "units_90": item.units_90,
                "faster_than_pct": rank.faster_than_pct,
            },
            "trend_pct": trend_pct(history.get(item.sku_id, [])),
            "history": history.get(item.sku_id, []),
            "forecast": forecast.get(item.sku_id, []),
            "cover_days": cover_days.get(sid),
            "advice": {
                "state": advice.state,
                "kind": advice.kind,
                "text": advice.text,
                "note": advice.note,
                "urgency": advice.urgency,
                "more_actions": advice.more_actions,
                "decision_id": advice.decision_id,
            },
        }
    return cards


def _advice_status(inputs: BoardInputs, run: ForecastRun, now: datetime) -> dict[str, Any]:
    updated = (run.metrics or {}).get("decisions_refreshed_at")
    current = updated is not None and inputs.page_block is None
    latest = inputs.company.latest_stock
    if current and updated is not None and latest is not None:
        current = datetime.fromisoformat(updated) >= (
            latest if latest.tzinfo else latest.replace(tzinfo=UTC)
        )
    return {
        "updated_at": updated,
        "current": current,
        "blocked_reason": inputs.page_block,
        "forecast_too_old": not is_run_fresh(run, now),
    }


def _run_block(run: ForecastRun) -> dict[str, Any]:
    metrics = run.metrics or {}
    return {
        "id": str(run.id),
        "completed_at": run.completed_at.isoformat() if run.completed_at else None,
        "horizon_weeks": run.horizon_weeks,
        "source": metrics.get("model") or next(iter(run.model_stack or []), None),
    }


def _empty(state: str, reason: str, inputs: BoardInputs) -> dict[str, Any]:
    return {
        "state": state,
        "reason": reason,
        "run": _run_block(inputs.run) if inputs.run else None,
        "advice": {
            "updated_at": None,
            "current": False,
            "blocked_reason": None,
            "forecast_too_old": False,
        },
        "summary": {"order": 0, "move": 0, "excess": 0, "needs_check": 0},
        "groups": {},
        "hybrid": None,
        "hidden_no_stock_no_sales": inputs.company.ranking.hidden_no_stock_no_sales,
    }


async def board(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    industry: str,
    source: str = "baseline",
    search: str = "",
    needs: bool = False,
    filter_: str | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    inputs = await load_inputs(session, tenant_id=tenant_id, industry=industry, now=now)
    if inputs.run is None:
        return _empty("no_forecast", "Run a forecast to see how each SKU is doing.", inputs)
    hybrid = (
        await latest_hybrid(session, tenant_id, IndustryCode(industry))
        if source == "hybrid"
        else None
    )
    if source == "hybrid" and hybrid is None:
        return _empty("no_hybrid_run", "Run a scenario to see trend signals on your SKUs.", inputs)
    ranking = inputs.company.ranking
    if not any(item.units_90 > 0 for item in inputs.company.meta.values()):
        return _empty("no_sales", "Import sales from the last 90 days to rank your SKUs.", inputs)
    groups = ("all",) if ranking.too_few else GROUPS
    ordered = {
        group: ordered_ids(inputs, group, search.strip(), needs, filter_) for group in groups
    }
    shown = [sid for ids in ordered.values() for sid in ids[:CARDS_PER_GROUP]]
    cards = await _cards(
        session,
        inputs,
        shown,
        run=inputs.run,
        tenant_id=tenant_id,
        industry=industry,
        now=now,
        hybrid=hybrid,
    )
    summary = {"order": 0, "move": 0, "excess": 0, "needs_check": 0}
    for advice in inputs.advice.values():
        bucket = summary_bucket(advice)
        if bucket:
            summary[bucket] += 1
    return {
        "state": "few_skus" if ranking.too_few else "ready",
        "reason": None,
        "run": _run_block(inputs.run),
        "advice": _advice_status(inputs, inputs.run, now),
        "summary": summary,
        "groups": {
            group: {"count": len(ids), "cards": [cards[sid] for sid in ids[:CARDS_PER_GROUP]]}
            for group, ids in ordered.items()
        },
        "hybrid": None
        if hybrid is None
        else {
            "run_id": str(hybrid.id),
            "shift_pct": hybrid.shift_pct,
            "completed_at": hybrid.completed_at.isoformat() if hybrid.completed_at else None,
        },
        "hidden_no_stock_no_sales": ranking.hidden_no_stock_no_sales,
    }


async def board_cards(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    industry: str,
    group: str,
    source: str = "baseline",
    search: str = "",
    needs: bool = False,
    filter_: str | None = None,
    offset: int = 0,
    limit: int = 24,
    now: datetime | None = None,
) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    inputs = await load_inputs(session, tenant_id=tenant_id, industry=industry, now=now)
    empty = {"group": group, "total": 0, "offset": offset, "limit": limit, "cards": []}
    if inputs.run is None:
        return empty
    hybrid = (
        await latest_hybrid(session, tenant_id, IndustryCode(industry))
        if source == "hybrid"
        else None
    )
    if source == "hybrid" and hybrid is None:
        return empty  # Never the normal forecast standing in for a scenario that hasn't run.
    ids = ordered_ids(inputs, group, search.strip(), needs, filter_)
    page = ids[offset : offset + limit]
    cards = await _cards(
        session,
        inputs,
        page,
        run=inputs.run,
        tenant_id=tenant_id,
        industry=industry,
        now=now,
        hybrid=hybrid,
    )
    return {
        "group": group,
        "total": len(ids),
        "offset": offset,
        "limit": limit,
        "cards": [cards[sid] for sid in page],
    }
