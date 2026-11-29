"""Write-only lead storage.

The app role may INSERT into ``demo_requests`` and nothing else (migration
0048), so this never uses RETURNING: PostgreSQL requires SELECT rights for it.
Every value, including the id and both timestamps, is supplied here.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.demo_request import DemoRequest
from app.schemas.demo_request import DemoRequestCreate


async def insert_demo_request(session: AsyncSession, body: DemoRequestCreate) -> uuid.UUID:
    lead_id = uuid.uuid4()
    now = datetime.now(tz=UTC)
    await session.execute(
        insert(DemoRequest.__table__).values(
            id=lead_id,
            name=body.name,
            email=str(body.email),
            company=body.company,
            industry=body.industry.value,
            tier=body.tier or None,
            message=body.message or None,
            source=body.source,
            created_at=now,
            updated_at=now,
        )
    )
    return lead_id
