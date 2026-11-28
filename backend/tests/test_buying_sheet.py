from dataclasses import replace
from datetime import UTC, date, datetime, timedelta

import pytest

from app.services.buying_sheet import (
    LockInput,
    SheetInputs,
    SkuInput,
    broken_state,
    build_sheet,
    forecast_for_days,
    load_settings,
    net_to_produce,
)
from app.services.decision_engine import Decision

NOW = datetime(2026, 10, 30, tzinfo=UTC)


def sku(i=0, **kwargs):
    return replace(
        SkuInput(
            sku_id=str(i),
            sku_code=f"STY-{i}-M",
            product_id=str(i),
            name=f"Style {i:02}",
            category="Apparel",
            colour=" black ",
            size="M",
            sold=10,
            units_90=40,
            first_sale=NOW - timedelta(weeks=8),
            weekly_forecast=(5.0,) * 8,
            in_stock=2,
            on_order=3,
            stock_stale=False,
            evaluated=True,
        ),
        **kwargs,
    )


def inputs(rows=None, **kwargs):
    return replace(
        SheetInputs(
            skus=tuple(rows if rows is not None else [sku(i) for i in range(12)]),
            forecast_run_id="run",
            forecast_completed_at=NOW,
        ),
        **kwargs,
    )


def build(rows=None, **kwargs):
    return build_sheet(inputs(rows, **kwargs), winning_count=1, moderate_count=10, now=NOW)


def decision(sid="0", kind="purchase_order", units=7, confidence=90):
    return Decision(
        kind=kind,
        sku_id=sid,
        sku_code=f"STY-{sid}-M",
        headline="Test",
        recommended_units=units,
        baseline_units=0,
        urgency="normal",
        confidence=confidence,
        confidence_band="high",
    )


@pytest.mark.parametrize(
    ("settings", "expected"),
    [
        (None, (35, 100)),
        ({}, (35, 100)),
        ({"buying_sheet": {"winning_count": 2, "moderate_count": 3}}, (2, 3)),
        ({"buying_sheet": {"winning_count": -1}}, (35, 100)),
        ({"buying_sheet": {"winning_count": True}}, (35, 100)),
        ({"buying_sheet": []}, (35, 100)),
        ({"buying_sheet": {"moderate_count": "oops"}}, (35, 100)),
    ],
)
def test_settings(settings, expected):
    assert load_settings(settings) == expected


def test_ranking_floor_ties_and_cutoff():
    rows = [sku(i) for i in range(12)]
    rows[3] = sku(3, first_sale=NOW - timedelta(days=1))
    result = build(rows)
    assert result.winning[0].product_id == "3"
    assert result.winning[0].score == 10
    assert [s.product_id for s in result.moderate] == [
        "0",
        "1",
        "2",
        "4",
        "5",
        "6",
        "7",
        "8",
        "9",
        "10",
    ]
    assert len(result.winning) == 1
    assert len(result.moderate) == 10
    assert result.coverage["sheet_skus"] == 11


def test_rank_tie_uses_units_then_name_and_no_sales_is_excluded():
    rows = [sku(i) for i in range(13)]
    rows[0] = sku(0, units_90=80, first_sale=NOW - timedelta(weeks=16))
    rows[12] = sku(12, units_90=0, first_sale=None)
    result = build_sheet(inputs(rows), winning_count=35, moderate_count=100, now=NOW)
    assert result.winning[0].product_id == "0"
    assert len(result.winning) == 12


def test_cells_sizes_missing_attributes_and_all_orders_count():
    rows = [
        sku(i, product_id="style", name="Style", size=size, colour=colour)
        for i, (size, colour) in enumerate(
            [
                ("XL", "Black"),
                ("S", "Black"),
                ("3 xl", "Black"),
                (None, None),
                ("XXL", "Black"),
                ("M", "White"),
            ]
            + [("M", f"Colour {i}") for i in range(6)]
        )
    ]
    result = build(
        rows,
        decisions=(
            decision("0"),
            decision("0", units=4),
            decision("0", "allocation", 100),
            decision("0", "transfer", 100),
        ),
    )
    style = result.winning[0]
    assert style.sizes == ("S", "M", "XL", "XXL", "3XL", "Not specified")
    black = next(c for c in style.colours if c.colour == "Black")
    assert black.cells["XL"].to_order == 28
    assert black.cells["S"].to_order == 28
    assert "M" not in black.cells
    assert any(c.colour == "Not specified" for c in style.colours)
    assert style.totals.sold == 120
    assert style.style_code == "STY"


