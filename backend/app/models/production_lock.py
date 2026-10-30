from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, Integer, Text, func
from sqlalchemy import Enum as SAEnum
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDPrimaryKey
from app.models.enums import IndustryCode


class ProductionLock(UUIDPrimaryKey, TimestampMixin, Base):
    """An article colour sent to production, hidden from the daily buying sheet.

    Released rows are kept as history. One active row per article colour is
    enforced by the partial unique index ``uq_production_locks_active``.
    """

    __tablename__ = "production_locks"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    industry: Mapped[IndustryCode] = mapped_column(
        SAEnum(IndustryCode, name="industry_code"), nullable=False
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("products.id", ondelete="CASCADE"), nullable=False
    )
    colour: Mapped[str] = mapped_column(Text, nullable=False)
    quantities: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    skipped_sizes: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    horizon_days: Mapped[int] = mapped_column(Integer, nullable=False)
    expected_on: Mapped[date] = mapped_column(Date, nullable=False)
    locked_by: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    locked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    released_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id")
    )
    released_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    release_reason: Mapped[str | None] = mapped_column(Text)
