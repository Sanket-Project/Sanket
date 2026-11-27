import inspect
import re

from app.services import forecast_confidence
from app.services.forecast_confidence import ConfidenceFeatures, ConfidenceScore, score_confidence
from app.services.sku_advice import Advice, DecisionView
from app.services.sku_explanation import (
    READINESS_SENTENCES,
    lead_sentence,
    order_working,
    other_action,
    plain_readiness,
    speed_sentence,
)

JARGON = ("p10", "p90", "median", "ensemble", "backtest", "zero-shot", "zero_shot", "interval", "z-score", "wape")

INPUTS = {"protection_days": 42, "demand_p50_over_window": 180.4, "safety_stock_units": 39.7,
          "on_hand_units": 70.0, "reserved_units": 10.0, "inbound_units": 20.0, "moq": 1}


def test_working_adds_up_exactly_to_the_order():
    rows = order_working(INPUTS, 140)
    assert [row["label"] for row in rows[:4]] == [
        "Expected sales in the next 42 days", "Extra buffer in case sales run high",
        "Stock you already have", "Stock already on the way"]
    assert sum(row["units"] for row in rows[:-1]) == rows[-1]["units"] == 140
    assert rows[-1] == {"label": "Order now", "units": 140, "total": True}


def test_minimum_order_rounding_gets_its_own_row():
    rows = order_working({**INPUTS, "moq": 50}, 150)
    assert rows[-2] == {"label": "Rounded up to the minimum order of 50", "units": 10}
    assert sum(row["units"] for row in rows[:-1]) == 150


def test_shelf_life_explanation_reconciles_the_protection_buffer_and_limit():
    rows = order_working(
        {**INPUTS, "safety_stock_units": 12, "protection_safety_stock_units": 40.0,
         "shelf_life_limited": True, "moq": 12},
        48,
    )
    assert rows[1]["units"] == 40
    assert rows[-2] == {"label": "Reduced to sell before expiry", "units": -92}
    assert sum(row["units"] for row in rows[:-1]) == 48


def test_small_rounding_differences_still_add_up():
    rows = order_working({**INPUTS, "demand_p50_over_window": 180.5, "safety_stock_units": 39.5}, 141)
    assert sum(row["units"] for row in rows[:-1]) == 141


def test_lead_says_why_ordering_now_matters():
    decision = DecisionView(id="d", kind="purchase_order", urgency="high", confidence=80, units=140,
                            inputs={"days_of_cover": 9.1, "lead_time_days": 14})
    advice = Advice("act", "Order 140 units this week", kind="purchase_order")
    assert lead_sentence(advice, decision).startswith("You'll run out in about 9 days")


def test_lead_for_each_other_state():
    assert "nothing to do" in lead_sentence(Advice("none", "No action needed"), None)
    assert lead_sentence(Advice("blocked", "Can't advise yet", "Stock is old."), None) == "Stock is old."
    assert "sold in 90 days" in lead_sentence(Advice("act", "Clear", kind="no_sales"), None)


def test_speed_sentence():
    assert speed_sentence(28.1, 85, False) == "Sells about 28 a week, faster than 85% of your SKUs."
    assert speed_sentence(0, None, True) == "Hasn't sold in the last 90 days."
    assert speed_sentence(3.2, None, False) == "Sells about 3 a week."


def test_also_suggested_names_a_safety_buffer_change_and_describes_the_rest():
    buffer = DecisionView(id="s", kind="safety_stock_update", urgency="low", confidence=80, units=40)
    assert other_action(buffer, 60) == "Set the safety buffer to 40 units"
    move = DecisionView(id="m", kind="transfer", urgency="normal", confidence=80, units=12,
                        destination="Pune", source="Delhi")
    assert other_action(move, 60) == "Move 12 units to Pune"


def _engine_codes() -> set[str]:
    """Every deduction code score_confidence can emit, read from its source so a new one fails here."""
    return set(re.findall(r'deduct\(\s*"(\w+)"', inspect.getsource(forecast_confidence.score_confidence)))


# Between them these trigger every deduction (each pair below is an if/elif, so one set cannot hit both).
WEAK = ConfidenceFeatures(history_weeks=5, zero_weeks_ratio=0.7, days_since_last_sale=120,
                          relative_interval_width=2.0, demand_cv=1.5, backtest_wape=0.6, zero_shot=True)
FAIR = ConfidenceFeatures(history_weeks=30, zero_weeks_ratio=0.4, days_since_last_sale=45,
                          relative_interval_width=1.0, backtest_wape=0.4)


def test_every_code_the_engine_can_emit_has_a_plain_sentence():
    codes = _engine_codes()
    assert len(codes) == 12
    assert codes <= set(READINESS_SENTENCES)
    emitted = {d["code"] for f in (WEAK, FAIR) for d in score_confidence(f).deductions}
    assert emitted == codes  # The source scan and the real engine agree.


def test_the_plain_sentences_use_no_engine_words():
    for sentence in READINESS_SENTENCES.values():
        assert not [word for word in JARGON if word in sentence.lower()], sentence


def test_plain_readiness_gives_one_plain_line_per_deduction_and_never_engine_text():
    for features in (WEAK, FAIR):
        score = score_confidence(features)
        lines = plain_readiness(score)
        assert len(lines) == len(score.deductions) > 0
        for line in lines:
            assert not [word for word in JARGON if word in line.lower()], line
        assert not set(lines) & set(score.reasons)


def test_plain_readiness_drops_the_engines_positive_lines():
    score = score_confidence(ConfidenceFeatures(history_weeks=120, backtest_wape=0.1, models_in_ensemble=4))
    assert any("ensemble" in reason for reason in score.reasons)  # The engine does say it.
    assert not score.deductions
    assert plain_readiness(score) == []


def test_plain_readiness_drops_a_code_it_has_no_sentence_for():
    score = ConfidenceScore(score=50, band="low", reasons=["The p10-p90 range is odd"],
                            deductions=[{"code": "brand_new_code", "points": -5, "detail": "The p10-p90 range is odd"}])
    assert plain_readiness(score) == []


def test_a_wide_range_reads_as_swinging_sales():
    score = score_confidence(ConfidenceFeatures(history_weeks=120, relative_interval_width=2.0))
    assert plain_readiness(score) == ["Sales for this SKU swing a lot, so the forecast is less certain"]