def test_unknowns_precedence_and_partial_totals():
    rows = [
        sku(i, product_id="style", name="Style", size="M", colour=f"Colour {i}") for i in range(12)
    ]
    rows[0] = replace(rows[0], weekly_forecast=None, stock_stale=True, evaluated=False)
    rows[1] = replace(rows[1], stock_stale=True, evaluated=False)
    rows[2] = replace(rows[2], in_stock=None, on_order=None, stock_stale=True, evaluated=False)
    style = build(rows).winning[0]
    cells = {c.colour: c.cells["M"] for c in style.colours}
    assert cells["Colour 0"].status == "no_forecast"
    assert cells["Colour 0"].forecast is None
    assert cells["Colour 0"].to_order is None
    assert cells["Colour 1"].status == "stock_stale"
    assert cells["Colour 1"].in_stock == 2
    assert cells["Colour 1"].to_order is None
    assert cells["Colour 2"].in_stock is None
    assert style.totals.partial
    assert style.totals.partial_metrics == ("forecast", "in_stock", "to_order")
    assert style.totals.sold == 120
    assert style.totals.forecast == pytest.approx(5 * 45 / 7 * 11)


def test_collisions_keep_all_ids_and_known_contributions_in_totals():
    rows = [
        sku(i, product_id="style", name="Style", size="2XL" if i % 2 else "XXL") for i in range(12)
    ]
    rows[0] = replace(rows[0], weekly_forecast=None, evaluated=False)
    style = build(rows, decisions=(decision("1"),)).winning[0]
    cell = style.colours[0].cells["XXL"]
    assert len(cell.sku_ids) == 12
    assert len(cell.sku_codes) == 12
    assert cell.sku_id is None
    assert cell.sku_code is None
    assert cell.sold == 120
    assert cell.forecast is None
    assert cell.to_order is None
    assert style.totals.forecast == pytest.approx(5 * 45 / 7 * 11)
    assert style.totals.to_order == 0  # the only cell is unknown
    assert style.totals.unknown_metrics == ("to_order",)
    assert style.totals.partial


def test_push_only_moderate_and_check_first():
    result = build(
        decisions=(
            decision("0", "excess_stock"),
            decision("1", "excess_stock"),
            decision("0", confidence=59),
        )
    )
    assert result.winning[0].push is False
    assert result.winning[0].check_first is True
    assert result.moderate[0].push is True


@pytest.mark.parametrize(
    ("state", "change"),
    [
        ("no_forecast", {"forecast_reason": "Generate a forecast", "forecast_run_id": None}),
        ("no_sales", {"skus": (sku(),)}),
        (
            "no_styles",
            {"skus": tuple(sku(i, product_id="imported", category="Imported") for i in range(12))},
        ),
    ],
)
def test_sheet_states(state, change):
    result = build_sheet(inputs(**change), winning_count=35, moderate_count=100, now=NOW)
    assert result.state == state
    assert result.reason


def test_no_styles_reason_says_what_is_wrong_in_plain_words():
    result = build_sheet(
        inputs(skus=tuple(sku(i, product_id="imported", category="Imported") for i in range(12))),
        winning_count=35, moderate_count=100, now=NOW,
    )
    assert result.state == "no_styles"
    assert result.reason == "Your items aren't grouped into styles yet."
    assert not result.winning
    assert not result.moderate


@pytest.mark.parametrize(("days", "expected"), [(30, 21.43), (40, 28.57), (45, 32.14)])
def test_forecast_is_day_weighted(days, expected):
    assert forecast_for_days((5.0,) * 8, days) == pytest.approx(expected, abs=0.01)


def test_forecast_shorter_than_horizon_is_unknown():
    assert forecast_for_days((5.0,) * 6, 45) is None
    assert forecast_for_days((5.0,) * 7, 45) is not None


@pytest.mark.parametrize(
    ("forecast", "stock", "inbound", "net"),
    [(32.14, 2, 3, 28), (10, 10, 0, 0), (10, 20, 5, 0), (10.0000001, 10, 0, 0)],
)
def test_net_to_produce(forecast, stock, inbound, net):
    assert net_to_produce(forecast, stock, inbound) == net


@pytest.mark.parametrize(
    ("sold", "stock", "state"),
    [
        (30, 0, "red"),
        (0, 0, None),
        (30, 6.9, "amber"),
        (30, 7, None),
        (30, None, None),
        (0, 3, None),
    ],
)
def test_broken_state(sold, stock, state):
    assert broken_state(sold, stock) == state


def test_net_uses_on_order_and_ignores_decisions():
    sheet = build([sku(i) for i in range(12)], decisions=(decision(units=999),))
    assert sheet.winning[0].colours[0].cells["M"].to_order == 28
    assert sheet.horizon == 45


