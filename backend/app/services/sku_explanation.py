"""The words and sums in the "Why this advice?" pop-up. Pure and deterministic: no AI model."""

from __future__ import annotations

from typing import Any

from app.services.forecast_confidence import ConfidenceScore
from app.services.sku_advice import Advice, DecisionView, describe

BUYING_SHEET_NOTE = (
    "The Buying Sheet can show a different number. It plans for the days you pick "
    "and doesn't add a safety buffer."
)

# One plain sentence for each deduction code in forecast_confidence.score_confidence. The engine's own
# wording is never shown, so a code with no sentence here is dropped rather than leaked.
READINESS_SENTENCES = {
    "insufficient_history": "There isn't enough sales history yet for a reliable forecast",
    "short_history": "There isn't much sales history yet, so seasonal patterns aren't well known",
    "highly_intermittent": "Most weeks have no sales at all, so demand is hard to predict",
    "intermittent": "Several weeks have no sales, so demand is harder to predict",
    "stale_data": "No sales have been recorded for a long time, so the sales data may be out of date",
    "aging_data": "The most recent sale was a while ago, so the forecast may be out of date",
    "wide_interval": "Sales for this SKU swing a lot, so the forecast is less certain",
    "moderate_interval": "Sales for this SKU swing quite a bit, so the forecast is a little less certain",
    "volatile_demand": "Weekly sales have been very uneven, so the forecast is harder to trust",
    "poor_backtest": "The last time the forecast was checked against real sales, it was well off",
    "fair_backtest": "The last time the forecast was checked against real sales, it was a bit off",
    "zero_shot": "The forecast hasn't learned from your own sales patterns yet",
}


def order_working(inputs: dict, units: int) -> list[dict]:
    """Rows that add up exactly to the order, so the user can check the sum."""
    available = max(
        0.0, float(inputs.get("on_hand_units", 0)) - float(inputs.get("reserved_units", 0))
    )
    buffer = inputs.get("protection_safety_stock_units", inputs.get("safety_stock_units", 0))
    rows: list[dict[str, Any]] = [
        {
            "label": f"Expected sales in the next {inputs.get('protection_days')} days",
            "units": round(float(inputs.get("demand_p50_over_window", 0))),
        },
        {"label": "Extra buffer in case sales run high", "units": round(float(buffer))},
        {"label": "Stock you already have", "units": -round(available)},
        {
            "label": "Stock already on the way",
            "units": -round(float(inputs.get("inbound_units", 0))),
        },
    ]
    rounding = units - sum(row["units"] for row in rows)
    moq = int(inputs.get("moq") or 1)
    if rounding < 0 and inputs.get("shelf_life_limited"):
        rows.append({"label": "Reduced to sell before expiry", "units": rounding})
    elif rounding:
        label = f"Rounded up to the minimum order of {moq}" if moq > 1 else "Rounded to whole units"
        rows.append({"label": label, "units": rounding})
    rows.append({"label": "Order now", "units": units, "total": True})
    return rows


def _order_lead(decision: DecisionView) -> str:
    days, lead = decision.inputs.get("days_of_cover"), decision.inputs.get("lead_time_days")
    if days is None:
        return f"This order covers your expected sales for the next {decision.inputs.get('protection_days')} days."
    if days <= (lead or 0):
        return (
            f"You'll run out in about {days:.0f} days, but new stock takes {lead} days to arrive. "
            "Ordering now keeps it on the shelf."
        )
    return f"Stock lasts about {days:.0f} days and new stock takes {lead} days to arrive, so the next order is due."


def lead_sentence(advice: Advice, decision: DecisionView | None) -> str:
    if advice.state == "blocked":
        return advice.note
    if advice.state == "check":
        return "The numbers suggest an order, but the forecast data is weak, so check it before ordering."
    if advice.state == "decided":
        return advice.text + "."
    if advice.kind == "no_sales":
        return "None of this stock has sold in 90 days, so it's tying up money and space."
    if decision is not None and decision.kind == "purchase_order":
        return _order_lead(decision)
    if decision is not None and decision.kind in ("allocation", "transfer"):
        return (
            f"{decision.destination} is running low and {decision.source} can supply it, "
            "so moving stock is quicker than ordering more."
        )
    if decision is not None and decision.kind == "excess_stock":
        return "You hold more stock than you'll sell in the coming weeks, so ordering more would tie up money."
    return "Your stock covers expected sales, so there's nothing to do right now."


def speed_sentence(
    units_per_week: float, faster_than_pct: int | None, no_recent_sales: bool
) -> str:
    if no_recent_sales:
        return "Hasn't sold in the last 90 days."
    base = f"Sells about {units_per_week:.0f} a week"
    return (
        f"{base}, faster than {faster_than_pct}% of your SKUs."
        if faster_than_pct is not None
        else f"{base}."
    )


def other_action(decision: DecisionView, min_confidence: int) -> str:
    """One line for "Also suggested". Safety buffer changes never reach the card, so they appear here."""
    if decision.kind == "safety_stock_update":
        return f"Set the safety buffer to {decision.units:,} units"
    return describe(decision, min_confidence).text


def plain_readiness(score: ConfidenceScore) -> list[str]:
    """Why the forecast data lost points, in plain words. Only deductions with a sentence appear."""
    return [
        READINESS_SENTENCES[item["code"]]
        for item in score.deductions
        if item.get("code") in READINESS_SENTENCES
    ]
