from __future__ import annotations

import uuid
from typing import Any, Optional

import structlog
from sqlalchemy import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit import AuditLog
from app.models.enums import IndustryCode

log = structlog.get_logger(__name__)


async def record(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    action: str,
    entity_type: str,
    user_id: Optional[uuid.UUID] = None,
    industry: Optional[IndustryCode] = None,
    entity_id: Optional[str] = None,
    old_value: Optional[dict[str, Any]] = None,
    new_value: Optional[dict[str, Any]] = None,
    ip_address: Optional[str] = None,
    user_agent: Optional[str] = None,
    request_id: Optional[str] = None,
) -> None:
    """Insert an immutable audit log entry. Errors are swallowed and logged
    so that audit failures never break primary business logic."""
    try:
        await session.execute(
            insert(AuditLog).values(
                tenant_id=tenant_id,
                user_id=user_id,
                industry=industry,
                action=action,
                entity_type=entity_type,
                entity_id=entity_id,
                old_value=old_value,
                new_value=new_value,
                ip_address=ip_address,
                user_agent=user_agent,
                request_id=request_id,
            )
        )
    except Exception as exc:
        log.error(
            "audit.write.failed",
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            error=str(exc),
        )
