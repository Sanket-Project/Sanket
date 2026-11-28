"""Group catalogue rows into styles and back each style with a product.

A style is what a planner buys: one product with many colour/size variants.
Every import door (onboarding uploader, Integrations uploader, Smart Import)
and the Organize screen use these rules, so a file and the screen always agree
on what belongs together. Nothing here guesses: a row with no style and no name
has no style, and only the row's *own* colour and size are cut from its name.
"""
from __future__ import annotations

import re
import uuid
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

from sqlalchemy import func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import IndustryCode, ProductStatus
from app.models.product import Product

CATCH_ALL_EXTERNAL_ID = "__imported__"
STYLE_PREFIX = "style:"

_SPACE = re.compile(r"\s+")
_SEPARATORS = " -–/|,"
_TRAILING_PAREN = re.compile(r"\s*\(([^()]*)\)\s*$")


@dataclass(frozen=True, slots=True)
class StyleIdentity:
    key: str
    name: str
    style_code: str | None


def collapse(value: str) -> str:
    return _SPACE.sub(" ", value or "").strip()


def _trim(value: str) -> str:
    return value.rstrip(_SEPARATORS + "\t")


def _drop_one(current: str, tokens: list[str]) -> str | None:
    """Remove one trailing variant segment, or return None when there is none."""
    paren = _TRAILING_PAREN.search(current)
    if paren:
        wanted = {t.casefold() for t in tokens}
        parts = [p.strip().casefold() for p in re.split(r"[,/|]", paren.group(1)) if p.strip()]
        if parts and all(p in wanted for p in parts):
            return current[: paren.start()]
        return None
    for token in tokens:
        cut = len(current) - len(token)
        if cut < 0 or current[cut:].casefold() != token.casefold():
            continue
        if cut == 0 or current[cut - 1] in _SEPARATORS:
            return current[:cut]
    return None


def strip_variant(name: str, tokens: Iterable[str | None]) -> str:
    """Cut this row's own colour/size values off the end of its name.

    Only trailing segments are removed, only exact (case-insensitive) matches,
    and never down to nothing: a name that is only its colour stays whole.
    """
    wanted = sorted({collapse(t) for t in tokens if t and collapse(t)}, key=len, reverse=True)
    current = collapse(name)
    while wanted:
        nxt = _drop_one(current, wanted)
        if nxt is None or not _trim(nxt):
            break
        current = _trim(nxt)
    return current


def style_identity(
    *, style: str | None, name: str | None, variant_values: Iterable[str | None] = ()
) -> StyleIdentity | None:
    """The style a row belongs to: its style value, else its stripped name, else none."""
    tokens = list(variant_values)
    clean_name = strip_variant(name, tokens) if name and collapse(name) else ""
    style_value = collapse(style) if style else ""
    if style_value:
        return StyleIdentity(key=style_value.casefold(), name=clean_name or style_value,
                             style_code=style_value)
    if clean_name:
        return StyleIdentity(key=clean_name.casefold(), name=clean_name, style_code=None)
    return None


def most_common(values: Iterable[str | None]) -> tuple[str | None, int]:
    """Most frequent non-empty value (first seen wins a tie) and the number of distinct values."""
    seen = [v for v in values if v]
    if not seen:
        return None, 0
    counts = Counter(seen)
    best = max(counts.values())
    return next(v for v in seen if counts[v] == best), len(counts)


def style_preview(rows: Iterable[dict[str, Any]], *, sample: int = 20) -> dict[str, Any]:
    """What an import will do: how many styles, variants and ungrouped rows."""
    styles: dict[str, dict[str, Any]] = {}
    variants = ungrouped = 0
    for row in rows:
        variants += 1
        ident = style_identity(style=row.get("style"), name=row.get("_style_name"),
                               variant_values=(row.get("color"), row.get("size")))
        if ident is None:
            ungrouped += 1
            continue
        entry = styles.setdefault(ident.key, {"name": ident.name, "variants": 0})
        entry["variants"] += 1
    return {"styles": len(styles), "variants": variants, "ungrouped": ungrouped,
            "sample": list(styles.values())[:sample]}


async def ensure_style_product(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    industry: IndustryCode,
    identity: StyleIdentity,
    category: str | None = None,
    brand: str | None = None,
    source: str = "upload",
) -> tuple[uuid.UUID, bool]:
    """The product behind a style: by style key, else by name, else a new one.

    Returns ``(product_id, created)``. A same-named product someone made by hand
    is reused rather than duplicated; it gains the style key only if it had no
    external id. The catch-all is never a match.
    """
    external_id = STYLE_PREFIX + identity.key
    found = await session.scalar(
        select(Product.id).where(Product.tenant_id == tenant_id, Product.external_id == external_id)
    )
    if found is not None:
        return found, False

    by_name = (
        await session.execute(
            select(Product.id, Product.external_id)
            .where(
                Product.tenant_id == tenant_id,
                Product.industry == industry,
                func.lower(Product.name) == identity.name.lower(),
                or_(Product.external_id.is_(None), Product.external_id != CATCH_ALL_EXTERNAL_ID),
            )
            .order_by(Product.created_at, Product.id)
            .limit(1)
        )
    ).first()
    if by_name is not None:
        if by_name.external_id is None:
            await session.execute(
                update(Product)
                .where(Product.tenant_id == tenant_id, Product.id == by_name.id)
                .values(external_id=external_id)
            )
        return by_name.id, False

    stmt = (
        pg_insert(Product)
        .values(
            tenant_id=tenant_id,
            industry=industry,
            external_id=external_id,
            name=identity.name[:500],
            category=category or "Uncategorized",
            brand=brand,
            status=ProductStatus.active,
            attributes={"source": source, "style_code": identity.style_code},
        )
        .on_conflict_do_nothing(
            index_elements=[Product.tenant_id, Product.external_id],
            index_where=Product.external_id.isnot(None),
        )
        .returning(Product.id)
    )
    created_id = (await session.execute(stmt)).scalar_one_or_none()
    if created_id is None:  # a concurrent import created it first
        raced = await session.scalar(
            select(Product.id).where(Product.tenant_id == tenant_id, Product.external_id == external_id)
        )
        return raced, False
    return created_id, True
