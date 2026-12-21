"""Backfill description variants for one workspace; dry run unless --apply."""

import argparse
import asyncio
import json
import re

from sqlalchemy import select

from app.config import get_settings
from app.core.database import Database
from app.models.product import Sku
from app.services.fashion_sizes import normalize_size


def parse_description(description):
    match = re.search(r"\s-\s+([^/]+)\s*/\s*([^/]+)$", description or "")
    if match:
        colour, size = match.group(1).strip().title(), normalize_size(match.group(2))
        if colour and size:
            return {"color": colour, "size": size}
    return None


async def backfill(session, *, apply=False):
    counts = {"parsed": 0, "skipped": 0, "unparseable": 0}
    rows = (await session.scalars(select(Sku))).all()
    for row in rows:
        attrs = dict(row.attributes or {})
        missing = [key for key in ("color", "size") if not str(attrs.get(key) or "").strip()]
        if not missing:
            counts["skipped"] += 1
            continue
        parsed = parse_description(row.description)
        if parsed is None:
            counts["unparseable"] += 1
            continue
        counts["parsed"] += 1
        if apply:
            row.attributes = {**attrs, **{key: parsed[key] for key in missing}}
    if apply:
        await session.flush()
    return counts


def parser():
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument("--tenant-slug", required=True)
    result.add_argument("--apply", action="store_true")
    return result


async def main(args):
    db = Database(get_settings())
    try:
        await db.assert_tenant_isolation_enforced(strict=True)
        tenant_id = await db.lookup_tenant("slug", args.tenant_slug)
        if tenant_id is None:
            raise ValueError("Workspace not found.")
        async with db.session(str(tenant_id)) as session:
            counts = await backfill(session, apply=args.apply)
        print(json.dumps({"tenant_slug": args.tenant_slug, "dry_run": not args.apply, **counts}))
    finally:
        await db.close()


if __name__ == "__main__":
    asyncio.run(main(parser().parse_args()))
