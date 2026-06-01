"""Add nullable in_stock availability flag to historical_sales.

Powers the ML censored-demand (lost-sales) correction: a stockout produces a
zero-sales period that does not mean demand was zero. Recording availability
lets the forecaster unconstrain that demand instead of learning a false drop.

Nullable by design — existing rows and feeds without an availability signal
stay NULL, which the correction interprets as "unknown / assume in stock".

Revision ID: 0006
Revises: 0005
Create Date: 2026-06-01
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0006"
down_revision: Union[str, None] = "0005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "historical_sales",
        sa.Column("in_stock", sa.Boolean(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("historical_sales", "in_stock")