def test_horizon_changes_forecast_and_net():
    sheet = build_sheet(inputs(), winning_count=1, moderate_count=10, now=NOW, horizon=30)
    cell = sheet.winning[0].colours[0].cells["M"]
    assert cell.forecast == pytest.approx(21.43, abs=0.01)
    assert cell.to_order == 17


def test_short_forecast_is_unknown_not_zero():
    rows = [sku(i, weekly_forecast=(5.0,) * 3) for i in range(12)]
    cell = build(rows).winning[0].colours[0].cells["M"]
    assert (cell.forecast, cell.to_order, cell.status) == (None, None, "short_forecast")


def test_cell_broken_flag_and_stale_stock_is_not_flagged():
    rows = [sku(i, in_stock=0) for i in range(12)]
    assert build(rows).winning[0].colours[0].cells["M"].broken == "red"
    rows = [sku(i, in_stock=0, stock_stale=True, evaluated=False) for i in range(12)]
    assert build(rows).winning[0].colours[0].cells["M"].broken is None


def lock(pid="0", colour="Black", expected=date(2026, 11, 20)):
    return LockInput("l", pid, colour, {"M": 28}, (), 45, expected, "Asha", NOW)


def test_locked_colour_leaves_tier_and_keeps_rank():
    rows = [sku(0, units_90=90)] + [sku(i) for i in range(1, 12)]
    sheet = build(rows, locks=(lock("0"),))
    assert not sheet.winning
    assert sheet.moderate[0].rank == 2
    assert sheet.in_production[0].name == "Style 00"
    assert sheet.in_production[0].style_code == "STY-0-M"
    assert sheet.in_production[0].overdue is False


def test_partly_locked_style_keeps_its_other_colour():
    rows = [sku(0), sku(100, product_id="0", colour="White")]
    rows += [sku(i) for i in range(1, 12)]
    sheet = build(rows, locks=(lock("0"),))
    style = next(s for s in (*sheet.winning, *sheet.moderate) if s.product_id == "0")
    assert [c.colour for c in style.colours] == ["White"]
    assert style.totals.to_order == style.colours[0].totals.to_order


def test_overdue_lock():
    assert build(locks=(lock(expected=date(2026, 10, 1)),)).in_production[0].overdue is True


def test_slow_moving_is_below_cutoff_or_unsold_with_stock():
    rows = [sku(i) for i in range(12)]
    rows += [
        sku(50, units_90=0, sold=0, first_sale=None),
        sku(51, units_90=0, sold=0, first_sale=None, in_stock=0),
    ]
    sheet = build_sheet(inputs(rows), winning_count=1, moderate_count=2, now=NOW)
    ids = {s.product_id for s in sheet.slow_moving}
    assert "50" in ids
    assert "51" not in ids
    assert len(ids) == 10


def test_sample_flag_survives_a_not_ready_sheet():
    assert build([sku()], sample_data=True).sample_data is True


def test_builder_has_no_database_or_web_imports():
    import ast
    import inspect

    from app.services import buying_sheet

    tree = ast.parse(inspect.getsource(buying_sheet))
    assert not any(
        isinstance(n, ast.ImportFrom) and (n.module or "").startswith(("sqlalchemy", "fastapi"))
        for n in ast.walk(tree)
    )


def test_all_unknown_total_is_marked_unknown_not_zero():
    rows = [sku(i, weekly_forecast=(5.0,) * 3) for i in range(12)]
    totals = build(rows).winning[0].colours[0].totals
    assert totals.unknown_metrics == ("forecast", "to_order")
    assert build().winning[0].colours[0].totals.unknown_metrics == ()


def test_stale_stock_never_flags_broken_whatever_the_status():
    rows = [
        sku(i, in_stock=0, stock_stale=True, evaluated=False, weekly_forecast=None)
        for i in range(12)
    ]
    assert build(rows).winning[0].colours[0].cells["M"].broken is None


def test_net_is_per_size_when_skus_share_a_cell():
    rows = [
        sku(0, in_stock=100, on_order=0),
        sku(100, product_id="0", size="m", in_stock=0, on_order=0),
    ] + [sku(i) for i in range(1, 12)]
    sheet = build(rows)
    style = next(s for s in (*sheet.winning, *sheet.moderate) if s.product_id == "0")
    assert style.colours[0].cells["M"].to_order == 0  # 64.29 forecast - 100 stock
    assert style.totals.to_order == 0


def test_locks_stay_visible_when_the_sheet_is_not_ready():
    sheet = build([sku()], locks=(lock("0"),))
    assert sheet.state == "no_sales"
    assert sheet.in_production[0].colour == "Black"


