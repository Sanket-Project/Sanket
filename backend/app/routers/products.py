from __future__ import annotations

import uuid
from typing import Annotated, Any

import structlog
from fastapi import APIRouter, HTTPException, Query, Request
from sqlalchemy import case, exists, func, or_, select

from app.core.exceptions import ConflictError, NotFoundError
from app.core.ids import parse_id_or_404
from app.core.rbac import require_admin
from app.models.product import Product, Sku
from app.routers.industry_router import ActiveIndustry, TenantId, UserId
from app.schemas.product import (
    CatalogSearchOut,
    CatalogSearchProduct,
    CatalogSearchSku,
    OrganizeRequest,
    OrganizeResultOut,
    OrganizeSuggestionsOut,
    OrganizeSummaryOut,
    ProductBulkDelete,
    ProductCreate,
    ProductOut,
    ProductUpdate,
)
from app.services import audit, catalog_organize
from app.services.catalog_styles import CATCH_ALL_EXTERNAL_ID

log = structlog.get_logger(__name__)
router = APIRouter(prefix="/products", tags=["products"])


@router.post("/bulk-delete")
async def bulk_delete_products(
    body: ProductBulkDelete,
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    user_id: UserId,
    _rbac: Annotated[None, require_admin],
) -> dict[str, Any]:
    from app.models.enums import IndustryCode
    from app.models.pharma import PharmaBatch

    db = request.app.state.db
    industry = IndustryCode(ctx.code)
    pids: list[uuid.UUID] = []
    for raw in body.product_ids:
        try:
            pids.append(uuid.UUID(raw))
        except ValueError:
            continue

    if not pids:
        return {"deleted": 0, "cascaded_skus": 0}

    async with db.session(str(tenant_id)) as session:
        batch_count = (
            await session.scalar(
                select(func.count(PharmaBatch.id))
                .join(Sku, Sku.id == PharmaBatch.sku_id)
                .where(
                    Sku.product_id.in_(pids),
                    Sku.tenant_id == tenant_id,
                )
            )
            or 0
        )
        if batch_count:
            raise ConflictError(
                f"Cannot delete products: {batch_count} pharma batch record(s) under their SKUs must be retained (GxP)."
            )

        products = (
            await session.scalars(
                select(Product).where(
                    Product.id.in_(pids),
                    Product.tenant_id == tenant_id,
                    Product.industry == industry,
                )
            )
        ).all()

        if not products:
            return {"deleted": 0, "cascaded_skus": 0}

        actual_pids = [p.id for p in products]
        sku_count = (
            await session.scalar(
                select(func.count(Sku.id)).where(
                    Sku.product_id.in_(actual_pids), Sku.tenant_id == tenant_id
                )
            )
            or 0
        )

        for p in products:
            await audit.record(
                session,
                tenant_id=tenant_id,
                user_id=user_id,
                action="product.delete",
                entity_type="product",
                entity_id=str(p.id),
                industry=industry,
                old_value={"name": p.name, "bulk": True},
                request_id=getattr(request.state, "request_id", None),
            )
            await session.delete(p)

    log.info("products.bulk_deleted", deleted=len(products), cascaded_skus=sku_count)
    return {"deleted": len(products), "cascaded_skus": sku_count}


@router.delete("/all")
async def delete_all_products(
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    user_id: UserId,
    _rbac: Annotated[None, require_admin],
) -> dict[str, Any]:
    """Delete all products and cascading SKUs for the tenant in the active industry."""
    from app.models.enums import IndustryCode
    from app.models.pharma import PharmaBatch

    db = request.app.state.db
    industry = IndustryCode(ctx.code)

    async with db.session(str(tenant_id)) as session:
        batch_count = (
            await session.scalar(
                select(func.count(PharmaBatch.id))
                .join(Sku, Sku.id == PharmaBatch.sku_id)
                .where(
                    Sku.tenant_id == tenant_id,
                    Sku.industry == industry,
                )
            )
            or 0
        )
        if batch_count:
            raise ConflictError(
                f"Cannot clear products: {batch_count} pharma batch record(s) in this industry must be retained (GxP)."
            )

        products = (
            await session.scalars(
                select(Product).where(
                    Product.tenant_id == tenant_id,
                    Product.industry == industry,
                )
            )
        ).all()

        if not products:
            return {"deleted": 0, "cascaded_skus": 0}

        actual_pids = [p.id for p in products]
        sku_count = (
            await session.scalar(
                select(func.count(Sku.id)).where(
                    Sku.product_id.in_(actual_pids), Sku.tenant_id == tenant_id
                )
            )
            or 0
        )

        for p in products:
            await audit.record(
                session,
                tenant_id=tenant_id,
                user_id=user_id,
                action="product.delete",
                entity_type="product",
                entity_id=str(p.id),
                industry=industry,
                old_value={"name": p.name, "clear_all": True},
                request_id=getattr(request.state, "request_id", None),
            )
            await session.delete(p)

    log.info("products.all_deleted", deleted=len(products), cascaded_skus=sku_count)
    return {"deleted": len(products), "cascaded_skus": sku_count}


