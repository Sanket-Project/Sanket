"""Replenishment arithmetic shared by live decisions and audit replay."""

from dataclasses import replace
from statistics import NormalDist

import pytest

from app.services.decision_engine import DemandBand, PolicyConfig, SkuEconomics, plan_inventory


def test_reorder_point_uses_lead_time_variance_and_orders_against_stock_position():
    sku = SkuEconomics(
        "sku", "S", 100, reserved_units=20, inbound_units=30, lead_time_days=14,
        moq=10, lead_time_std_days=3,
    )
    band = DemandBand([70.0] * 4, [70.0] * 4, [70.0] * 4)

    plan = plan_inventory(sku=sku, band=band, policy=PolicyConfig(service_level=0.9, review_period_days=7))

    expected_buffer = NormalDist().inv_cdf(0.9) * 30.0
    assert plan.safety_stock_units == pytest.approx(expected_buffer)
    assert plan.reorder_point_units == pytest.approx(140.0 + expected_buffer)
    assert plan.order_up_to_units == pytest.approx(210.0 + expected_buffer)
    assert plan.suggested_po_units == 140


def test_shelf_life_reduces_order_to_feasible_moq_and_surfaces_a_conflict():
    sku = SkuEconomics("sku", "S", 0, lead_time_days=7, moq=6, shelf_life_days=7)
    band = DemandBand([10.0] * 4, [10.0] * 4, [10.0] * 4)
    policy = PolicyConfig(review_period_days=14)

    limit = plan_inventory(sku=sku, band=band, policy=policy)
    blocked = plan_inventory(sku=replace(sku, moq=12), band=band, policy=policy)

    assert limit.suggested_po_units == 6
    assert limit.shelf_life_cap_units == pytest.approx(10.0)
    assert {warning.code for warning in limit.warnings} >= {"shelf_life_limit"}
    assert blocked.suggested_po_units == 0
    assert blocked.blocking_reason is not None
    assert blocked.blocking_reason.code == "shelf_life_moq_conflict"


def test_short_forecast_cannot_support_shelf_life_limit():
    sku = SkuEconomics("sku", "S", 0, lead_time_days=7, shelf_life_days=14)

    plan = plan_inventory(sku=sku, band=DemandBand([10.0] * 2, [10.0] * 2, [10.0] * 2))

    assert plan.suggested_po_units == 0
    assert plan.shelf_life_cap_units is None
    assert plan.blocking_reason is not None
    assert plan.blocking_reason.code == "shelf_life_horizon"


def test_recorded_costs_set_an_economic_target_above_the_configured_minimum():
    sku = SkuEconomics("sku", "S", 0, lead_time_days=7, unit_cost=100, stockout_cost_per_unit=9)
    band = DemandBand([10.0] * 3, [20.0] * 3, [30.0] * 3)
    policy = PolicyConfig(service_level=0.8, review_period_days=7, holding_cost_pct=0.26)

    priced = plan_inventory(sku=sku, band=band, policy=policy)
    no_cost = plan_inventory(sku=replace(sku, cost_known=False), band=band, policy=policy)

    assert priced.service_level == pytest.approx(9 / (9 + 100 * 0.26 * 14 / 365))
    assert no_cost.service_level == pytest.approx(0.8)
    assert priced.suggested_po_units > no_cost.suggested_po_units


@pytest.mark.parametrize("band", [DemandBand([], [], []), DemandBand([20.0], [10.0], [30.0])])
def test_missing_or_disordered_demand_cannot_support_a_purchase(band):
    with pytest.raises(ValueError, match="forecast quantiles"):
        plan_inventory(sku=SkuEconomics("sku", "S", 0), band=band)
