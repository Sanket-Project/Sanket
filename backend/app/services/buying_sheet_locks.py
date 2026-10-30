"""Create and release production locks inside the caller's tenant-scoped session."""

from collections.abc import Iterable
from datetime import date, datetime
from typing import Protocol
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import IndustryCode
from app.models.production_lock import ProductionLock
from app.services.buying_sheet import BuyingSheet


class LockConflictError(Exception):
    """The article colour is already locked, or the lock is already released."""


class LockTargetMissingError(Exception):
    """The lock, or the article colour to lock, does not exist."""


class LockTarget(Protocol):
    product_id: UUID
    colour: str


async def create_locks(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    industry: str,
    sheet: BuyingSheet,
    items: Iterable[LockTarget],
    expected_on: date,
    user_id: UUID,
    now: datetime,
) -> list[ProductionLock]:
    items = list(items)
    blocks = {
        (style.product_id, colour.colour): colour
        for style in (*sheet.winning, *sheet.moderate)
        for colour in style.colours
    }
    held = {(lock.product_id, lock.colour): lock.name for lock in sheet.in_production}
    clashes = [
        f"{held[key]} {i.colour}" for i in items if (key := (str(i.product_id), i.colour)) in held
    ]
    if clashes:
        raise LockConflictError(f"Already in production: {', '.join(clashes)}")
    rows = []
    for item in items:
        block = blocks.get((str(item.product_id), item.colour))
        if block is None:
            raise LockTargetMissingError(item.colour)
        rows.append(
            ProductionLock(
                tenant_id=tenant_id,
                industry=IndustryCode(industry),
                product_id=item.product_id,
                colour=item.colour,
                quantities={s: int(c.to_order) for s, c in block.cells.items() if c.to_order},
                skipped_sizes=[s for s, c in block.cells.items() if c.to_order is None],
                horizon_days=sheet.horizon,
                expected_on=expected_on,
                locked_by=user_id,
                locked_at=now,
            )
        )
    session.add_all(rows)
    try:
        await session.flush()
    except IntegrityError as error:  # Two people locked the same colour at once.
        raise LockConflictError("Already in production") from error
    return rows


async def release_lock(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    lock_id: UUID,
    reason: str,
    user_id: UUID,
    now: datetime,
) -> ProductionLock:
    row = await session.scalar(
        select(ProductionLock)
        .where(ProductionLock.id == lock_id, ProductionLock.tenant_id == tenant_id)
        .with_for_update()
    )
    if row is None:
        raise LockTargetMissingError(str(lock_id))
    if row.released_at is not None:
        raise LockConflictError("This lock was already released")
    row.released_at, row.released_by, row.release_reason = now, user_id, reason
    return row