@router.get("", response_model=list[ProductOut])
async def list_products(
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    limit: int = 50,
    offset: int = 0,
) -> list[Any]:
    from app.models.enums import IndustryCode

    db = request.app.state.db
    industry = IndustryCode(ctx.code)

    async with db.session(str(tenant_id)) as session:
        rows = await session.execute(
            select(Product)
            .where(
                Product.tenant_id == tenant_id,
                Product.industry == industry,
                # "Imported items" is a holding area, not a product: once every
                # SKU has been organized out of it, it is not listed.
                or_(
                    Product.external_id.is_(None),
                    Product.external_id != CATCH_ALL_EXTERNAL_ID,
                    exists(select(Sku.id).where(Sku.tenant_id == tenant_id, Sku.product_id == Product.id)),
                ),
            )
            .order_by(Product.created_at.desc(), Product.id.desc())
            .limit(min(limit, 200))
            .offset(offset)
        )
        return list(rows.scalars().all())


def _like_escape(term: str) -> str:
    """Treat %, _ and \\ in a search term as literal characters."""
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


# Declared before GET /{product_id}, which would otherwise swallow "/search".
@router.get("/search", response_model=CatalogSearchOut)
async def search_catalog(
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    q: Annotated[str, Query(min_length=2, max_length=64)],
    limit: Annotated[int, Query(ge=1, le=20)] = 5,
) -> CatalogSearchOut:
    """Quick actions search (spec §10): SKUs by code, external id or product name; products by name or external id.

    Exact matches first, then prefix matches, then the rest alphabetically.
    """
    from app.models.enums import IndustryCode

    term = q.strip()
    if len(term) < 2:
        raise HTTPException(status_code=422, detail="Search needs at least 2 characters")
    contains = f"%{_like_escape(term)}%"
    lowered = term.lower()
    starts = f"{_like_escape(lowered)}%"
    industry = IndustryCode(ctx.code)
    db = request.app.state.db

    async with db.session(str(tenant_id)) as session:
        code = func.lower(Sku.sku_code)
        sku_rows = (
            await session.execute(
                select(Sku.id, Sku.sku_code, Sku.product_id, Product.name, Sku.is_active)
                .join(Product, Product.id == Sku.product_id)
                .where(
                    Sku.tenant_id == tenant_id,
                    Sku.industry == industry,
                    or_(
                        Sku.sku_code.ilike(contains, escape="\\"),
                        Sku.external_id.ilike(contains, escape="\\"),
                        Product.name.ilike(contains, escape="\\"),
                    ),
                )
                .order_by(
                    case((code == lowered, 0), (code.like(starts, escape="\\"), 1), else_=2),
                    Sku.sku_code,
                    Sku.id,
                )
                .limit(limit)
            )
        ).all()

        name = func.lower(Product.name)
        sku_count = (
            select(func.count(Sku.id))
            .where(Sku.product_id == Product.id)
            .correlate(Product)
            .scalar_subquery()
        )
        product_rows = (
            await session.execute(
                select(Product.id, Product.name, Product.external_id, Product.category, sku_count)
                .where(
                    Product.tenant_id == tenant_id,
                    Product.industry == industry,
                    or_(
                        Product.name.ilike(contains, escape="\\"),
                        Product.external_id.ilike(contains, escape="\\"),
                    ),
                )
                .order_by(
                    case((name == lowered, 0), (name.like(starts, escape="\\"), 1), else_=2),
                    Product.name,
                    Product.id,
                )
                .limit(limit)
            )
        ).all()

    return CatalogSearchOut(
        skus=[
            CatalogSearchSku(
                id=r[0], sku_code=r[1], product_id=r[2], product_name=r[3], is_active=r[4]
            )
            for r in sku_rows
        ],
        products=[
            CatalogSearchProduct(
                id=r[0], name=r[1], external_id=r[2], category=r[3], sku_count=r[4]
            )
            for r in product_rows
        ],
    )


@router.get("/organize/summary", response_model=OrganizeSummaryOut)
async def organize_summary(request: Request, ctx: ActiveIndustry, tenant_id: TenantId) -> Any:
    """How many SKUs still sit in "Imported items" — drives the Products banner."""
    async with request.app.state.db.session(str(tenant_id)) as session:
        return {"ungrouped_count": await catalog_organize.ungrouped_count(session, tenant_id)}


@router.get("/organize/suggestions", response_model=OrganizeSuggestionsOut)
async def organize_suggestions(request: Request, ctx: ActiveIndustry, tenant_id: TenantId) -> Any:
    async with request.app.state.db.session(str(tenant_id)) as session:
        return await catalog_organize.suggestions(session, tenant_id)


