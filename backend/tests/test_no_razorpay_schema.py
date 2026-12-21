"""Migration 0049 removes every trace of Razorpay from the live schema.

Older migrations still create the columns (they are history); 0049 drops them
and rewrites the two functions that read them. See
docs/superpowers/specs/2026-12-15-remove-razorpay-design.md.
"""

from __future__ import annotations

import pytest
from sqlalchemy import text


@pytest.mark.asyncio
async def test_no_razorpay_columns_remain(db_session):
    rows = await db_session.execute(
        text(
            "SELECT table_name || '.' || column_name FROM information_schema.columns "
            "WHERE table_schema = 'public' AND column_name ILIKE '%razorpay%' ORDER BY 1"
        )
    )

    assert rows.scalars().all() == []


@pytest.mark.asyncio
async def test_no_database_function_reads_razorpay(db_session):
    rows = await db_session.execute(
        text(
            "SELECT proname FROM pg_proc "
            "WHERE pronamespace = 'public'::regnamespace AND prosrc ILIKE '%razorpay%' "
            "ORDER BY 1"
        )
    )

    assert rows.scalars().all() == []


@pytest.mark.asyncio
async def test_resolving_a_subscription_id_finds_no_workspace(db_session):
    found = await db_session.scalar(
        text("SELECT public.sanket_resolve_tenant('subscription', 'sub_anything')")
    )

    assert found is None
