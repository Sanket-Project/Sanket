"""Benchmark: the SKU board at catalogue scale.

Seeds one throwaway tenant inside a transaction, times board(), then rolls back,
so nothing is left behind. Run against a local database as a superuser:

    cd backend
    BENCH_DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/sanket_recovered_20261026 \\
        python -m benchmarks.bench_forecast_board --skus 30000 --repeat 5

The target is a median under 3 seconds with no response cache.
"""
from __future__ import annotations

import argparse
import asyncio
import os
import statistics
import time
import uuid
from datetime import UTC, datetime

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

import app.models  # noqa: F401  (registers models on Base.metadata)
from app.core.calendar import current_week_start
from app.models.forecast import ForecastRun
from app.services.forecast_board import board


async def seed(session: AsyncSession, tenant: uuid.UUID, skus: int, now: datetime) -> None:
    await session.execute(text(
        "INSERT INTO tenants (id, slug, display_name, tier, status, industry) "
        "VALUES (:t, :slug, 'Benchmark', 'growth', 'active', 'fashion')"
    ), {"t": tenant, "slug": f"bench-{tenant.hex[:10]}"})
    product = uuid.uuid4()
    await session.execute(text(
        "INSERT INTO products (id, tenant_id, industry, name, category) "
        "VALUES (:p, :t, 'fashion', 'Benchmark product', 'Bench')"
    ), {"p": product, "t": tenant})
    await session.execute(text(
        "INSERT INTO skus (id, tenant_id, product_id, industry, sku_code) "
        "SELECT gen_random_uuid(), :t, :p, 'fashion', 'BENCH-' || g FROM generate_series(1, :n) g"
    ), {"t": tenant, "p": product, "n": skus})
    await session.execute(text(
        "INSERT INTO inventory_levels (tenant_id, sku_id, industry, location, on_hand_units, reserved_units, inbound_units) "
        "SELECT :t, id, 'fashion', 'Main', 50, 0, 0 FROM skus WHERE tenant_id = :t"
    ), {"t": tenant})
    await session.execute(text(
        "INSERT INTO historical_sales (id, tenant_id, sku_id, industry, sale_time, channel, units_sold, returns, promo_flag, metadata) "
        "SELECT gen_random_uuid(), :t, s.id, 'fashion', CAST(:now AS timestamptz) - (w || ' weeks')::interval - interval '1 day', "
        "'unknown', 1 + (s.ctid::text::point)[1]::int % 50, 0, false, '{}'::jsonb "
        "FROM skus s CROSS JOIN generate_series(0, 11) w WHERE s.tenant_id = :t"
    ), {"t": tenant, "now": now})
    run = uuid.uuid4()
    session.add(ForecastRun(id=run, tenant_id=tenant, industry="fashion", horizon_weeks=8, status="completed",
                            completed_at=now, model_stack=["benchmark"],
                            metrics={"decisions_refreshed_at": now.isoformat()}))
    await session.flush()
    await session.execute(text(
        "INSERT INTO forecast_results (id, tenant_id, run_id, sku_id, forecast_date, p10, p50, p90, model_name) "
        "SELECT gen_random_uuid(), :t, :r, s.id, CAST(:week AS date) + (w * 7), 8, 10, 12, 'benchmark' "
        "FROM skus s CROSS JOIN generate_series(0, 7) w WHERE s.tenant_id = :t"
    ), {"t": tenant, "r": run, "week": current_week_start(now)})


async def main(skus: int, repeat: int) -> None:
    url = os.environ.get("BENCH_DATABASE_URL")
    if not url:
        print("Set BENCH_DATABASE_URL to run this benchmark.")
        return
    engine = create_async_engine(url)
    tenant, now = uuid.uuid4(), datetime.now(UTC)
    async with AsyncSession(engine) as session:
        await seed(session, tenant, skus, now)
        times = []
        for _ in range(repeat):
            started = time.perf_counter()
            data = await board(session, tenant_id=tenant, industry="fashion", now=now)
            times.append(time.perf_counter() - started)
        await session.rollback()
    await engine.dispose()
    assert data["state"] == "ready"
    print(f"{skus} SKUs: median {statistics.median(times):.2f}s, worst {max(times):.2f}s")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--skus", type=int, default=30000)
    parser.add_argument("--repeat", type=int, default=5)
    args = parser.parse_args()
    asyncio.run(main(args.skus, args.repeat))
