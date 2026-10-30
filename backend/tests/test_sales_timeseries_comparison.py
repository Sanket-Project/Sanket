"""The sales time series carries what the Sales Analytics cards need to compare honestly.

Each bucket reports how many sales records it holds (for average order value), and
the response reports the totals of the equal-length window just before the chosen
range. That comparison exists only when recorded history covers the whole earlier
window: a partly empty window would turn "we had not started selling" into growth.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from sqlalchemy import text

from app.core.calendar import current_week_start


async def _sku(db, tenant, code="CMP-1", currency="INR"):
    pid, sid = uuid.uuid4(), uuid.uuid4()
    await db.execute(
        text("INSERT INTO products (id, tenant_id, industry, name, category, status) "
             "VALUES (:p, :t, 'fashion', :n, 'Kurtis', 'active')"),
        {"p": str(pid), "t": str(tenant), "n": f"{code} product"},
    )
    await db.execute(
        text("INSERT INTO skus (id, tenant_id, product_id, industry, sku_code, currency) "
             "VALUES (:s, :t, :p, 'fashion', :c, :cur)"),
        {"s": str(sid), "t": str(tenant), "p": str(pid), "c": code, "cur": currency},
    )
    return sid


async def _sale(db, tenant, sku, when, units=1, gross="100", returns=0):
    await db.execute(
        text("INSERT INTO historical_sales (tenant_id, sku_id, industry, sale_time, channel, "
             "units_sold, gross_revenue, net_revenue, returns) "
             "VALUES (:t, :s, 'fashion', :w, 'pos', :u, :g, :g, :r)"),
        {"t": str(tenant), "s": str(sku), "u": units, "g": Decimal(gross), "r": returns,
         "w": when},
    )


def _noon(day: datetime) -> datetime:
    return datetime(day.year, day.month, day.day, 12, tzinfo=UTC)


async def test_each_bucket_counts_its_sales_records_but_not_standalone_returns(
    client, db_session, signed_in_workspace
):
    tenant, headers = await signed_in_workspace("fashion")
    sku = await _sku(db_session, tenant)
    this_week = current_week_start(datetime.now(UTC))
    sold_week = this_week - timedelta(weeks=2)
    for hour in (9, 10):
        await _sale(db_session, tenant, sku, _noon(sold_week).replace(hour=hour), units=3, gross="300")
    # A standalone return is not a sale, so it must not lower average order value.
    await _sale(db_session, tenant, sku, _noon(sold_week), units=0, gross="-100", returns=1)
    await db_session.commit()

    body = (await client.get(
        "/api/v1/analytics/sales/timeseries?granularity=week&lookback_days=56", headers=headers
    )).json()

    by_week = {p["bucket"]: p for p in body["series"]}
    assert by_week[sold_week.isoformat()]["transactions"] == 2
    assert by_week[(sold_week + timedelta(weeks=1)).isoformat()]["transactions"] == 0


async def test_buckets_before_the_first_sale_have_no_transaction_count(
    client, db_session, signed_in_workspace
):
    tenant, headers = await signed_in_workspace("fashion")
    sku = await _sku(db_session, tenant)
    this_week = current_week_start(datetime.now(UTC))
    first = this_week - timedelta(weeks=1)
    await _sale(db_session, tenant, sku, _noon(first))
    await db_session.commit()

    body = (await client.get(
        "/api/v1/analytics/sales/timeseries?granularity=week&lookback_days=42", headers=headers
    )).json()

    by_week = {p["bucket"]: p for p in body["series"]}
    assert by_week[(first - timedelta(weeks=1)).isoformat()]["transactions"] is None
    assert by_week[first.isoformat()]["transactions"] == 1


async def test_previous_period_totals_cover_the_equal_window_before_the_range(
    client, db_session, signed_in_workspace
):
    tenant, headers = await signed_in_workspace("fashion")
    sku = await _sku(db_session, tenant)
    now = datetime.now(UTC)
    # A 30-day range, so the window before it is the 30 days ending where the range starts.
    await _sale(db_session, tenant, sku, now - timedelta(days=45), units=4, gross="400")
    await _sale(db_session, tenant, sku, now - timedelta(days=40), units=2, gross="200")
    await _sale(db_session, tenant, sku, now - timedelta(days=5), units=9, gross="900")
    # Older than the previous window: must not leak into it.
    await _sale(db_session, tenant, sku, now - timedelta(days=100), units=50, gross="5000")
    await db_session.commit()

    body = (await client.get(
        "/api/v1/analytics/sales/timeseries?granularity=day&lookback_days=30", headers=headers
    )).json()

    previous = body["previous_period"]
    assert previous["units_sold"] == 6
    assert previous["transactions"] == 2
    assert previous["gross_revenue"] == 600.0
    assert previous["currency"] == "INR"
    assert previous["period_start"] < previous["period_end"]
    assert previous["period_end"] == body["series"][0]["bucket"]


async def test_previous_period_is_withheld_when_history_starts_inside_the_range(
    client, db_session, signed_in_workspace
):
    tenant, headers = await signed_in_workspace("fashion")
    sku = await _sku(db_session, tenant)
    await _sale(db_session, tenant, sku, datetime.now(UTC) - timedelta(days=10))
    await db_session.commit()

    body = (await client.get(
        "/api/v1/analytics/sales/timeseries?granularity=day&lookback_days=30", headers=headers
    )).json()

    assert body["previous_period"] is None


async def test_previous_period_is_withheld_when_history_starts_partway_through_it(
    client, db_session, signed_in_workspace
):
    tenant, headers = await signed_in_workspace("fashion")
    sku = await _sku(db_session, tenant)
    # The earlier 30-day window runs ~60..30 days ago; selling began 35 days ago, so
    # it is only partly covered and cannot be compared like for like.
    await _sale(db_session, tenant, sku, datetime.now(UTC) - timedelta(days=35))
    await _sale(db_session, tenant, sku, datetime.now(UTC) - timedelta(days=3))
    await db_session.commit()

    body = (await client.get(
        "/api/v1/analytics/sales/timeseries?granularity=day&lookback_days=30", headers=headers
    )).json()

    assert body["previous_period"] is None


async def test_previous_period_keeps_units_but_not_money_when_currencies_differ(
    client, db_session, signed_in_workspace
):
    tenant, headers = await signed_in_workspace("fashion")
    inr = await _sku(db_session, tenant, "CMP-INR", "INR")
    usd = await _sku(db_session, tenant, "CMP-USD", "USD")
    now = datetime.now(UTC)
    await _sale(db_session, tenant, inr, now - timedelta(days=100), units=1, gross="10")
    await _sale(db_session, tenant, inr, now - timedelta(days=45), units=2, gross="200")
    await _sale(db_session, tenant, usd, now - timedelta(days=44), units=3, gross="30")
    await _sale(db_session, tenant, inr, now - timedelta(days=4), units=1, gross="100")
    await db_session.commit()

    body = (await client.get(
        "/api/v1/analytics/sales/timeseries?granularity=day&lookback_days=30", headers=headers
    )).json()

    previous = body["previous_period"]
    assert previous["units_sold"] == 5
    assert previous["gross_revenue"] is None
    assert previous["revenue_by_currency"] == {"INR": 200.0, "USD": 30.0}


async def test_previous_period_money_is_withheld_when_its_currency_is_not_the_ranges(
    client, db_session, signed_in_workspace
):
    tenant, headers = await signed_in_workspace("fashion")
    inr = await _sku(db_session, tenant, "CMP-INR", "INR")
    usd = await _sku(db_session, tenant, "CMP-USD", "USD")
    now = datetime.now(UTC)
    await _sale(db_session, tenant, usd, now - timedelta(days=100), units=1, gross="5")
    await _sale(db_session, tenant, usd, now - timedelta(days=45), units=2, gross="20")
    await _sale(db_session, tenant, inr, now - timedelta(days=4), units=1, gross="100")
    await db_session.commit()

    body = (await client.get(
        "/api/v1/analytics/sales/timeseries?granularity=day&lookback_days=30", headers=headers
    )).json()

    assert body["currency"] == "INR"
    previous = body["previous_period"]
    assert previous["currency"] == "USD"
    assert previous["gross_revenue"] is None
