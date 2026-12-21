"""Retain bounded operational metadata for the in-memory CSV audit."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from time import monotonic
from uuid import UUID, uuid4

import structlog
from sqlalchemy import text

from app.core.database import Database

log = structlog.get_logger(__name__)


@dataclass
class AuditRun:
    tenant: UUID
    industry: str
    actor: UUID
    id: UUID = field(default_factory=uuid4)
    started: float = field(default_factory=monotonic)
    upload_bytes: int | None = None
    row_count: int | None = None
    sku_count: int | None = None
    report: dict | None = None
    error_code: str | None = "audit_interrupted"

    async def start(self, db: Database) -> None:
        async with db.session(str(self.tenant)) as session:
            await session.execute(
                text("""INSERT INTO working_capital_audit_runs
                (id, tenant_id, industry, actor_id, status)
                VALUES (:id, :tenant, CAST(:industry AS industry_code), :actor, 'running')"""),
                {
                    "id": self.id,
                    "tenant": self.tenant,
                    "industry": self.industry,
                    "actor": self.actor,
                },
            )

    async def finish(self, db: Database) -> None:
        try:
            async with db.session(str(self.tenant)) as session:
                await session.execute(
                    text("""UPDATE working_capital_audit_runs SET
                    status=:status, error_code=:error_code, upload_bytes=:upload_bytes, elapsed_ms=:elapsed_ms,
                    row_count=:row_count, sku_count=:sku_count, report=CAST(:report AS jsonb), completed_at=now()
                    WHERE id=:id AND tenant_id=:tenant AND industry=CAST(:industry AS industry_code)"""),
                    {
                        "id": self.id,
                        "tenant": self.tenant,
                        "industry": self.industry,
                        "status": "failed" if self.error_code else "succeeded",
                        "error_code": self.error_code,
                        "upload_bytes": self.upload_bytes,
                        "elapsed_ms": round((monotonic() - self.started) * 1000),
                        "row_count": self.row_count,
                        "sku_count": self.sku_count,
                        "report": json.dumps(self.report, allow_nan=False)
                        if self.report is not None
                        else None,
                    },
                )
        except Exception as exc:
            log.warning("roi.audit_metadata.unavailable", error_type=type(exc).__name__)

    def complete(self, result: dict) -> None:
        # The audited response's aggregates are computed from the matched cohort.
        # Exclude warnings and any future per-SKU or upload fields by default.
        self.report = {
            field: result[field]
            for field in (
                "provenance",
                "forecast_model",
                "first_week",
                "last_week",
                "weeks",
                "assumptions",
                "baseline",
                "sanket",
                "savings",
                "currencies",
            )
        }
        self.error_code = None
