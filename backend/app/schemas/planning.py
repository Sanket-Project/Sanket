"""Planning settings: what ordering and forecasting actually use.

Three settings, each stored once (spec C-D1..C-D3):

* ``horizon_weeks`` lives in ``IndustryProfile.custom_horizon_weeks`` (else the
  industry's default) — the value hybrid forecasting and release admin read;
* ``service_level`` and ``review_cadence`` live in ``Tenant.settings["planning"]``
  and feed ``decision_builder.load_policy``.

Weeks run Monday to Sunday everywhere (``app/core/calendar.py``), so no
calendar options are offered. The defaults equal decision_engine's, so a
workspace that never saved anything sees exactly what ordering uses.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

ReviewCadence = Literal["weekly", "biweekly", "monthly"]

#: How many days each review cadence covers between orders.
REVIEW_DAYS: dict[str, int] = {"weekly": 7, "biweekly": 14, "monthly": 28}


class PlanningRules(BaseModel):
    service_level: float = Field(0.97, ge=0.50, le=0.999)
    review_cadence: ReviewCadence = "monthly"


class PlanningConfig(PlanningRules):
    horizon_weeks: int = Field(ge=1, le=52)
    industry_default_horizon_weeks: int
    saved: bool


class PlanningConfigUpdate(BaseModel):
    """Partial update: omitted settings are left as they are."""

    horizon_weeks: int | None = Field(default=None, ge=1, le=52)
    service_level: float | None = Field(default=None, ge=0.50, le=0.999)
    review_cadence: ReviewCadence | None = None


def load_planning_rules(settings: dict[str, Any] | None) -> PlanningRules:
    """Saved service level and cadence, reading the old onboarding shape too."""
    raw = (settings or {}).get("planning")
    if not isinstance(raw, dict):
        return PlanningRules()
    legacy = raw.get("rules") if isinstance(raw.get("rules"), dict) else {}
    candidate = {
        "service_level": raw.get("service_level", legacy.get("default_service_level")),
        "review_cadence": raw.get("review_cadence", legacy.get("review_cadence")),
    }
    try:
        return PlanningRules.model_validate({k: v for k, v in candidate.items() if v is not None})
    except ValidationError:
        return PlanningRules()
