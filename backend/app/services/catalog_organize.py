"""Organize: move SKUs out of "Imported items" into real styles.

Suggestions use the same rule as the importer (catalog_styles), applied to what
is stored for each catch-all SKU. Applying is all-or-nothing: every SKU and
product id must belong to the caller's workspace, or nothing changes.
"""
from __future__ import annotations

import uuid
from collections.abc import Sequence
from typing import Any, Protocol

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError, ValidationError
from app.models.enums import IndustryCode
from app.models.product import Product, Sku
from app.services import audit
from app.services.catalog_styles import (
    CATCH_ALL_EXTERNAL_ID,
    StyleIdentity,
    collapse,
    ensure_style_product,
    most_common,
    style_identity,
)

MAX_SKUS_PER_CALL = 5000


class GroupLike(Protocol):
    product_id: uuid.UUID | None
    name: str | None
    category: str | None
    brand: str | None
    sku_ids: list[uuid.UUID]


def _text(value: Any) -> str | None:
    return value.strip() if isinstance(value, str) and value.strip() else None


async def _catch_all_id(session: AsyncSession, tenant_id: uuid.UUID) -> uuid.UUID | None:
    return await session.scalar(
        select(Product.id).where(Product.tenant_id == tenant_id, Product.external_id == CATCH_ALL_EXTERNAL_ID)
    )


async def ungrouped_count(session: AsyncSession, tenant_id: uuid.UUID) -> int:
    catch_all = await _catch_all_id(session, tenant_id)
    if catch_all is None:
        return 0
    count = await session.scalar(
        select(func.count()).select_from(Sku).where(Sku.tenant_id == tenant_id, Sku.product_id == catch_all)
    )
    return int(count or 0)


def _sku_row(sku: Sku) -> dict[str, Any]:
    attrs = sku.attributes or {}
    return {"id": sku.id, "sku_code": sku.sku_code, "color": _text(attrs.get("color")),
            "size": _text(attrs.get("size")), "description": sku.description}


async def suggestions(session: AsyncSession, tenant_id: uuid.UUID) -> dict[str, Any]:
    catch_all = await _catch_all_id(session, tenant_id)
    if catch_all is None:
        return {"ungrouped_count": 0, "groups": [], "leftovers": []}
    skus = (
        await session.scalars(
            select(Sku).where(Sku.tenant_id == tenant_id, Sku.product_id == catch_all).order_by(Sku.sku_code)
        )
    ).all()
    groups: dict[str, dict[str, Any]] = {}
    brands: dict[str, list[str | None]] = {}
    leftovers: list[dict[str, Any]] = []
    for sku in skus:
        attrs = sku.attributes or {}
        ident = style_identity(
            style=_text(attrs.get("style")), name=sku.description,
            variant_values=(_text(attrs.get("color")), _text(attrs.get("size")), _text(attrs.get("size_label"))),
        )
        if ident is None:
            leftovers.append(_sku_row(sku))
            continue
        group = groups.setdefault(ident.key, {"key": ident.key, "name": ident.name, "category": None,
                                              "brand": None, "skus": []})
        group["skus"].append(_sku_row(sku))
        brands.setdefault(ident.key, []).append(_text(attrs.get("brand")))
    for key, group in groups.items():
        group["brand"] = most_common(brands[key])[0]
    return {"ungrouped_count": len(skus),
            "groups": sorted(groups.values(), key=lambda g: g["name"].casefold()),
            "leftovers": leftovers}


async def apply(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    industry: IndustryCode,
    user_id: uuid.UUID | None,
    groups: Sequence[GroupLike],
    request_id: str | None = None,
) -> dict[str, int]:
    all_ids = [sku_id for group in groups for sku_id in group.sku_ids]
    if len(all_ids) > MAX_SKUS_PER_CALL:
        raise ValidationError(f"Organize at most {MAX_SKUS_PER_CALL} items at a time")
    if len(set(all_ids)) != len(all_ids):
        raise ValidationError("An item appears in more than one group")
    for group in groups:
        if group.product_id is None and not collapse(group.name or ""):
            raise ValidationError("Each new style needs a name")

    found = set(
        (await session.scalars(select(Sku.id).where(Sku.tenant_id == tenant_id, Sku.id.in_(all_ids)))).all()
    )
    if found != set(all_ids):
        raise NotFoundError("Sku")

    created = 0
    summary: list[dict[str, Any]] = []
    for group in groups:
        if group.product_id is not None:
            target = await session.scalar(
                select(Product).where(Product.tenant_id == tenant_id, Product.id == group.product_id)
            )
            if target is None:
                raise NotFoundError("Product")
            if target.external_id == CATCH_ALL_EXTERNAL_ID:
                raise ValidationError("Items can't be moved back into 'Imported items'")
            product_id, was_created = target.id, False
        else:
            name = collapse(group.name or "")
            product_id, was_created = await ensure_style_product(
                session, tenant_id=tenant_id, industry=industry,
                identity=StyleIdentity(key=name.casefold(), name=name, style_code=None),
                category=collapse(group.category or "") or None,
                brand=collapse(group.brand or "") or None,
                source="organize",
            )
        await session.execute(
            update(Sku).where(Sku.tenant_id == tenant_id, Sku.id.in_(group.sku_ids)).values(product_id=product_id)
        )
        created += int(was_created)
        summary.append({"product_id": str(product_id), "sku_count": len(group.sku_ids), "created": was_created})

    await audit.record(
        session, tenant_id=tenant_id, user_id=user_id, industry=industry,
        action="catalog.organized", entity_type="catalog",
        new_value={"groups": summary}, request_id=request_id, strict=True,
    )
    return {"styles_created": created, "skus_moved": len(all_ids)}