def test_summary_splits_demand_into_stock_order_and_make():
    sheet = build()  # 12 styles: style 0 winning, 1-10 moderate, 11 slow
    s = sheet.summary
    # each planned cell: 45 days of 5/week = 32.14, shown 33; stock 2, on order 3, net 28
    assert s.units_to_make == 28 * 11
    assert s.demand == 33 * 11
    assert (s.from_stock, s.from_on_order) == (2 * 11, 3 * 11)
    assert s.from_stock + s.from_on_order + s.units_to_make == s.demand
    assert (s.articles_to_make, s.colours_to_make, s.surplus) == (11, 11, 0)


def test_summary_counts_surplus_and_skips_unknown_and_locked():
    # 3 in stock is above 7 days of cover (10 sold / 30 * 7 = 2.33), so not amber
    rows = [sku(i, in_stock=3) for i in range(12)]
    rows[0] = sku(0, in_stock=100)  # surplus: 100 + 3 - 33 = 70
    rows[1] = sku(1, in_stock=3, weekly_forecast=None)  # unknown net
    rows[2] = sku(2, in_stock=0)  # sold out, still selling
    rows[3] = sku(3, in_stock=1)  # amber: 1 < 2.33
    lock = LockInput("l", "4", "Black", {"M": 1}, (), 45, NOW.date(), "Asha", NOW)
    s = build(rows, locks=(lock,)).summary
    assert s.unknown_sizes == 1
    assert (s.sold_out_sizes, s.low_sizes) == (1, 1)
    assert s.surplus == 70
    assert s.from_stock + s.from_on_order + s.units_to_make == s.demand
    # planned and known: styles 0, 2, 3, 5-10 (4 is locked, 1 unknown, 11 slow)
    assert s.demand == 33 * 9
    assert s.articles_to_make == 8  # style 0 needs nothing


def test_summary_cost_is_known_only_when_every_size_has_one_currency():
    costed = [sku(i, unit_cost=100.0, currency="INR") for i in range(12)]
    s = build(costed).summary
    assert (s.cost, s.cost_currency, s.cost_reason, s.sizes_missing_cost) == (
        28 * 11 * 100.0,
        "INR",
        None,
        0,
    )

    missing = [*costed[:11], sku(11)]  # style 11 is slow, so it does not count
    missing[5] = sku(5)
    s = build(missing).summary
    assert (s.cost, s.cost_currency, s.cost_reason, s.sizes_missing_cost) == (
        None,
        None,
        "missing_cost",
        1,
    )

    mixed = [*costed]
    mixed[3] = sku(3, unit_cost=2.0, currency="USD")
    s = build(mixed).summary
    assert (s.cost, s.cost_reason) == (None, "mixed_currency")


def test_summary_merged_cell_with_different_costs_has_no_cost():
    rows = [sku(i, unit_cost=10.0, currency="INR") for i in range(12)]
    rows.append(sku(99, product_id="0", sku_code="STY-0-M-B", unit_cost=12.0, currency="INR"))
    s = build(rows).summary
    assert (s.cost, s.sizes_missing_cost) == (None, 1)


def test_summary_nothing_to_make_has_zero_cost_and_no_summary_when_not_ready():
    full = [sku(i, in_stock=500) for i in range(12)]
    s = build(full).summary
    assert (s.units_to_make, s.cost, s.cost_currency, s.cost_reason) == (0, 0.0, None, None)
    assert build(forecast_run_id=None).summary is None


def test_summary_merged_cell_with_equal_costs_keeps_its_cost():
    rows = [sku(i, unit_cost=10.0, currency="INR") for i in range(12)]
    rows.append(sku(99, product_id="0", sku_code="STY-0-M-B", unit_cost=10.0, currency="INR"))
    s = build(rows).summary
    assert (s.cost_reason, s.sizes_missing_cost) == (None, 0)
    assert s.cost == s.units_to_make * 10.0


def test_summary_counts_a_sold_out_size_whose_net_is_unknown():
    rows = [sku(i, in_stock=3) for i in range(12)]
    rows[1] = sku(1, in_stock=0, weekly_forecast=None)
    s = build(rows).summary
    assert (s.sold_out_sizes, s.unknown_sizes) == (1, 1)


def test_summary_with_every_size_unknown_has_no_cost():
    s = build([sku(i, stock_stale=True) for i in range(12)]).summary
    assert (s.units_to_make, s.demand, s.unknown_sizes) == (0, 0, 11)
    assert (s.cost, s.cost_currency, s.cost_reason) == (None, None, "unknown_units")
