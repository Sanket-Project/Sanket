"""Rename Stripe billing columns to Razorpay.

Swaps payment provider from Stripe to Razorpay. The `subscription_status`
enum is unchanged — Razorpay's lifecycle is mapped onto it in the app layer.

Revision ID: 0010
Revises: 0009
Create Date: 2026-06-11
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op

revision: str = "0010"
down_revision: Union[str, None] = "0009"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column("plans", "stripe_price_id", new_column_name="razorpay_plan_id")
    op.alter_column("subscriptions", "stripe_customer_id", new_column_name="razorpay_customer_id")
    op.alter_column(
        "subscriptions", "stripe_subscription_id", new_column_name="razorpay_subscription_id"
    )


def downgrade() -> None:
    op.alter_column(
        "subscriptions", "razorpay_subscription_id", new_column_name="stripe_subscription_id"
    )
    op.alter_column("subscriptions", "razorpay_customer_id", new_column_name="stripe_customer_id")
    op.alter_column("plans", "razorpay_plan_id", new_column_name="stripe_price_id")
