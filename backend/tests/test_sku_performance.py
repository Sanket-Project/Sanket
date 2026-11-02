"""Good / Mid / Low rules (SKU board spec section 3)."""
from datetime import UTC, datetime, timedelta

from app.services.sku_performance import SkuSales, rank_skus, sales_speed

NOW = datetime(2026, 11, 2, tzinfo=UTC)
OLD = NOW - timedelta(days=300)


def sold(sku, units, first=OLD, stock=5.0):
    return SkuSales(sku, units, first, stock, OLD)


def groups(ranking):
    return {sku: rank.group for sku, rank in ranking.ranks.items()}


def test_ten_skus_split_twenty_fifty_thirty():
    rows = [sold(f"s{i}", 100 - i * 10) for i in range(10)]
    result = groups(rank_skus(rows, NOW))
    assert [result[f"s{i}"] for i in range(10)] == ["good"] * 2 + ["mid"] * 5 + ["low"] * 3


def test_tied_skus_share_a_group_across_the_boundary():
    rows = [sold("a", 90), sold("b", 50), sold("c", 50), *[sold(f"s{i}", 10 - i) for i in range(7)]]
    result = groups(rank_skus(rows, NOW))
    assert result["b"] == result["c"] == "good"


def test_a_new_sku_is_not_ranked_low():
    ranking = rank_skus([*[sold(f"s{i}", 100 - i) for i in range(6)],
                         sold("fresh", 1, first=NOW - timedelta(days=10))], NOW)
    assert ranking.ranks["fresh"].group == "new"
    assert ranking.ranked_count == 6


def test_never_sold_new_sku_is_new_by_creation_date():
    fresh = SkuSales("fresh", 0, None, 4.0, NOW - timedelta(days=3))
    assert rank_skus([fresh], NOW).ranks["fresh"].group == "new"


def test_dead_stock_is_low_and_does_not_count_towards_the_percentages():
    rows = [*[sold(f"s{i}", 100 - i * 10) for i in range(10)], *[sold(f"d{i}", 0) for i in range(30)]]
    ranking = rank_skus(rows, NOW)
    assert ranking.ranked_count == 10
    assert ranking.ranks["d0"].group == "low"
    assert ranking.ranks["d0"].no_recent_sales is True
    assert sum(g == "good" for g in groups(ranking).values()) == 2


def test_no_sales_and_no_stock_is_left_off_and_counted():
    ranking = rank_skus([sold("gone", 0, stock=0)], NOW)
    assert "gone" not in ranking.ranks
    assert ranking.hidden_no_stock_no_sales == 1


def test_unrecorded_stock_is_not_treated_as_zero():
    ranking = rank_skus([sold("unrecorded", 0, stock=None)], NOW)
    assert ranking.ranks["unrecorded"].group == "low"
    assert ranking.ranks["unrecorded"].no_recent_sales is True
    assert ranking.hidden_no_stock_no_sales == 0


def test_too_few_ranked_skus_is_flagged():
    assert rank_skus([sold(f"s{i}", 10 + i) for i in range(4)], NOW).too_few is True
    assert rank_skus([sold(f"s{i}", 10 + i) for i in range(5)], NOW).too_few is False


def test_speed_uses_a_minimum_of_four_weeks_and_a_maximum_of_ninety_days():
    assert sales_speed(40, NOW - timedelta(days=35), NOW) == 8
    assert round(sales_speed(90, OLD, NOW), 2) == 7.0


def test_faster_than_counts_only_strictly_slower_skus():
    rows = [sold("a", 30), sold("b", 20), sold("c", 20), sold("d", 10)]
    ranks = rank_skus(rows, NOW).ranks
    assert ranks["a"].faster_than_pct == 75
    assert ranks["b"].faster_than_pct == 25
    assert ranks["d"].faster_than_pct == 0
