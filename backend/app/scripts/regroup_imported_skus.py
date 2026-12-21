"""Move SKUs off the "Imported items" catch-all onto real products, for one workspace.

Earlier file imports hung every SKU off one catch-all product and dropped the product name.
This reads each SKU's stored label ("Ishani Denim Cropped Bottoms - Emerald / L"), takes the
product part with the same rule the importer now uses, and links the SKU to that product,
creating it when the workspace has none of that name.

Dry run unless --apply. With --apply it first writes a JSON backup of every SKU it will move
(with its previous product), records ``regrouped_from`` on each moved SKU, writes an audit
entry, and deletes nothing. Inactive SKUs and SKUs without a label stay where they are. Sales,
stock and forecasts reference SKUs by id, so they follow their SKU unchanged.

    python -m app.scripts.regroup_imported_skus --tenant-slug sanket-dev            # dry run
    python -m app.scripts.regroup_imported_skus --tenant-slug sanket-dev --apply
"""

from __future__ import annotations

import argparse
import asyncio
import json
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import cast, func, select, update
from sqlalchemy.dialects.postgresql import JSONB

from app.config import get_settings
from app.core.database import Database
from app.models.product import Product, Sku
from app.services import audit
from app.services.integrations.file_import import (
    IMPORT_PRODUCT_CODE,
    product_name_from_label,
    resolve_products,
)

DEFAULT_BACKUP_DIR = Path(__file__).resolve().parents[3] / "backups" / "regroup"


async def regroup(
    session, tenant_id: uuid.UUID, *, apply: bool, backup_dir: Path = DEFAULT_BACKUP_DIR
) -> dict:
    """Plan (and with ``apply``, perform) the move for one workspace inside its RLS session."""
    report: dict = {
        "dry_run": not apply,
        "skus_on_catch_all": 0,
        "inactive_left": 0,
        "unidentified_left": 0,
    }
    catch_all = (
        await session.execute(
            select(Product.id, Product.industry).where(
                Product.tenant_id == tenant_id, Product.external_id == IMPORT_PRODUCT_CODE
            )
        )
    ).one_or_none()
    skus = (
        []
        if catch_all is None
        else (
            await session.execute(
                select(Sku.id, Sku.sku_code, Sku.description, Sku.attributes, Sku.is_active)
                .where(Sku.tenant_id == tenant_id, Sku.product_id == catch_all.id)
                .order_by(Sku.sku_code)
            )
        ).all()
    )
    report["skus_on_catch_all"] = len(skus)

    movable = []
    rows: list[dict[str, Any]] = []
    for sku in skus:
        attrs = sku.attributes or {}
        if not sku.is_active:
            report["inactive_left"] += 1
            continue
        if not (sku.description or "").strip():
            report["unidentified_left"] += 1
            continue
        movable.append(sku)
        rows.append(
            {
                "_product_code": None,
                "_product_name": product_name_from_label(
                    sku.description, size=attrs.get("size"), color=attrs.get("color")
                ),
                "category": "Uncategorized",
                "brand": attrs.get("brand") or None,
            }
        )

    if not apply:
        names = {row["_product_name"].casefold() for row in rows}
        existing = (
            set(
                (
                    await session.execute(
                        select(func.lower(Product.name)).where(
                            Product.tenant_id == tenant_id,
                            Product.external_id.is_distinct_from(IMPORT_PRODUCT_CODE),
                            func.lower(Product.name).in_(names),
                        )
                    )
                ).scalars()
            )
            if names
            else set()
        )
        return {
            **report,
            "skus_to_move": len(movable),
            "products_to_create": len(names - existing),
            "existing_products_used": len(names & existing),
            "backup": None,
        }

    backup_name = None
    if movable:
        # The backup is written before anything changes, so a failed run can always be undone.
        backup_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
        backup_name = f"regroup-{tenant_id}-{stamp}.json"
        (backup_dir / backup_name).write_text(
            json.dumps(
                {
                    "tenant_id": str(tenant_id),
                    "taken_at": stamp,
                    "catch_all_product_id": str(catch_all.id),
                    "skus": [
                        {"id": str(s.id), "sku_code": s.sku_code, "product_id": str(catch_all.id)}
                        for s in movable
                    ],
                },
                indent=2,
            ),
            encoding="utf-8",
        )

    parents, created = (
        await resolve_products(session, tenant_id, catch_all.industry, rows) if movable else ([], 0)
    )
    for sku, parent in zip(movable, parents, strict=True):
        await session.execute(
            update(Sku)
            .where(Sku.id == sku.id, Sku.tenant_id == tenant_id)
            .values(
                product_id=parent,
                attributes=Sku.attributes.op("||")(
                    cast({"regrouped_from": str(catch_all.id)}, JSONB)
                ),
            )
        )
    if movable:
        await audit.record(
            session,
            tenant_id=tenant_id,
            industry=catch_all.industry,
            action="catalogue.skus_regrouped",
            entity_type="product",
            entity_id=str(catch_all.id),
            strict=True,
            new_value={
                "skus_moved": len(movable),
                "products_created": created,
                "backup": backup_name,
            },
        )
    return {
        **report,
        "skus_moved": len(movable),
        "products_created": created,
        "backup": backup_name,
    }


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    result.add_argument("--tenant-slug", required=True)
    result.add_argument(
        "--apply", action="store_true", help="write the changes (default: report only)"
    )
    result.add_argument("--backup-dir", type=Path, default=DEFAULT_BACKUP_DIR)
    return result


async def main(args) -> None:
    db = Database(get_settings())
    try:
        await db.assert_tenant_isolation_enforced(strict=True)
        tenant_id = await db.lookup_tenant("slug", args.tenant_slug)
        if tenant_id is None:
            raise ValueError("Workspace not found.")
        async with db.session(str(tenant_id)) as session:
            report = await regroup(session, tenant_id, apply=args.apply, backup_dir=args.backup_dir)
        print(json.dumps({"tenant_slug": args.tenant_slug, **report}, indent=2))
    finally:
        await db.close()


if __name__ == "__main__":
    asyncio.run(main(parser().parse_args()))
