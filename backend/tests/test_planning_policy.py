"""Ordering reads the planning settings people set (spec C-D2, C-D4)."""

from app.schemas.planning import REVIEW_DAYS, PlanningRules
from app.services.decision_builder import load_policy
from app.services.decision_engine import PolicyConfig


def test_no_settings_keep_the_engine_defaults() -> None:
    policy = load_policy(None)
    assert (policy.service_level, policy.review_period_days) == (0.97, 28)


def test_the_shown_defaults_are_the_engine_defaults() -> None:
    rules = PlanningRules()
    assert rules.service_level == PolicyConfig().service_level
    assert REVIEW_DAYS[rules.review_cadence] == PolicyConfig().review_period_days


def test_ordering_uses_the_saved_planning_settings() -> None:
    policy = load_policy({"planning": {"service_level": 0.9, "review_cadence": "biweekly"}})
    assert (policy.service_level, policy.review_period_days) == (0.9, 14)


def test_settings_saved_by_the_old_onboarding_step_count() -> None:
    policy = load_policy({"planning": {"rules": {"default_service_level": 0.95, "review_cadence": "weekly"}}})
    assert (policy.service_level, policy.review_period_days) == (0.95, 7)


def test_explicit_decision_keys_still_win() -> None:
    policy = load_policy(
        {"planning": {"service_level": 0.9}, "decisions": {"service_level": 0.99, "review_period_days": 3}}
    )
    assert (policy.service_level, policy.review_period_days) == (0.99, 3)
