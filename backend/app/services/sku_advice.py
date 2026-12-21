"""What a SKU card tells the user to do (SKU board spec section 4). Pure: no database."""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import TypedDict

from app.services.sku_performance import SkuRank

ACTION_KINDS = ("purchase_order", "allocation", "transfer", "excess_stock")
_URGENCY = {"critical": 0, "high": 1, "normal": 2, "low": 3}
_STATE_RANK = {"check": 4, "blocked": 5, "decided": 6, "none": 7}
_DECIDED_NOUN = {
    "purchase_order": "order",
    "allocation": "transfer",
    "transfer": "move",
    "excess_stock": "advice",
}


@dataclass(frozen=True, slots=True)
class DecisionView:
    id: str
    kind: str
    urgency: str
    confidence: int
    units: int
    inputs: dict = field(default_factory=dict)
    economics: dict = field(default_factory=dict)
    destination: str | None = None
    source: str | None = None
    status: str = "open"
    decided_at: datetime | None = None


class _AdviceRef(TypedDict):
    """The decision an Advice points back to."""

    kind: str
    urgency: str
    decision_id: str


@dataclass(frozen=True, slots=True)
class Advice:
    state: str
    text: str
    note: str = ""
    kind: str | None = None
    urgency: str | None = None
    more_actions: int = 0
    decision_id: str | None = None


def _order_text(units: int, urgency: str) -> str:
    if urgency in ("critical", "high"):
        return f"Order {units:,} units this week"
    return f"Plan an order of {units:,} units" if urgency == "low" else f"Order {units:,} units"


def _order_note(inputs: dict) -> str:
    days, lead = inputs.get("days_of_cover"), inputs.get("lead_time_days")
    takes = f"supplier takes {lead}" + (" (assumed)" if inputs.get("lead_time_assumed") else "")
    return f"Stock lasts {days:.0f} days, {takes}" if days is not None else takes.capitalize()


def _excess_note(economics: dict) -> str:
    note = f"{economics.get('excess_units', 0):,.0f} units extra"
    capital = economics.get("capital_locked")
    return (
        f"{note}, {economics.get('currency', 'INR')} {capital:,.0f} stuck in stock"
        if capital
        else note
    )


def describe(decision: DecisionView, min_confidence: int) -> Advice:
    common: _AdviceRef = {
        "kind": decision.kind,
        "urgency": decision.urgency,
        "decision_id": decision.id,
    }
    if decision.kind == "purchase_order":
        if decision.confidence < min_confidence:
            return Advice(
                "check",
                "Check before ordering",
                f"Forecast data score is {decision.confidence} out of 100, so confirm "
                f"before ordering {decision.units:,} units",
                **common,
            )
        return Advice(
            "act",
            _order_text(decision.units, decision.urgency),
            _order_note(decision.inputs),
            **common,
        )
    if decision.kind == "allocation":
        return Advice(
            "act",
            f"Send {decision.units:,} units to {decision.destination}",
            f"From {decision.source}",
            **common,
        )
    if decision.kind == "transfer":
        return Advice(
            "act",
            f"Move {decision.units:,} units to {decision.destination}",
            f"From {decision.source}, which has extra",
            **common,
        )
    return Advice("act", "Stop reordering", _excess_note(decision.economics), **common)


def primary(decisions: list[DecisionView]) -> DecisionView | None:
    actions = [d for d in decisions if d.kind in ACTION_KINDS]
    return min(
        actions,
        key=lambda d: (_URGENCY.get(d.urgency, 9), ACTION_KINDS.index(d.kind)),
        default=None,
    )


def advise(
    *,
    rank: SkuRank,
    decisions: list[DecisionView],
    decided: DecisionView | None,
    blocked_reason: str | None,
    available_units: float | None,
    min_confidence: int,
) -> Advice:
    top = primary(decisions)
    if top is not None:
        count = sum(d.kind in ACTION_KINDS for d in decisions)
        return replace(describe(top, min_confidence), more_actions=count - 1)
    if blocked_reason:
        return Advice("blocked", "Can't advise yet", blocked_reason)
    if rank.no_recent_sales:
        left = (
            "Stock isn't recorded"
            if available_units is None
            else f"{available_units:,.0f} units left"
        )
        return Advice(
            "act",
            "Clear or stop stocking",
            f"{left}, none sold in 90 days",
            kind="no_sales",
            urgency="low",
        )
    if decided is not None and decided.decided_at is not None:
        verb = "accepted" if decided.status == "accepted" else "dismissed"
        noun = _DECIDED_NOUN.get(decided.kind, "advice")
        when = f"{decided.decided_at.day} {decided.decided_at:%b}"
        return Advice(
            "decided",
            f"You {verb} this {noun} on {when}",
            kind=decided.kind,
            decision_id=decided.id,
        )
    return Advice("none", "No action needed")


def with_cover(advice: Advice, cover_days: float | None) -> Advice:
    if advice.state != "none" or cover_days is None:
        return advice
    return replace(advice, note=f"Stock lasts {cover_days:.0f} days")


def summary_bucket(advice: Advice) -> str | None:
    if advice.state in ("check", "blocked"):
        return "needs_check"
    if advice.state != "act":
        return None
    if advice.kind == "purchase_order":
        return "order"
    return "move" if advice.kind in ("allocation", "transfer") else "excess"


def needs_action(advice: Advice) -> bool:
    return advice.state in ("act", "check", "blocked")


def sort_key(advice: Advice) -> int:
    if advice.state == "act":
        return _URGENCY.get(advice.urgency or "low", 3)
    return _STATE_RANK[advice.state]
