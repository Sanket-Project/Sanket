from __future__ import annotations

from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDPrimaryKey


class DemoRequest(Base, UUIDPrimaryKey, TimestampMixin):
    """A lead from someone with no workspace (migration 0048). Insert-only for the app."""

    __tablename__ = "demo_requests"

    name: Mapped[str] = mapped_column(String, nullable=False)
    email: Mapped[str] = mapped_column(String, nullable=False)
    company: Mapped[str] = mapped_column(String, nullable=False)
    industry: Mapped[str] = mapped_column(String, nullable=False)
    tier: Mapped[str | None] = mapped_column(String, nullable=True)
    message: Mapped[str | None] = mapped_column(String, nullable=True)
    # 'landing_demo' (the landing page form) or 'request_access' (sign-in).
    source: Mapped[str] = mapped_column(String, nullable=False, default="landing_demo")
