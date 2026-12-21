from datetime import UTC, datetime

from app.services.sku_advice import (
    Advice,
    DecisionView,
    advise,
    needs_action,
    sort_key,
    summary_bucket,
    with_cover,
)
from app.services.sku_performance import SkuRank

GOOD = SkuRank("good", 20.0, 80)
DEAD = SkuRank("low", 0.0, no_recent_sales=True)


def order(units=140, urgency="high", confidence=80, **inputs):
    return DecisionView(id="d1", kind="purchase_order", urgency=urgency, confidence=confidence, units=units,
                        inputs={"days_of_cover": 9.2, "lead_time_days": 14, **inputs}, economics={})


def run(rank=GOOD, decisions=(), decided=None, blocked=None, available=10.0):
    return advise(rank=rank, decisions=list(decisions), decided=decided, blocked_reason=blocked,
                  available_units=available, min_confidence=60)


def test_urgent_order_says_this_week_and_explains_the_gap():
    advice = run(decisions=[order()])
    assert advice.state == "act"
    assert advice.text == "Order 140 units this week"
    assert advice.note == "Stock lasts 9 days, supplier takes 14"


def test_low_confidence_order_is_a_check():
    advice = run(decisions=[order(confidence=40)])
    assert advice.state == "check"
    assert advice.text == "Check before ordering"
    assert "40 out of 100" in advice.note


def test_most_urgent_decision_wins_and_the_rest_are_counted():
    move = DecisionView(id="d2", kind="transfer", urgency="critical", confidence=80, units=30,
                        inputs={}, economics={}, destination="Pune", source="Delhi")
    advice = run(decisions=[order(urgency="normal"), move])
    assert advice.text == "Move 30 units to Pune"
    assert advice.note == "From Delhi, which has extra"
    assert advice.more_actions == 1


def test_safety_stock_changes_never_reach_the_card():
    update = DecisionView(id="d3", kind="safety_stock_update", urgency="low", confidence=80, units=5,
                          inputs={}, economics={})
    assert run(decisions=[update]).state == "none"


def test_excess_names_the_money_when_known():
    excess = DecisionView(id="d4", kind="excess_stock", urgency="low", confidence=80, units=0, inputs={},
                          economics={"excess_units": 120.0, "capital_locked": 84000.0, "currency": "INR"})
    advice = run(decisions=[excess])
    assert advice.text == "Stop reordering"
    assert advice.note == "120 units extra, INR 84,000 stuck in stock"


def test_blocked_beats_no_action():
    advice = run(blocked="Stock was last updated 40 days ago.")
    assert advice.state == "blocked"
    assert advice.text == "Can't advise yet"
    assert advice.note == "Stock was last updated 40 days ago."


def test_dead_stock_gets_the_card_only_advice():
    advice = run(rank=DEAD, available=45.0)
    assert (advice.state, advice.kind) == ("act", "no_sales")
    assert advice.text == "Clear or stop stocking"
    assert advice.note == "45 units left, none sold in 90 days"
    assert advice.decision_id is None


def test_dead_stock_with_no_stock_record_does_not_claim_zero_units():
    advice = run(rank=DEAD, available=None)
    assert advice.note == "Stock isn't recorded, none sold in 90 days"


def test_decided_reports_what_the_user_did():
    done = DecisionView(id="d5", kind="purchase_order", urgency="high", confidence=80, units=10, inputs={},
                        economics={}, status="accepted", decided_at=datetime(2026, 11, 2, tzinfo=UTC))
    advice = run(decided=done)
    assert advice.state == "decided"
    assert advice.text == "You accepted this order on 2 Nov"


def test_no_action_gains_cover_later():
    advice = with_cover(run(), 52.4)
    assert (advice.state, advice.text, advice.note) == ("none", "No action needed", "Stock lasts 52 days")
    assert with_cover(run(), None).note == ""


def test_buckets_and_action_flags():
    assert summary_bucket(run(decisions=[order()])) == "order"
    assert summary_bucket(run(blocked="x")) == "needs_check"
    assert summary_bucket(run()) is None
    assert needs_action(run(decisions=[order()])) is True
    assert needs_action(run()) is False


def test_sort_puts_urgent_action_first_and_no_action_last():
    urgent = run(decisions=[order(urgency="critical")])
    normal = run(decisions=[order(urgency="normal")])
    check = run(decisions=[order(confidence=10)])
    blocked = run(blocked="x")
    none = run()
    ordered = sorted([none, blocked, check, normal, urgent], key=sort_key)
    assert ordered == [urgent, normal, check, blocked, none]
    assert isinstance(urgent, Advice)