@router.post("/organize", response_model=OrganizeResultOut)
async def organize(
    body: OrganizeRequest, request: Request, ctx: ActiveIndustry, tenant_id: TenantId, user_id: UserId
) -> Any:
    """Move SKUs into existing or new styles in one transaction (all or nothing)."""
    from app.models.enums import IndustryCode

    async with request.app.state.db.session(str(tenant_id)) as session:
        return await catalog_organize.apply(
            session, tenant_id=tenant_id, industry=IndustryCode(ctx.code), user_id=user_id,
            groups=body.groups, request_id=getattr(request.state, "request_id", None),
        )


@router.post("", response_model=ProductOut, status_code=201)
async def create_product(
    body: ProductCreate,
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    user_id: UserId,
) -> Any:
    from app.models.enums import IndustryCode

    db = request.app.state.db
    industry = IndustryCode(ctx.code)

    async with db.session(str(tenant_id)) as session:
        if body.external_id:
            existing = await session.scalar(
                select(Product).where(
                    Product.tenant_id == tenant_id,
                    Product.external_id == body.external_id,
                    Product.industry == industry,
                )
            )
            if existing is not None:
                raise ConflictError(f"Product with external_id '{body.external_id}' already exists")

        product = Product(tenant_id=tenant_id, industry=industry, **body.model_dump())
        session.add(product)
        await session.flush()

        await audit.record(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            action="product.create",
            entity_type="product",
            entity_id=str(product.id),
            industry=industry,
            new_value=body.model_dump(mode="json"),
            request_id=getattr(request.state, "request_id", None),
        )

    log.info("product.created", product_id=str(product.id), name=product.name)
    return product


@router.get("/{product_id}", response_model=ProductOut)
async def get_product(
    product_id: str, request: Request, ctx: ActiveIndustry, tenant_id: TenantId
) -> Any:
    db = request.app.state.db
    pid = parse_id_or_404(product_id, "Product")

    async with db.session(str(tenant_id)) as session:
        product = await session.scalar(
            select(Product).where(Product.id == pid, Product.tenant_id == tenant_id)
        )
        if product is None:
            raise NotFoundError("Product")
    return product


@router.delete("/{product_id}")
async def delete_product(
    product_id: str,
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    user_id: UserId,
    _rbac: Annotated[None, require_admin],
) -> dict[str, Any]:
    """Hard-delete a product. Its SKUs cascade-delete via the FK.

    Requires admin or owner role — product deletion is destructive and
    cascades to all child SKUs.

    Blocked if any SKU under the product carries pharma batch records (GxP
    retention) — those must be preserved, so the product can't be removed
    until they are handled.
    """
    from app.models.enums import IndustryCode
    from app.models.pharma import PharmaBatch

    db = request.app.state.db
    pid = parse_id_or_404(product_id, "Product")

    async with db.session(str(tenant_id)) as session:
        product = await session.scalar(
            select(Product).where(Product.id == pid, Product.tenant_id == tenant_id)
        )
        if product is None:
            raise NotFoundError("Product")

        batch_count = (
            await session.scalar(
                select(func.count(PharmaBatch.id))
                .join(Sku, Sku.id == PharmaBatch.sku_id)
                .where(Sku.product_id == pid, Sku.tenant_id == tenant_id)
            )
            or 0
        )
        if batch_count:
            raise ConflictError(
                f"Cannot delete product '{product.name}': {batch_count} pharma batch "
                "record(s) under its SKUs must be retained (GxP)."
            )

        sku_count = (
            await session.scalar(
                select(func.count(Sku.id)).where(Sku.product_id == pid, Sku.tenant_id == tenant_id)
            )
            or 0
        )

        await audit.record(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            action="product.delete",
            entity_type="product",
            entity_id=str(pid),
            industry=IndustryCode(ctx.code),
            old_value={"name": product.name, "cascaded_skus": sku_count},
            request_id=getattr(request.state, "request_id", None),
        )
        await session.delete(product)  # SKUs cascade via ON DELETE CASCADE

    log.info("product.deleted", product_id=str(pid), cascaded_skus=sku_count)
    return {"deleted": True, "id": str(pid), "cascaded_skus": sku_count}


@router.patch("/{product_id}", response_model=ProductOut)
async def update_product(
    product_id: str,
    body: ProductUpdate,
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    user_id: UserId,
) -> Any:
    db = request.app.state.db
    pid = parse_id_or_404(product_id, "Product")

    async with db.session(str(tenant_id)) as session:
        product = await session.scalar(
            select(Product).where(Product.id == pid, Product.tenant_id == tenant_id)
        )
        if product is None:
            raise NotFoundError("Product")

        old_snapshot = {
            "name": product.name,
            "status": product.status.value if product.status else None,
        }
        updates = body.model_dump(exclude_none=True)
        for field, value in updates.items():
            setattr(product, field, value)

        await audit.record(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            action="product.update",
            entity_type="product",
            entity_id=str(pid),
            old_value=old_snapshot,
            new_value=updates,
            request_id=getattr(request.state, "request_id", None),
        )

    return product
