# Fashion Catalog: Styles, Costs and Editing — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A catalog upload produces real styles with colour/size variants carrying cost and lead time, anything ungrouped can be organized in the app, and products and SKUs are editable.

**Architecture:** One new pure-plus-DB module (`catalog_styles.py`) owns the grouping rule and the find-or-create of a style's product; the importer, the upload analysis and a new organize service (`catalog_organize.py`) all call it, so a file and the Organize screen always agree. The frontend adds an Organize page, edit modals on the product and SKU pages, and small changes to the uploader, Products page and Buying Sheet.

**Tech Stack:** FastAPI, SQLAlchemy 2 async, PostgreSQL 16 with FORCE RLS, pytest + testcontainers; React 19 + Vite + TypeScript, TanStack Query, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-28-fashion-catalog-styles-design.md`

## Global Constraints

- Work only in the worktree `C:\Users\admin\Desktop\Prisma\.claude\worktrees\fashion-journey` on branch `feat/fashion-client-journey`.
- Commit with an explicit pathspec only: `git add -- <paths>` then `git commit -m "..." -- <paths>`. Never `git add -A`, `git commit -a`, `git stash`, or `git reset`.
- Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- No schema migration. Every column used already exists on `products` and `skus`.
- All DB access runs in `db.session(str(tenant_id))` (RLS) with an explicit `tenant_id` filter. No superuser path in application code.
- Icons come only from `frontend/src/components/ui/icons.tsx`.
- Fail honestly: never invent a style, a category or a number. Ungrouped stays ungrouped.
- Catch-all product: `external_id == "__imported__"`, name "Imported items", category "Imported".
- Style product key: `external_id == "style:" + key`, key = case-folded, whitespace-collapsed style value or stripped name.
- Fashion screens say "style"; other industries say "product group".
- Backend tests need Docker Desktop running (testcontainers). Run from `backend/`: `uv run pytest <path> -q`.
- Frontend tests run from `frontend/`: `npx vitest run <path>`.

## File Structure

**Backend — create**
- `backend/app/services/catalog_styles.py` — grouping rule (pure) + `ensure_style_product` (DB).
- `backend/app/services/catalog_organize.py` — Organize suggestions and apply.
- `backend/tests/test_catalog_styles.py` — pure rule tests.
- `backend/tests/test_catalog_style_products.py` — `ensure_style_product` DB tests.
- `backend/tests/test_catalog_style_import.py` — importer DB tests + style name reaching analytics.
- `backend/tests/test_catalog_organize_api.py` — Organize API tests.
- `backend/tests/test_sku_update_attributes.py` — SKU edit merges attributes.

**Backend — modify**
- `backend/app/services/integrations/file_import.py` — aliases, `map_product_row`, products branch of `import_rows`.
- `backend/app/services/integrations/import_layout.py:19-23` — products fields.
- `backend/app/services/integrations/import_plan.py:13-18` — products destination fields.
- `backend/app/services/integrations/import_review.py:51-116` — `style_preview` on products analysis.
- `backend/app/schemas/integrations.py:143-161` — `UploadResult` counts.
- `backend/app/schemas/product.py` — organize schemas.
- `backend/app/routers/products.py` — organize endpoints, hide empty catch-all.
- `backend/app/routers/skus.py:498-540` — merge attributes on edit.
- `backend/app/services/buying_sheet.py:463-469` — `no_styles` reason.
- `backend/tests/test_file_import.py`, `backend/tests/test_import_analysis_api.py`, `backend/tests/test_buying_sheet.py` — new tests.

**Frontend — create**
- `frontend/src/utils/catalog.ts` (+ `catalog.test.ts`) — `styleNoun`, `isCatchAll`.
- `frontend/src/pages/ProductsOrganize.tsx` (+ `ProductsOrganize.test.tsx`).
- `frontend/src/components/products/ProductEditModal.tsx`, `AddVariantModal.tsx`, `SkuBuyingDetails.tsx`, `StylePickerModal.tsx` (+ tests).

**Frontend — modify**
- `frontend/src/types/api.ts`, `frontend/src/api/products.ts`, `frontend/src/api/integrations.ts` — types and calls.
- `frontend/src/components/ui/Input.tsx` — `requiredMark`.
- `frontend/src/components/integrations/ImportUploader.tsx` — fields and style preview.
- `frontend/src/pages/Products.tsx` — banner, required marks.
- `frontend/src/pages/detail/ProductDetail.tsx`, `frontend/src/pages/detail/SkuDetail.tsx` — editing.
- `frontend/src/pages/BuyingSheet.tsx` — Organize link.
- `frontend/src/App.tsx` — `/workspace/products/organize` route.

---

### Task 1: Style grouping rules (pure)

**Files:**
- Create: `backend/app/services/catalog_styles.py`
- Test: `backend/tests/test_catalog_styles.py`

**Interfaces:**
- Produces:
  - `CATCH_ALL_EXTERNAL_ID: str = "__imported__"`, `STYLE_PREFIX: str = "style:"`
  - `collapse(value: str) -> str`
  - `@dataclass(frozen=True) StyleIdentity(key: str, name: str, style_code: str | None)`
  - `strip_variant(name: str, tokens: Iterable[str | None]) -> str`
  - `style_identity(*, style: str | None, name: str | None, variant_values: Iterable[str | None] = ()) -> StyleIdentity | None`
  - `most_common(values: Iterable[str | None]) -> tuple[str | None, int]`
  - `style_preview(rows: Iterable[dict], *, sample: int = 20) -> dict` with keys `styles`, `variants`, `ungrouped`, `sample` (list of `{"name": str, "variants": int}`). Reads row keys `style`, `_style_name`, `color`, `size`.

- [ ] **Step 1: Write the failing tests**

```python
# backend/tests/test_catalog_styles.py
"""The style rule every import door and the Organize screen share."""
from __future__ import annotations

import pytest

from app.services.catalog_styles import (
    StyleIdentity,
    most_common,
    strip_variant,
    style_identity,
    style_preview,
)


@pytest.mark.parametrize(
    ("name", "tokens", "expected"),
    [
        ("Kora Draped Linen Blazer - Olive - M", ("Olive", "M"), "Kora Draped Linen Blazer"),
        ("Kora Tee Black (L)", ("Black", "L"), "Kora Tee"),
        ("Black Tee", ("Black", "M"), "Black Tee"),
        ("Free Flow Kaftan FREE", ("Ivory", "FREE"), "Free Flow Kaftan"),
        ("Kora Tee (Olive, M)", ("olive", "m"), "Kora Tee"),
        ("Kora Tee / Olive / M", ("Olive", "M"), "Kora Tee"),
        ("Kora Tee | XL", ("XL",), "Kora Tee"),
        ("Kora Tee - XM", ("M",), "Kora Tee - XM"),
        ("Kora Tee (Organic)", ("Black", "M"), "Kora Tee (Organic)"),
        ("Olive", ("Olive",), "Olive"),
        ("  Kora   Tee   Olive ", ("Olive", None, ""), "Kora Tee"),
        ("Kora Tee", (), "Kora Tee"),
    ],
)
def test_strip_variant_removes_only_this_rows_trailing_variant(name, tokens, expected):
    assert strip_variant(name, tokens) == expected


def test_style_column_wins_and_names_the_style_from_the_stripped_name():
    ident = style_identity(style=" AK-BLZ-01 ", name="Kora Linen Blazer - Olive - M",
                           variant_values=("Olive", "M"))
    assert ident == StyleIdentity(key="ak-blz-01", name="Kora Linen Blazer", style_code="AK-BLZ-01")


def test_style_column_without_a_name_uses_the_style_value():
    assert style_identity(style="AK-BLZ-01", name=None) == StyleIdentity(
        key="ak-blz-01", name="AK-BLZ-01", style_code="AK-BLZ-01")


def test_name_only_rows_group_by_the_stripped_name_case_insensitively():
    a = style_identity(style=None, name="Kora Tee Black M", variant_values=("Black", "M"))
    b = style_identity(style=None, name="KORA TEE white l", variant_values=("White", "L"))
    assert a is not None and b is not None
    assert a.key == b.key == "kora tee"
    assert a.name == "Kora Tee"
    assert a.style_code is None


def test_a_row_with_neither_style_nor_name_has_no_style():
    assert style_identity(style=None, name=None) is None
    assert style_identity(style="  ", name="") is None


def test_most_common_ignores_blanks_and_first_seen_wins_a_tie():
    assert most_common(["Tops", None, "", "Dresses", "Tops"]) == ("Tops", 2)
    assert most_common(["Dresses", "Tops"]) == ("Dresses", 2)
    assert most_common([None, ""]) == (None, 0)


def test_style_preview_counts_styles_variants_and_ungrouped_rows():
    rows = [
        {"style": None, "_style_name": "Kora Tee Black M", "color": "Black", "size": "M"},
        {"style": None, "_style_name": "Kora Tee Black L", "color": "Black", "size": "L"},
        {"style": "AK-BLZ", "_style_name": "Kora Blazer Olive M", "color": "Olive", "size": "M"},
        {"style": None, "_style_name": None, "color": None, "size": None},
    ]
    preview = style_preview(rows)
    assert preview == {
        "styles": 2,
        "variants": 4,
        "ungrouped": 1,
        "sample": [{"name": "Kora Tee", "variants": 2}, {"name": "Kora Blazer", "variants": 1}],
    }
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && uv run pytest tests/test_catalog_styles.py -q`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.services.catalog_styles'`

- [ ] **Step 3: Write the minimal implementation**

```python
# backend/app/services/catalog_styles.py
"""Group catalogue rows into styles and back each style with a product.

A style is what a planner buys: one product with many colour/size variants.
Every import door (onboarding uploader, Integrations uploader, Smart Import)
and the Organize screen use these rules, so a file and the screen always agree
on what belongs together. Nothing here guesses: a row with no style and no name
has no style, and only the row's *own* colour and size are cut from its name.
"""
from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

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
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd backend && uv run pytest tests/test_catalog_styles.py -q`
Expected: PASS (19 passed)

- [ ] **Step 5: Commit**

```bash
git add -- backend/app/services/catalog_styles.py backend/tests/test_catalog_styles.py
git commit -m "feat(catalog): style grouping rule shared by imports and organize

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/catalog_styles.py backend/tests/test_catalog_styles.py
```

---

### Task 2: Import fields for style, cost and buying parameters

**Files:**
- Modify: `backend/app/services/integrations/file_import.py` (`_ALIASES` lines 66-246; `map_product_row` lines 670-697; new helpers next to `_decimal_field`)
- Modify: `backend/app/services/integrations/import_layout.py:19-23`
- Modify: `backend/app/services/integrations/import_plan.py:13-18`
- Test: `backend/tests/test_file_import.py` (append)

**Interfaces:**
- Produces:
  - `map_product_row(row, hmap)` additionally returns `style: str | None`, `_style_name: str | None` (the name as given; `None` for SKU-code-only rows), `unit_cost: Decimal | None`, `lead_time_days: int | None`, `moq: int | None`, `safety_stock: int | None`, `reorder_point: int | None`.
  - `BUYING_FIELDS: tuple[str, ...] = ("unit_cost", "lead_time_days", "moq", "safety_stock", "reorder_point")`
  - `hmap_for_kind(hmap: dict[str, str], kind: str) -> dict[str, str]` — drops product-only fields for sales/inventory so those columns stay in `source_columns`.

- [ ] **Step 1: Write the failing tests** (append to `backend/tests/test_file_import.py`)

```python
# ── Style, cost and buying fields (fashion catalog, sub-project A) ───────────
def test_header_map_reads_style_cost_and_buying_columns():
    hmap = fi._build_header_map([
        "Style Code", "Product Name", "SKU", "Unit Cost", "Selling Price",
        "Lead Time (days)", "MOQ", "Safety Stock", "Reorder Level",
    ])
    assert hmap["style"] == "Style Code"
    assert hmap["unit_cost"] == "Unit Cost"
    assert hmap["price"] == "Selling Price"
    assert hmap["lead_time_days"] == "Lead Time (days)"
    assert hmap["moq"] == "MOQ"
    assert hmap["safety_stock"] == "Safety Stock"
    assert hmap["reorder_point"] == "Reorder Level"


@pytest.mark.parametrize("header", ["Cost", "Cost Price", "Unit Cost", "unit_cost", "Landed Cost"])
def test_cost_headers_are_unit_cost_never_selling_price(header):
    hmap = fi._build_header_map(["SKU", header])
    assert hmap.get("unit_cost") == header
    assert "price" not in hmap


def test_sales_files_keep_a_cost_column_as_a_source_field():
    hmap = fi.hmap_for_kind(fi._build_header_map(["SKU", "Qty", "Date", "Cost"]), "sales")
    assert "unit_cost" not in hmap and "price" not in hmap
    row = fi.map_sales_row({"SKU": "A", "Qty": "2", "Date": "2026-01-05", "Cost": "40"}, hmap)
    assert row["gross_revenue"] is None
    assert row["metadata_"]["source_columns"] == {"Cost": "40"}


def test_product_row_carries_style_name_and_buying_fields():
    hmap = {"sku": "SKU", "name": "Name", "style": "Style", "unit_cost": "Cost",
            "lead_time_days": "Lead", "moq": "MOQ", "safety_stock": "SS", "reorder_point": "ROP"}
    row = fi.map_product_row({"SKU": "AK-1", "Name": "Kora Tee Black M", "Style": "AK-TEE",
                              "Cost": "450.50", "Lead": "21.0", "MOQ": "12", "SS": "4", "ROP": "9"}, hmap)
    assert row["style"] == "AK-TEE"
    assert row["_style_name"] == "Kora Tee Black M"
    assert row["unit_cost"] == Decimal("450.50")
    assert (row["lead_time_days"], row["moq"], row["safety_stock"], row["reorder_point"]) == (21, 12, 4, 9)


def test_product_row_without_a_name_has_no_style_name_and_blank_buying_fields():
    row = fi.map_product_row({"SKU": "AK-1", "Cost": ""}, {"sku": "SKU", "unit_cost": "Cost"})
    assert row["_style_name"] is None
    assert row["name"] == "AK-1"
    assert row["unit_cost"] is None
    assert row["lead_time_days"] is None


@pytest.mark.parametrize(
    ("field", "value", "message"),
    [
        ("lead_time_days", "12.5", "lead time"),
        ("lead_time_days", "731", "lead time"),
        ("lead_time_days", "-1", "lead time"),
        ("moq", "0", "MOQ"),
        ("safety_stock", "-3", "safety stock"),
        ("reorder_point", "two", "reorder point"),
        ("unit_cost", "-5", "unit cost"),
        ("unit_cost", "abc", "unit_cost"),
    ],
)
def test_bad_buying_values_are_row_errors_naming_the_sku(field, value, message):
    with pytest.raises(fi.RowError, match=f"(?i){message}.*AK-1"):
        fi.map_product_row({"SKU": "AK-1", "V": value}, {"sku": "SKU", field: "V"})


def test_layout_and_planner_offer_the_new_product_fields():
    from app.services.integrations import import_layout, import_plan
    for field in ("style", "unit_cost", "lead_time_days", "moq", "safety_stock", "reorder_point"):
        assert field in import_layout.fields_for("products")
        assert field in import_plan.DESTINATION_FIELDS["products"]
    assert "unit_cost" not in import_layout.fields_for("sales")
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && uv run pytest tests/test_file_import.py -q -k "style or cost or buying or layout_and_planner"`
Expected: FAIL (`KeyError: 'style'`, `AttributeError: ... has no attribute 'hmap_for_kind'`, assertion on `price`)

- [ ] **Step 3: Write the minimal implementation**

In `_ALIASES` (`file_import.py`):

1. In `"price"`, delete the three entries `"costprice"`, `"unitcost"`, `"cost"`.
2. Replace the existing `"reorder_point"` entry with:

```python
    "reorder_point": {
        "reorderpoint",
        "reorderthreshold",
        "reorderlevel",
        "rop",
        "minstock",
        "minimumstock",
    },
    "safety_stock": {"safetystock", "safetylevel", "safetythreshold", "bufferstock", "safetystockunits"},
```

3. Add after the `"gtin"` entry (end of the dict):

```python
    # A style (product family) groups colour/size variants into one product.
    # "productcode" is deliberately absent: in many exports it is the SKU itself.
    "style": {
        "style", "stylecode", "styleno", "stylenumber", "stylename", "styleid",
        "parentsku", "parentcode", "parent", "parentid",
        "article", "articleno", "articlenumber", "modelno", "modelnumber",
    },
    # What the business pays for one unit. Never an alias of selling price:
    # reading cost as price silently corrupts revenue.
    "unit_cost": {
        "unitcost", "costprice", "cost", "landedcost", "purchaseprice",
        "buyprice", "buyingprice", "costperunit",
    },
    "lead_time_days": {"leadtime", "leadtimedays", "leaddays", "leadtimeindays", "supplierleadtime"},
    "moq": {"moq", "minorderqty", "minorderquantity", "minimumorderqty", "minimumorderquantity", "minqty"},
```

Add below `_decimal_field`:

```python
#: SKU buying parameters a catalogue file may carry. Blank keeps the stored value.
BUYING_FIELDS: tuple[str, ...] = ("unit_cost", "lead_time_days", "moq", "safety_stock", "reorder_point")

#: Fields only a catalogue import reads. Sales/inventory files keep these columns
#: as preserved source fields instead of silently dropping them.
_PRODUCT_ONLY_FIELDS = frozenset({"style", "unit_cost", "lead_time_days", "moq", "safety_stock"})


def hmap_for_kind(hmap: dict[str, str], kind: str) -> dict[str, str]:
    if kind == "products":
        return hmap
    return {field: header for field, header in hmap.items() if field not in _PRODUCT_ONLY_FIELDS}


def _whole_field(
    row: dict, hmap: dict, field: str, sku: str, *, label: str, minimum: int, maximum: int | None = None
) -> int | None:
    raw = row.get(hmap.get(field, ""))
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        return None
    value = _to_int(raw)
    if value is None or value < minimum or (maximum is not None and value > maximum):
        bound = f"{minimum}–{maximum}" if maximum is not None else f"{minimum} or more"
        raise RowError(f"invalid {label} for SKU {sku} — use a whole number, {bound}")
    return value
```

Replace `map_product_row` with:

```python
def map_product_row(row: dict[str, Any], hmap: dict[str, str]) -> dict[str, Any]:
    sku = str(row.get(hmap.get("sku", ""), "") or "").strip()
    name = str(row.get(hmap.get("name", ""), "") or "").strip()
    given_name = name or None
    if not sku and not name:
        raise RowError("missing SKU or product name")
    if not sku:
        # Common real-world catalog exports (and the in-app Products importer)
        # only require a name/category — not an explicit SKU code. Derive a
        # deterministic code from the name rather than rejecting the row, so
        # the two import paths accept the same files. The hash suffix is a pure
        # function of the name, so re-importing the same file upserts the same
        # sku_code (idempotent) instead of creating duplicate SKUs each run,
        # while still keeping distinct full names that slugify alike apart.
        digest = hashlib.sha1(name.encode("utf-8")).hexdigest()[:6]
        sku = f"{_slugify(name)}-{digest}"
    name = name or sku
    unit_cost = _decimal_field(row, hmap, "unit_cost", sku)
    if unit_cost is not None and unit_cost < 0:
        raise RowError(f"unit cost for SKU {sku} cannot be negative")
    return {
        "_sku_code": sku,
        "name": name,
        # The name exactly as the file gave it; None when the row had only a SKU
        # code, so such a row is never grouped under a style named after itself.
        "_style_name": given_name,
        "style": (str(row.get(hmap.get("style", ""), "") or "").strip() or None),
        "brand": (str(row.get(hmap.get("brand", ""), "") or "").strip() or None),
        "category": (str(row.get(hmap.get("category", ""), "") or "").strip() or "Uncategorized"),
        "description": (str(row.get(hmap.get("description", ""), "") or "").strip() or None),
        "gtin": (str(row.get(hmap.get("gtin", ""), "") or "").strip() or None),
        "unit_price": _decimal_field(row, hmap, "price", sku),
        "unit_cost": unit_cost,
        "lead_time_days": _whole_field(row, hmap, "lead_time_days", sku,
                                       label="lead time (days)", minimum=0, maximum=730),
        "moq": _whole_field(row, hmap, "moq", sku, label="MOQ", minimum=1),
        "safety_stock": _whole_field(row, hmap, "safety_stock", sku, label="safety stock", minimum=0),
        "reorder_point": _whole_field(row, hmap, "reorder_point", sku, label="reorder point", minimum=0),
        # Variant attributes, validated per industry by the importer (each size
        # is its own SKU; a bad size is a row error, never merged into another).
        "size": (str(row.get(hmap.get("size", ""), "") or "").strip() or None),
        "color": (str(row.get(hmap.get("color", ""), "") or "").strip() or None),
        "currency": _clean_currency(row.get(hmap.get("currency", ""))),
        "source_columns": _source_columns(row, hmap),
    }
```

In `import_rows`, apply the kind filter to both mapping branches. Directly after the `if column_mapping is not None: ... else: ...` block (just before `mapper = {...}`), add:

```python
    hmap = hmap_for_kind(hmap, kind)
```

In `import_layout.py` replace the `"products"` entry of `_FIELDS`:

```python
    "products": ("sku", "name", "style", "brand", "category", "description", "gtin", "price", "unit_cost",
                 "lead_time_days", "moq", "safety_stock", "reorder_point", "size", "color", "currency"),
```

In `import_plan.py` replace the `"products"` entry of `DESTINATION_FIELDS` with the same tuple. Update the comment above it to: `#: Fields each destination reads. ``cogs`` exists only for the planner.`

- [ ] **Step 4: Run the tests to verify they pass, plus the import suites that pin aliases**

Run: `cd backend && uv run pytest tests/test_file_import.py tests/test_import_layout.py tests/test_import_plan.py tests/test_smart_import.py tests/test_v1_import_contracts.py -q`
Expected: PASS. (`test_header_map_fashion_retail_inventory_columns` still maps "Reorder Threshold" to `reorder_point`.)

- [ ] **Step 5: Commit**

```bash
git add -- backend/app/services/integrations/file_import.py backend/app/services/integrations/import_layout.py backend/app/services/integrations/import_plan.py backend/tests/test_file_import.py
git commit -m "feat(import): read style, unit cost and buying fields; cost is never selling price

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/file_import.py backend/app/services/integrations/import_layout.py backend/app/services/integrations/import_plan.py backend/tests/test_file_import.py
```

---

### Task 3: Find or create a style's product

**Files:**
- Modify: `backend/app/services/catalog_styles.py` (append)
- Test: `backend/tests/test_catalog_style_products.py`

**Interfaces:**
- Consumes: `StyleIdentity`, `CATCH_ALL_EXTERNAL_ID`, `STYLE_PREFIX` (Task 1).
- Produces: `async def ensure_style_product(session: AsyncSession, *, tenant_id: uuid.UUID, industry: IndustryCode, identity: StyleIdentity, category: str | None = None, brand: str | None = None, source: str = "upload") -> tuple[uuid.UUID, bool]` — `(product_id, created)`.

- [ ] **Step 1: Write the failing tests**

```python
# backend/tests/test_catalog_style_products.py
"""A style's product is found by key, then by name, and only then created."""
from __future__ import annotations

import uuid

from sqlalchemy import text

from app.models.enums import IndustryCode
from app.services.catalog_styles import StyleIdentity, ensure_style_product

BLAZER = StyleIdentity(key="kora linen blazer", name="Kora Linen Blazer", style_code=None)


async def _products(db, tenant):
    async with db.session(str(tenant)) as s:
        rows = await s.execute(text(
            "SELECT name, external_id, category, brand, attributes FROM products ORDER BY name"))
        return [tuple(r) for r in rows.all()]


async def test_creates_once_then_finds_by_key(app_role_db, make_tenant):
    tenant = await make_tenant()
    async with app_role_db.session(str(tenant)) as s:
        first, created = await ensure_style_product(
            s, tenant_id=tenant, industry=IndustryCode.fashion, identity=BLAZER,
            category="Blazers", brand="Atelier Kora")
    async with app_role_db.session(str(tenant)) as s:
        again, created_again = await ensure_style_product(
            s, tenant_id=tenant, industry=IndustryCode.fashion, identity=BLAZER, category="Other")
    assert created is True and created_again is False and first == again
    [(name, external_id, category, brand, attributes)] = await _products(app_role_db, tenant)
    assert (name, external_id, category, brand) == (
        "Kora Linen Blazer", "style:kora linen blazer", "Blazers", "Atelier Kora")
    assert attributes == {"source": "upload", "style_code": None}


async def test_missing_category_is_uncategorized(app_role_db, make_tenant):
    tenant = await make_tenant()
    async with app_role_db.session(str(tenant)) as s:
        await ensure_style_product(s, tenant_id=tenant, industry=IndustryCode.fashion, identity=BLAZER)
    assert (await _products(app_role_db, tenant))[0][2] == "Uncategorized"


async def test_reuses_a_same_named_product_and_gives_it_the_style_key(app_role_db, make_tenant):
    tenant = await make_tenant()
    pid = uuid.uuid4()
    async with app_role_db.session(str(tenant)) as s:
        await s.execute(text(
            "INSERT INTO products (id, tenant_id, industry, name, category) "
            "VALUES (:p, :t, 'fashion', 'KORA linen BLAZER', 'Blazers')"), {"p": pid, "t": tenant})
    async with app_role_db.session(str(tenant)) as s:
        found, created = await ensure_style_product(
            s, tenant_id=tenant, industry=IndustryCode.fashion, identity=BLAZER)
    assert (found, created) == (pid, False)
    assert (await _products(app_role_db, tenant))[0][1] == "style:kora linen blazer"


async def test_leaves_a_different_external_id_alone(app_role_db, make_tenant):
    tenant = await make_tenant()
    pid = uuid.uuid4()
    async with app_role_db.session(str(tenant)) as s:
        await s.execute(text(
            "INSERT INTO products (id, tenant_id, industry, name, category, external_id) "
            "VALUES (:p, :t, 'fashion', 'Kora Linen Blazer', 'Blazers', 'ERP-77')"), {"p": pid, "t": tenant})
    async with app_role_db.session(str(tenant)) as s:
        found, _ = await ensure_style_product(
            s, tenant_id=tenant, industry=IndustryCode.fashion, identity=BLAZER)
    assert found == pid
    assert (await _products(app_role_db, tenant))[0][1] == "ERP-77"


async def test_never_matches_the_catch_all_product(app_role_db, make_tenant):
    tenant = await make_tenant()
    async with app_role_db.session(str(tenant)) as s:
        await s.execute(text(
            "INSERT INTO products (id, tenant_id, industry, name, category, external_id) "
            "VALUES (:p, :t, 'fashion', 'Imported items', 'Imported', '__imported__')"),
            {"p": uuid.uuid4(), "t": tenant})
    ident = StyleIdentity(key="imported items", name="Imported items", style_code=None)
    async with app_role_db.session(str(tenant)) as s:
        _, created = await ensure_style_product(
            s, tenant_id=tenant, industry=IndustryCode.fashion, identity=ident)
    assert created is True


async def test_another_workspace_product_is_invisible(app_role_db, make_tenant):
    mine, theirs = await make_tenant(), await make_tenant()
    async with app_role_db.session(str(theirs)) as s:
        await ensure_style_product(s, tenant_id=theirs, industry=IndustryCode.fashion, identity=BLAZER)
    async with app_role_db.session(str(mine)) as s:
        _, created = await ensure_style_product(
            s, tenant_id=mine, industry=IndustryCode.fashion, identity=BLAZER)
    assert created is True
    assert len(await _products(app_role_db, mine)) == 1
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && uv run pytest tests/test_catalog_style_products.py -q`
Expected: FAIL with `ImportError: cannot import name 'ensure_style_product'`

- [ ] **Step 3: Write the minimal implementation** (append to `catalog_styles.py`; add the imports at the top of the file)

```python
# add to the imports at the top of catalog_styles.py
import uuid

from sqlalchemy import func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import IndustryCode, ProductStatus
from app.models.product import Product
```

```python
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
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd backend && uv run pytest tests/test_catalog_style_products.py tests/test_catalog_styles.py -q`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- backend/app/services/catalog_styles.py backend/tests/test_catalog_style_products.py
git commit -m "feat(catalog): find or create a style's product by key, then by name

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/catalog_styles.py backend/tests/test_catalog_style_products.py
```

---

### Task 4: The importer places SKUs in styles and stores buying fields

**Files:**
- Modify: `backend/app/services/integrations/file_import.py` (imports; stats dict in `import_rows`; products branch lines 1165-1219; new helper `_place_styles`)
- Modify: `backend/app/schemas/integrations.py:143-161`
- Test: `backend/tests/test_catalog_style_import.py`

**Interfaces:**
- Consumes: `style_identity`, `most_common`, `ensure_style_product`, `StyleIdentity` (Tasks 1, 3); `BUYING_FIELDS`, `map_product_row` fields (Task 2).
- Produces: import stats keys `products_created` (new styles), `skus_in_styles`, `skus_ungrouped`; `UploadResult.skus_in_styles: int = 0`, `UploadResult.skus_ungrouped: int = 0`. SKU `attributes.style` holds the raw style value when given.

- [ ] **Step 1: Write the failing tests**

```python
# backend/tests/test_catalog_style_import.py
"""A catalogue import builds real styles; it never shuffles SKUs someone placed."""
from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy import text

from app.models.enums import IndustryCode
from app.services.integrations import file_import as fi

HEADERS = ["SKU", "Style Code", "Product Name", "Colour", "Size", "Category", "Selling Price",
           "Unit Cost", "Lead Time (days)", "MOQ"]


def _row(sku, style, name, colour, size, category="Blazers", price="4990", cost="1850", lead="21", moq="6"):
    return dict(zip(HEADERS, [sku, style, name, colour, size, category, price, cost, lead, moq]))


CATALOG = [
    _row("AK-BLZ-OLV-M", "AK-BLZ", "Kora Draped Linen Blazer - Olive - M", "Olive", "M"),
    _row("AK-BLZ-OLV-L", "AK-BLZ", "Kora Draped Linen Blazer - Olive - L", "Olive", "L"),
    _row("AK-BLZ-IVR-M", "AK-BLZ", "Kora Draped Linen Blazer - Ivory - M", "Ivory", "M"),
    _row("AK-KFT-IVR-F", "AK-KFT", "Free Flow Kaftan Ivory FREE", "Ivory", "FREE", "Kaftans", "3290", "990", "14", "10"),
    _row("AK-KFT-RST-F", "AK-KFT", "Free Flow Kaftan Rust FREE", "Rust", "FREE", "Kaftans", "3290", "990", "14", "10"),
]


async def _import(db, tenant, rows, headers=HEADERS):
    return await fi.import_rows(db=db, tenant_id=tenant, industry=IndustryCode.fashion,
                                kind="products", headers=headers, records=rows, currency="INR")


async def _placement(db, tenant):
    async with db.session(str(tenant)) as s:
        rows = await s.execute(text(
            "SELECT s.sku_code, p.name FROM skus s JOIN products p ON p.id = s.product_id ORDER BY s.sku_code"))
        return dict(rows.all())


async def test_style_column_groups_variants_into_named_styles(app_role_db, make_tenant):
    tenant = await make_tenant()
    stats = await _import(app_role_db, tenant, CATALOG)
    assert stats["products_created"] == 2
    assert (stats["skus_in_styles"], stats["skus_ungrouped"]) == (5, 0)
    assert await _placement(app_role_db, tenant) == {
        "AK-BLZ-IVR-M": "Kora Draped Linen Blazer", "AK-BLZ-OLV-L": "Kora Draped Linen Blazer",
        "AK-BLZ-OLV-M": "Kora Draped Linen Blazer", "AK-KFT-IVR-F": "Free Flow Kaftan",
        "AK-KFT-RST-F": "Free Flow Kaftan"}
    async with app_role_db.session(str(tenant)) as s:
        cats = dict((await s.execute(text(
            "SELECT name, category FROM products WHERE external_id LIKE 'style:%'"))).all())
        sku = (await s.execute(text(
            "SELECT unit_cost, unit_price, lead_time_days, moq, attributes->>'style' "
            "FROM skus WHERE sku_code = 'AK-BLZ-OLV-M'"))).one()
    assert cats == {"Kora Draped Linen Blazer": "Blazers", "Free Flow Kaftan": "Kaftans"}
    assert tuple(sku) == (Decimal("1850.0000"), Decimal("4990.0000"), 21, 6, "AK-BLZ")


async def test_names_alone_give_the_same_styles(app_role_db, make_tenant):
    tenant = await make_tenant()
    headers = [h for h in HEADERS if h != "Style Code"]
    rows = [{k: v for k, v in r.items() if k != "Style Code"} for r in CATALOG]
    stats = await _import(app_role_db, tenant, rows, headers)
    assert stats["products_created"] == 2
    assert set((await _placement(app_role_db, tenant)).values()) == {
        "Kora Draped Linen Blazer", "Free Flow Kaftan"}


async def test_sku_only_rows_stay_ungrouped(app_role_db, make_tenant):
    tenant = await make_tenant()
    stats = await _import(app_role_db, tenant, [{"SKU": "LOOSE-1"}], ["SKU"])
    assert (stats["skus_in_styles"], stats["skus_ungrouped"], stats["products_created"]) == (0, 1, 0)
    assert await _placement(app_role_db, tenant) == {"LOOSE-1": "Imported items"}


async def test_reimporting_the_same_file_creates_nothing_new(app_role_db, make_tenant):
    tenant = await make_tenant()
    await _import(app_role_db, tenant, CATALOG)
    again = await _import(app_role_db, tenant, CATALOG)
    assert (again["products_created"], again["skus_created"]) == (0, 0)
    async with app_role_db.session(str(tenant)) as s:
        assert await s.scalar(text("SELECT count(*) FROM products WHERE external_id LIKE 'style:%'")) == 2


async def test_catch_all_skus_move_into_their_style_on_reimport(app_role_db, make_tenant):
    tenant = await make_tenant()
    await _import(app_role_db, tenant, [{"SKU": r["SKU"]} for r in CATALOG], ["SKU"])
    assert set((await _placement(app_role_db, tenant)).values()) == {"Imported items"}
    stats = await _import(app_role_db, tenant, CATALOG)
    assert stats["skus_in_styles"] == 5
    assert set((await _placement(app_role_db, tenant)).values()) == {
        "Kora Draped Linen Blazer", "Free Flow Kaftan"}


async def test_a_sku_someone_placed_is_never_moved_by_an_upload(app_role_db, make_tenant):
    tenant = await make_tenant()
    await _import(app_role_db, tenant, CATALOG)
    chosen = uuid.uuid4()
    async with app_role_db.session(str(tenant)) as s:
        await s.execute(text("INSERT INTO products (id, tenant_id, industry, name, category) "
                             "VALUES (:p, :t, 'fashion', 'Festive Capsule', 'Edits')"), {"p": chosen, "t": tenant})
        await s.execute(text("UPDATE skus SET product_id = :p WHERE sku_code = 'AK-BLZ-OLV-M'"), {"p": chosen})
    await _import(app_role_db, tenant, CATALOG)
    assert (await _placement(app_role_db, tenant))["AK-BLZ-OLV-M"] == "Festive Capsule"


async def test_category_disagreement_uses_the_most_common_and_warns_once(app_role_db, make_tenant):
    tenant = await make_tenant()
    rows = [dict(r) for r in CATALOG[:3]]
    rows[2]["Category"] = "Jackets"
    stats = await _import(app_role_db, tenant, rows)
    assert [w for w in stats["warnings"] if "categories" in w] == [
        "Style Kora Draped Linen Blazer: rows list 2 categories; used Blazers"]


async def test_blank_buying_cells_keep_stored_values(app_role_db, make_tenant):
    tenant = await make_tenant()
    await _import(app_role_db, tenant, CATALOG[:1])
    blank = dict(CATALOG[0], **{"Unit Cost": "", "Lead Time (days)": "", "MOQ": ""})
    await _import(app_role_db, tenant, [blank])
    async with app_role_db.session(str(tenant)) as s:
        sku = (await s.execute(text(
            "SELECT unit_cost, lead_time_days, moq FROM skus WHERE sku_code = 'AK-BLZ-OLV-M'"))).one()
    assert tuple(sku) == (Decimal("1850.0000"), 21, 6)


async def test_a_bad_lead_time_skips_only_that_row(app_role_db, make_tenant):
    tenant = await make_tenant()
    rows = [dict(CATALOG[0], **{"Lead Time (days)": "12.5"}), CATALOG[1]]
    stats = await _import(app_role_db, tenant, rows)
    assert stats["rows_imported"] == 1
    assert any("AK-BLZ-OLV-M" in e and "lead time" in e for e in stats["errors"])


async def test_top_products_show_the_style_name(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace("fashion")
    await _import(app_role_db, tenant, CATALOG[:1])
    await fi.import_rows(db=app_role_db, tenant_id=tenant, industry=IndustryCode.fashion, kind="sales",
                         headers=["SKU", "Qty", "Date"],
                         records=[{"SKU": "AK-BLZ-OLV-M", "Qty": "3", "Date": "2026-11-02"}])
    r = await client.get("/api/v1/analytics/sales/top-products?period=all", headers=headers)
    assert r.status_code == 200, r.text
    assert r.json()["products"][0]["product_name"] == "Kora Draped Linen Blazer"
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && uv run pytest tests/test_catalog_style_import.py -q`
Expected: FAIL (`KeyError: 'skus_in_styles'`; placements read "Imported items")

- [ ] **Step 3: Write the minimal implementation**

In `file_import.py` imports:

```python
from sqlalchemy import case, cast, func, select, text
...
from app.services.catalog_styles import StyleIdentity, ensure_style_product, most_common, style_identity
```

In the `stats` dict of `import_rows`, after `"inventory_rows": 0,` add:

```python
        "skus_in_styles": 0,
        "skus_ungrouped": 0,
```

Add this helper above `import_rows`:

```python
async def _place_styles(
    session,
    tenant_id: uuid.UUID,
    industry: IndustryCode,
    prepared: list[tuple[dict[str, Any], dict[str, Any], StyleIdentity | None]],
    stats: dict[str, Any],
) -> dict[str, uuid.UUID]:
    """One product per style in the file; returns style key → product id."""
    rows_by_style: dict[str, list[dict[str, Any]]] = {}
    identities: dict[str, StyleIdentity] = {}
    names: dict[str, set[str]] = {}
    for m, _variant, identity in prepared:
        if identity is None:
            continue
        rows_by_style.setdefault(identity.key, []).append(m)
        identities.setdefault(identity.key, identity)
        names.setdefault(identity.key, set()).add(identity.name)

    def warn(message: str) -> None:
        if len(stats["warnings"]) < 50:
            stats["warnings"].append(message)

    product_ids: dict[str, uuid.UUID] = {}
    for key, rows in rows_by_style.items():
        identity = identities[key]
        category, n_categories = most_common(r["category"] for r in rows if r["category"] != "Uncategorized")
        brand, _ = most_common(r["brand"] for r in rows)
        if n_categories > 1:
            warn(f"Style {identity.name}: rows list {n_categories} categories; used {category}")
        if len(names[key]) > 1:
            warn(f"Style {identity.style_code or identity.name}: rows use {len(names[key])} names; "
                 f"used {identity.name}")
        product_id, created = await ensure_style_product(
            session, tenant_id=tenant_id, industry=industry, identity=identity,
            category=category, brand=brand, source=SOURCE,
        )
        product_ids[key] = product_id
        stats["products_created"] += int(created)
    return product_ids
```

Replace the whole `if kind == "products":` branch (from `ctx = get_industry_context(...)` through `stats["rows_imported"] += 1`) with:

```python
        if kind == "products":
            ctx = get_industry_context(industry.value)
            default_currency = _clean_currency(currency) or await _workspace_currency(
                session, tenant_id
            )
            # Pass 1: validate each row's variant and work out its style.
            prepared: list[tuple[dict[str, Any], dict[str, Any], StyleIdentity | None]] = []
            for m in mapped:
                variant = {k: m[k] for k in ("size", "color") if m.get(k)}
                variant = ctx.normalize_sku_attributes(variant)
                problems = ctx.validate_sku_attributes(variant)
                if problems:
                    stats["rows_skipped"] += 1
                    if len(stats["errors"]) < 50:
                        stats["errors"].append(
                            f"Row {m['_row']}: SKU {m['_sku_code']}: {'; '.join(problems)}"
                        )
                    continue
                identity = style_identity(
                    style=m["style"], name=m["_style_name"],
                    variant_values=(m["color"], m["size"], variant.get("size")),
                )
                prepared.append((m, variant, identity))

            # Pass 2: one product per style.
            style_ids = await _place_styles(session, tenant_id, industry, prepared, stats)

            # Pass 3: the SKUs. An existing SKU moves into its style only when it
            # is still in the catch-all; a SKU someone placed stays where it is.
            for m, variant, identity in prepared:
                product_id = style_ids[identity.key] if identity else import_product_id
                # gtin lives in attributes (not the column) to avoid tripping the
                # partial-unique gtin index on dirty catalogs — same choice the
                # Shopify sync makes for the barcode field.
                attrs = {
                    "source": SOURCE,
                    "brand": m["brand"],
                    "gtin": m["gtin"],
                    "style": m["style"],
                    "source_columns": m["source_columns"],
                    **variant,
                }
                new_sku_currency = m["currency"] or default_currency
                # A file that does not supply a value keeps the known one: blank
                # means "not in this file", not "clear it" (a gross-margin export
                # with no price column must not wipe prices set by a stock file).
                supplied = {k: v for k, v in attrs.items() if v is not None}
                buying = {k: m[k] for k in BUYING_FIELDS if m[k] is not None}
                insert = pg_insert(Sku)
                stmt = (
                    insert
                    .values(
                        tenant_id=tenant_id,
                        product_id=product_id,
                        industry=industry,
                        sku_code=m["_sku_code"],
                        description=m["description"],
                        unit_price=m["unit_price"],
                        attributes=attrs,
                        is_active=True,
                        **buying,
                        **({"currency": new_sku_currency} if new_sku_currency else {}),
                    )
                    .on_conflict_do_update(
                        index_elements=[Sku.tenant_id, Sku.sku_code],
                        set_={
                            "product_id": case(
                                (Sku.product_id == import_product_id, insert.excluded.product_id),
                                else_=Sku.product_id,
                            ),
                            "description": func.coalesce(insert.excluded.description, Sku.description),
                            "unit_price": func.coalesce(insert.excluded.unit_price, Sku.unit_price),
                            "attributes": Sku.attributes.op("||")(cast(supplied, JSONB)),
                            **{k: getattr(insert.excluded, k) for k in buying},
                            # Only an explicit currency column re-prices an existing SKU.
                            **({"currency": m["currency"]} if m["currency"] else {}),
                        },
                    )
                    .returning(Sku.id, Sku.product_id)
                )
                sku_id, placed_in = (await session.execute(stmt)).one()
                sku_map[m["_sku_code"]] = sku_id
                stats["rows_imported"] += 1
                stats["skus_ungrouped" if placed_in == import_product_id else "skus_in_styles"] += 1
```

In `backend/app/schemas/integrations.py` `UploadResult`, after `inventory_rows: int = 0` add:

```python
    # Catalogue imports: SKUs that sit in a real style vs. left in "Imported items".
    skus_in_styles: int = 0
    skus_ungrouped: int = 0
```

- [ ] **Step 4: Run the tests to verify they pass, then the neighbouring import suites**

Run: `cd backend && uv run pytest tests/test_catalog_style_import.py tests/test_fashion_sizes.py tests/test_file_import.py tests/test_smart_import.py tests/test_smart_import_api.py tests/test_integrations_hub_db.py tests/test_upload_api_replay.py -q`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- backend/app/services/integrations/file_import.py backend/app/schemas/integrations.py backend/tests/test_catalog_style_import.py
git commit -m "feat(import): catalogue rows land in real styles with cost and lead time

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/file_import.py backend/app/schemas/integrations.py backend/tests/test_catalog_style_import.py
```

---

### Task 5: Style preview in the upload analysis

**Files:**
- Modify: `backend/app/services/integrations/import_review.py:51-116`
- Test: `backend/tests/test_import_analysis_api.py` (append)

**Interfaces:**
- Consumes: `style_preview` (Task 1), `map_product_row` (Task 2).
- Produces: for `kind == "products"`, each analysis table carries `style_preview: {"styles", "variants", "ungrouped", "sample": [{"name", "variants"}]}`.

- [ ] **Step 1: Write the failing test** (append to `backend/tests/test_import_analysis_api.py`)

```python
async def test_product_analysis_previews_styles_before_saving(client, signed_in_workspace):
    _, headers = await signed_in_workspace("fashion")
    body = (b"SKU,Product Name,Colour,Size\n"
            b"AK-1,Kora Tee Black M,Black,M\nAK-2,Kora Tee Black L,Black,L\n"
            b"AK-3,Free Flow Kaftan Ivory FREE,Ivory,FREE\n")
    r = await client.post("/api/v1/integrations/upload/analyze", headers=headers,
                          data={"kind": "products"}, files={"file": ("catalog.csv", body, "text/csv")})
    assert r.status_code == 200, r.text
    assert r.json()["tables"][0]["style_preview"] == {
        "styles": 2, "variants": 3, "ungrouped": 0,
        "sample": [{"name": "Kora Tee", "variants": 2}, {"name": "Free Flow Kaftan", "variants": 1}]}
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd backend && uv run pytest tests/test_import_analysis_api.py -q -k previews_styles`
Expected: FAIL with `KeyError: 'style_preview'`

- [ ] **Step 3: Write the minimal implementation**

In `import_review.py` add the import:

```python
from app.services.catalog_styles import style_preview
```

Replace the candidate loop inside `analyze_import`:

```python
        candidates, product_rows = [], []
        for record in table.records:
            try:
                mapped_row = map_product_row(record, mapping)
            except ValueError:
                continue
            candidates.append({"_sku_code": mapped_row["_sku_code"]})
            product_rows.append(mapped_row)
        if kind == "products":
            item["style_preview"] = style_preview(product_rows)
```

- [ ] **Step 4: Run the analysis tests to verify they pass**

Run: `cd backend && uv run pytest tests/test_import_analysis_api.py tests/test_import_confirmation.py tests/test_import_binding.py -q`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- backend/app/services/integrations/import_review.py backend/tests/test_import_analysis_api.py
git commit -m "feat(import): preview the styles a catalogue file will create

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/import_review.py backend/tests/test_import_analysis_api.py
```

---

### Task 6: Organize service

**Files:**
- Create: `backend/app/services/catalog_organize.py`
- Test: `backend/tests/test_catalog_organize_api.py` (service-level tests here; API tests added in Task 7)

**Interfaces:**
- Consumes: `CATCH_ALL_EXTERNAL_ID`, `StyleIdentity`, `collapse`, `ensure_style_product`, `most_common`, `style_identity` (Tasks 1, 3).
- Produces:
  - `async def ungrouped_count(session, tenant_id) -> int`
  - `async def suggestions(session, tenant_id) -> dict` — `{"ungrouped_count": int, "groups": [{"key", "name", "category": None, "brand", "skus": [SkuRow]}], "leftovers": [SkuRow]}` with `SkuRow = {"id": uuid, "sku_code", "color", "size", "description"}`.
  - `class GroupLike(Protocol)` with `product_id: uuid.UUID | None`, `name`, `category`, `brand: str | None`, `sku_ids: list[uuid.UUID]`.
  - `async def apply(session, *, tenant_id, industry, user_id, groups: Sequence[GroupLike], request_id=None) -> dict` — `{"styles_created": int, "skus_moved": int}`. Raises `NotFoundError` (404) and `ValidationError` (422) from `app.core.exceptions`.

- [ ] **Step 1: Write the failing tests**

```python
# backend/tests/test_catalog_organize_api.py
"""Organize: group what sits in "Imported items" into styles, all or nothing."""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field

import pytest
from sqlalchemy import text

from app.core.exceptions import NotFoundError, ValidationError
from app.models.enums import IndustryCode
from app.services import catalog_organize


@dataclass
class G:
    sku_ids: list[uuid.UUID]
    product_id: uuid.UUID | None = None
    name: str | None = None
    category: str | None = None
    brand: str | None = None


@dataclass
class Seeded:
    tenant: uuid.UUID
    catch_all: uuid.UUID
    skus: dict[str, uuid.UUID] = field(default_factory=dict)


async def seed_catch_all(db, tenant) -> Seeded:
    """A workspace that imported before styles existed: every SKU in the catch-all."""
    out = Seeded(tenant=tenant, catch_all=uuid.uuid4())
    async with db.session(str(tenant)) as s:
        await s.execute(text(
            "INSERT INTO products (id, tenant_id, industry, name, category, external_id) "
            "VALUES (:p, :t, 'fashion', 'Imported items', 'Imported', '__imported__')"),
            {"p": out.catch_all, "t": tenant})
        for code, desc, colour, size in [
            ("AK-TEE-BLK-M", "Kora Tee Black M", "Black", "M"),
            ("AK-TEE-BLK-L", "Kora Tee Black L", "Black", "L"),
            ("AK-KFT-IVR-F", "Free Flow Kaftan Ivory", "Ivory", "FREE"),
            ("LOOSE-1", None, None, None),
        ]:
            sid = uuid.uuid4()
            out.skus[code] = sid
            attrs = '{"brand": "Atelier Kora"' + (f', "color": "{colour}", "size": "{size}"' if colour else "") + "}"
            await s.execute(text(
                "INSERT INTO skus (id, tenant_id, industry, product_id, sku_code, description, attributes) "
                "VALUES (:s, :t, 'fashion', :p, :c, :d, CAST(:a AS jsonb))"),
                {"s": sid, "t": tenant, "p": out.catch_all, "c": code, "d": desc, "a": attrs})
    return out


async def placement(db, tenant):
    async with db.session(str(tenant)) as s:
        rows = await s.execute(text(
            "SELECT s.sku_code, p.name FROM skus s JOIN products p ON p.id = s.product_id ORDER BY 1"))
        return dict(rows.all())


async def test_suggestions_group_catch_all_skus_and_list_leftovers(app_role_db, make_tenant):
    seeded = await seed_catch_all(app_role_db, await make_tenant())
    async with app_role_db.session(str(seeded.tenant)) as s:
        assert await catalog_organize.ungrouped_count(s, seeded.tenant) == 4
        got = await catalog_organize.suggestions(s, seeded.tenant)
    assert got["ungrouped_count"] == 4
    assert [(g["name"], g["brand"], [x["sku_code"] for x in g["skus"]]) for g in got["groups"]] == [
        ("Free Flow Kaftan", "Atelier Kora", ["AK-KFT-IVR-F"]),
        ("Kora Tee", "Atelier Kora", ["AK-TEE-BLK-L", "AK-TEE-BLK-M"]),
    ]
    assert [x["sku_code"] for x in got["leftovers"]] == ["LOOSE-1"]


async def test_apply_creates_styles_moves_skus_and_audits(app_role_db, make_tenant):
    seeded = await seed_catch_all(app_role_db, await make_tenant())
    groups = [G(name="Kora Tee", category="Tops", sku_ids=[seeded.skus["AK-TEE-BLK-M"], seeded.skus["AK-TEE-BLK-L"]])]
    async with app_role_db.session(str(seeded.tenant)) as s:
        result = await catalog_organize.apply(s, tenant_id=seeded.tenant, industry=IndustryCode.fashion,
                                              user_id=None, groups=groups)
    assert result == {"styles_created": 1, "skus_moved": 2}
    placed = await placement(app_role_db, seeded.tenant)
    assert placed["AK-TEE-BLK-M"] == placed["AK-TEE-BLK-L"] == "Kora Tee"
    async with app_role_db.session(str(seeded.tenant)) as s:
        assert await s.scalar(text("SELECT category FROM products WHERE name = 'Kora Tee'")) == "Tops"
        assert await s.scalar(text(
            "SELECT count(*) FROM audit_log WHERE action = 'catalog.organized'")) == 1


async def test_apply_into_an_existing_style(app_role_db, make_tenant):
    seeded = await seed_catch_all(app_role_db, await make_tenant())
    target = uuid.uuid4()
    async with app_role_db.session(str(seeded.tenant)) as s:
        await s.execute(text("INSERT INTO products (id, tenant_id, industry, name, category) "
                             "VALUES (:p, :t, 'fashion', 'Kaftans Edit', 'Kaftans')"), {"p": target, "t": seeded.tenant})
        await catalog_organize.apply(s, tenant_id=seeded.tenant, industry=IndustryCode.fashion, user_id=None,
                                     groups=[G(product_id=target, sku_ids=[seeded.skus["LOOSE-1"]])])
    assert (await placement(app_role_db, seeded.tenant))["LOOSE-1"] == "Kaftans Edit"


@pytest.mark.parametrize("case", ["duplicate", "catch_all", "no_name", "too_many"])
async def test_apply_rejects_bad_requests_and_changes_nothing(app_role_db, make_tenant, case):
    seeded = await seed_catch_all(app_role_db, await make_tenant())
    tee = seeded.skus["AK-TEE-BLK-M"]
    groups = {
        "duplicate": [G(name="A", sku_ids=[tee]), G(name="B", sku_ids=[tee])],
        "catch_all": [G(product_id=seeded.catch_all, sku_ids=[tee])],
        "no_name": [G(name="   ", sku_ids=[tee])],
        "too_many": [G(name="A", sku_ids=[uuid.uuid4() for _ in range(5001)])],
    }[case]
    before = await placement(app_role_db, seeded.tenant)
    with pytest.raises(ValidationError):
        async with app_role_db.session(str(seeded.tenant)) as s:
            await catalog_organize.apply(s, tenant_id=seeded.tenant, industry=IndustryCode.fashion,
                                         user_id=None, groups=groups)
    assert await placement(app_role_db, seeded.tenant) == before


async def test_another_workspaces_ids_are_not_found_and_nothing_changes(app_role_db, make_tenant):
    mine = await seed_catch_all(app_role_db, await make_tenant())
    theirs = await seed_catch_all(app_role_db, await make_tenant())
    before_mine, before_theirs = await placement(app_role_db, mine.tenant), await placement(app_role_db, theirs.tenant)
    for groups in (
        [G(name="Kora Tee", sku_ids=[mine.skus["AK-TEE-BLK-M"], theirs.skus["AK-TEE-BLK-L"]])],
        [G(product_id=theirs.catch_all, sku_ids=[mine.skus["AK-TEE-BLK-M"]])],
    ):
        with pytest.raises(NotFoundError):
            async with app_role_db.session(str(mine.tenant)) as s:
                await catalog_organize.apply(s, tenant_id=mine.tenant, industry=IndustryCode.fashion,
                                             user_id=None, groups=groups)
    assert await placement(app_role_db, mine.tenant) == before_mine
    assert await placement(app_role_db, theirs.tenant) == before_theirs
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && uv run pytest tests/test_catalog_organize_api.py -q`
Expected: FAIL with `ImportError: cannot import name 'catalog_organize'`

- [ ] **Step 3: Write the minimal implementation**

```python
# backend/app/services/catalog_organize.py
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
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd backend && uv run pytest tests/test_catalog_organize_api.py -q`
Expected: PASS (10 passed). If the `ValidationError` cases fail with `TypeError` instead, check the constructor in `app/core/exceptions.py` takes a single `detail` string (it does at line 55).

- [ ] **Step 5: Commit**

```bash
git add -- backend/app/services/catalog_organize.py backend/tests/test_catalog_organize_api.py
git commit -m "feat(catalog): organize imported items into styles, all or nothing

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/catalog_organize.py backend/tests/test_catalog_organize_api.py
```

---

### Task 7: Organize endpoints, and an empty catch-all stays out of the product list

**Files:**
- Modify: `backend/app/schemas/product.py` (append schemas)
- Modify: `backend/app/routers/products.py` (imports; `list_products` lines 184-205; new routes after `search_catalog`)
- Test: `backend/tests/test_catalog_organize_api.py` (append)

**Interfaces:**
- Consumes: `catalog_organize.ungrouped_count/suggestions/apply` (Task 6).
- Produces: `GET /api/v1/products/organize/summary` → `{"ungrouped_count": int}`; `GET /api/v1/products/organize/suggestions` → suggestions shape; `POST /api/v1/products/organize` body `{"groups": [{"product_id"?, "name"?, "category"?, "brand"?, "sku_ids": [uuid]}]}` → `{"styles_created": int, "skus_moved": int}`.

- [ ] **Step 1: Write the failing tests** (append to `backend/tests/test_catalog_organize_api.py`)

```python
async def test_organize_api_round_trip_and_empty_catch_all_is_hidden(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace("fashion")
    seeded = await seed_catch_all(app_role_db, tenant)
    summary = await client.get("/api/v1/products/organize/summary", headers=headers)
    assert summary.status_code == 200, summary.text
    assert summary.json() == {"ungrouped_count": 4}
    sugg = (await client.get("/api/v1/products/organize/suggestions", headers=headers)).json()
    body = {"groups": [
        {"name": g["name"], "category": "Tops", "brand": g["brand"], "sku_ids": [x["id"] for x in g["skus"]]}
        for g in sugg["groups"]] + [{"name": "Loose Edit", "category": "Misc", "sku_ids": [str(seeded.skus["LOOSE-1"])]}]}
    r = await client.post("/api/v1/products/organize", headers=headers, json=body)
    assert r.status_code == 200, r.text
    assert r.json() == {"styles_created": 3, "skus_moved": 4}
    names = [p["name"] for p in (await client.get("/api/v1/products", headers=headers)).json()]
    assert "Imported items" not in names
    assert sorted(names) == ["Free Flow Kaftan", "Kora Tee", "Loose Edit"]


async def test_organize_api_answers_404_and_422(client, signed_in_workspace, app_role_db, make_tenant):
    tenant, headers = await signed_in_workspace("fashion")
    mine = await seed_catch_all(app_role_db, tenant)
    theirs = await seed_catch_all(app_role_db, await make_tenant())
    foreign = await client.post("/api/v1/products/organize", headers=headers, json={"groups": [
        {"name": "X", "sku_ids": [str(theirs.skus["AK-TEE-BLK-M"])]}]})
    assert foreign.status_code == 404
    dup = await client.post("/api/v1/products/organize", headers=headers, json={"groups": [
        {"name": "A", "sku_ids": [str(mine.skus["LOOSE-1"])]}, {"name": "B", "sku_ids": [str(mine.skus["LOOSE-1"])]}]})
    assert dup.status_code == 422
    empty = await client.post("/api/v1/products/organize", headers=headers, json={"groups": []})
    assert empty.status_code == 422
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && uv run pytest tests/test_catalog_organize_api.py -q -k "api_"`
Expected: FAIL (`404` from `/products/organize/summary` being read as a product id, or `405`)

- [ ] **Step 3: Write the minimal implementation**

Append to `backend/app/schemas/product.py` (it already imports `uuid`, `BaseModel`, `Field`):

```python
class OrganizeGroupIn(BaseModel):
    product_id: uuid.UUID | None = None
    name: str | None = Field(None, max_length=500)
    category: str | None = Field(None, max_length=200)
    brand: str | None = Field(None, max_length=200)
    sku_ids: list[uuid.UUID] = Field(min_length=1, max_length=5000)


class OrganizeRequest(BaseModel):
    groups: list[OrganizeGroupIn] = Field(min_length=1, max_length=500)


class OrganizeSkuOut(BaseModel):
    id: uuid.UUID
    sku_code: str
    color: str | None
    size: str | None
    description: str | None


class OrganizeSuggestionOut(BaseModel):
    key: str
    name: str
    category: str | None
    brand: str | None
    skus: list[OrganizeSkuOut]


class OrganizeSuggestionsOut(BaseModel):
    ungrouped_count: int
    groups: list[OrganizeSuggestionOut]
    leftovers: list[OrganizeSkuOut]


class OrganizeSummaryOut(BaseModel):
    ungrouped_count: int


class OrganizeResultOut(BaseModel):
    styles_created: int
    skus_moved: int
```

In `backend/app/routers/products.py`:

- imports: change to `from sqlalchemy import case, exists, func, or_, select`; add the five schema names to the `from app.schemas.product import (...)` list (`OrganizeRequest`, `OrganizeResultOut`, `OrganizeSuggestionsOut`, `OrganizeSummaryOut`); add `from app.services import audit, catalog_organize` (replacing `from app.services import audit`) and `from app.services.catalog_styles import CATCH_ALL_EXTERNAL_ID`.
- In `list_products`, replace the `.where(...)` line with:

```python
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
```

- Directly after the `search_catalog` handler (before `@router.post("", ...)`), add:

```python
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
```

- [ ] **Step 4: Run the tests to verify they pass, plus the product router suites**

Run: `cd backend && uv run pytest tests/test_catalog_organize_api.py tests/test_product_cleanup_confirmation.py tests/test_rbac.py -q`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- backend/app/schemas/product.py backend/app/routers/products.py backend/tests/test_catalog_organize_api.py
git commit -m "feat(products): organize endpoints; an empty catch-all is not listed

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/schemas/product.py backend/app/routers/products.py backend/tests/test_catalog_organize_api.py
```

---

### Task 8: Editing a SKU merges its attributes

**Files:**
- Modify: `backend/app/routers/skus.py:520-523`
- Test: `backend/tests/test_sku_update_attributes.py`

**Interfaces:**
- Produces: `PATCH /api/v1/skus/{id}` with `attributes` merges into stored attributes; a key sent as `null` is removed; validation runs on the merged result.

- [ ] **Step 1: Write the failing test**

```python
# backend/tests/test_sku_update_attributes.py
"""The SKU edit form sends colour and size; it must not erase everything else."""
from __future__ import annotations

import uuid

from sqlalchemy import text


async def test_patch_merges_attributes_and_null_removes_a_key(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace("fashion")
    pid, sid = uuid.uuid4(), uuid.uuid4()
    async with app_role_db.session(str(tenant)) as s:
        await s.execute(text("INSERT INTO products (id, tenant_id, industry, name, category) "
                             "VALUES (:p, :t, 'fashion', 'Kora Tee', 'Tops')"), {"p": pid, "t": tenant})
        await s.execute(text(
            "INSERT INTO skus (id, tenant_id, industry, product_id, sku_code, attributes) VALUES "
            "(:s, :t, 'fashion', :p, 'AK-TEE-M', CAST(:a AS jsonb))"),
            {"s": sid, "t": tenant, "p": pid,
             "a": '{"source": "upload", "source_columns": {"Fabric": "Linen"}, "color": "Black", "size": "M"}'})
    r = await client.patch(f"/api/v1/skus/{sid}", headers=headers, json={"attributes": {"color": "Olive", "size": None}})
    assert r.status_code == 200, r.text
    assert r.json()["attributes"] == {"source": "upload", "source_columns": {"Fabric": "Linen"}, "color": "Olive"}


async def test_patch_still_refuses_an_invalid_size(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace("fashion")
    pid, sid = uuid.uuid4(), uuid.uuid4()
    async with app_role_db.session(str(tenant)) as s:
        await s.execute(text("INSERT INTO products (id, tenant_id, industry, name, category) "
                             "VALUES (:p, :t, 'fashion', 'Kora Tee', 'Tops')"), {"p": pid, "t": tenant})
        await s.execute(text("INSERT INTO skus (id, tenant_id, industry, product_id, sku_code) "
                             "VALUES (:s, :t, 'fashion', :p, 'AK-TEE-M')"), {"s": sid, "t": tenant, "p": pid})
    r = await client.patch(f"/api/v1/skus/{sid}", headers=headers, json={"attributes": {"size": "GIANT"}})
    assert r.status_code == 422
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && uv run pytest tests/test_sku_update_attributes.py -q`
Expected: first test FAILS (stored attributes replaced: `{"color": "Olive", "size": None}`); second PASSES already.

- [ ] **Step 3: Write the minimal implementation**

In `update_sku` replace:

```python
        if "attributes" in updates:
            updates["attributes"] = _checked_attributes(ctx, updates["attributes"])
```

with:

```python
        if body.attributes is not None:
            # The edit form sends only what it shows (colour, size). Merge, so the
            # import's source, source_columns and size_label survive; null removes a key.
            # Read body.attributes, not `updates`: exclude_none may already have
            # dropped the nulls that mean "remove this key".
            merged = {**(sku.attributes or {}), **body.attributes}
            merged = {k: v for k, v in merged.items() if v is not None}
            updates["attributes"] = _checked_attributes(ctx, merged)
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd backend && uv run pytest tests/test_sku_update_attributes.py tests/test_sku_bulk_import.py tests/test_rbac.py -q`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- backend/app/routers/skus.py backend/tests/test_sku_update_attributes.py
git commit -m "fix(skus): editing colour or size keeps the SKU's other attributes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/routers/skus.py backend/tests/test_sku_update_attributes.py
```

---

### Task 9: Buying Sheet explains missing styles plainly

**Files:**
- Modify: `backend/app/services/buying_sheet.py:466-469`
- Test: `backend/tests/test_buying_sheet.py` (append)

- [ ] **Step 1: Write the failing test** (append; `inputs`, `sku`, `build_sheet`, `NOW` exist in the file)

```python
def test_no_styles_reason_says_what_is_wrong_in_plain_words():
    result = build_sheet(
        inputs(skus=tuple(sku(i, product_id="imported", category="Imported") for i in range(12))),
        winning_count=35, moderate_count=100, now=NOW,
    )
    assert result.state == "no_styles"
    assert result.reason == "Your items aren't grouped into styles yet."
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd backend && uv run pytest tests/test_buying_sheet.py -q -k plain_words`
Expected: FAIL (reason is the old Integrations text)

- [ ] **Step 3: Write the minimal implementation**

In `build_sheet`, replace the `no_styles` reason string with `"Your items aren't grouped into styles yet."`.

- [ ] **Step 4: Run the Buying Sheet suites**

Run: `cd backend && uv run pytest tests/test_buying_sheet.py tests/test_buying_sheet_api.py tests/test_buying_sheet_loader.py -q`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- backend/app/services/buying_sheet.py backend/tests/test_buying_sheet.py
git commit -m "fix(buying-sheet): say plainly that items aren't grouped into styles

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/buying_sheet.py backend/tests/test_buying_sheet.py
```

---

### Task 10: Frontend catalog helpers, types and API calls

**Files:**
- Create: `frontend/src/utils/catalog.ts`, `frontend/src/utils/catalog.test.ts`
- Modify: `frontend/src/types/api.ts` (append), `frontend/src/api/products.ts`, `frontend/src/api/integrations.ts:143-166`

**Interfaces:**
- Produces:
  - `CATCH_ALL_EXTERNAL_ID = "__imported__"`; `isCatchAll(p: { external_id: string | null }): boolean`; `styleNoun(industry: IndustryCode, plural?: boolean): string`.
  - Types `OrganizeSku`, `OrganizeSuggestion`, `OrganizeSuggestions`, `OrganizeGroupBody`, `OrganizeResult`.
  - `productsApi.organizeSummary(): Promise<{ ungrouped_count: number }>`, `productsApi.organizeSuggestions(): Promise<OrganizeSuggestions>`, `productsApi.organize(groups: OrganizeGroupBody[]): Promise<OrganizeResult>`.
  - `ImportTable.style_preview?: StylePreview`; `StylePreview = { styles: number; variants: number; ungrouped: number; sample: { name: string; variants: number }[] }`.

- [ ] **Step 1: Write the failing test**

```ts
// frontend/src/utils/catalog.test.ts
import { expect, it } from "vitest";
import { isCatchAll, styleNoun } from "@/utils/catalog";

it("calls a product family a style in fashion and a product group elsewhere", () => {
  expect(styleNoun("fashion")).toBe("style");
  expect(styleNoun("fashion", true)).toBe("styles");
  expect(styleNoun("hardware")).toBe("product group");
  expect(styleNoun("pharma", true)).toBe("product groups");
});

it("recognises the Imported items holding product", () => {
  expect(isCatchAll({ external_id: "__imported__" })).toBe(true);
  expect(isCatchAll({ external_id: "style:kora tee" })).toBe(false);
  expect(isCatchAll({ external_id: null })).toBe(false);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd frontend && npx vitest run src/utils/catalog.test.ts`
Expected: FAIL (`Failed to resolve import "@/utils/catalog"`)

- [ ] **Step 3: Write the minimal implementation**

```ts
// frontend/src/utils/catalog.ts
import type { IndustryCode } from "@/types/api";

/** The product SANKET parks imported SKUs under until they are put in a style. */
export const CATCH_ALL_EXTERNAL_ID = "__imported__";

export const isCatchAll = (product: { external_id: string | null }) =>
  product.external_id === CATCH_ALL_EXTERNAL_ID;

/** What a product family is called: a "style" in fashion, a "product group" elsewhere. */
export const styleNoun = (industry: IndustryCode, plural = false) =>
  industry === "fashion" ? (plural ? "styles" : "style") : plural ? "product groups" : "product group";
```

Append to `frontend/src/types/api.ts`:

```ts
// ── Catalog organize (sub-project A) ─────────────────────────────────────────
export interface OrganizeSku {
  id: string;
  sku_code: string;
  color: string | null;
  size: string | null;
  description: string | null;
}
export interface OrganizeSuggestion {
  key: string;
  name: string;
  category: string | null;
  brand: string | null;
  skus: OrganizeSku[];
}
export interface OrganizeSuggestions {
  ungrouped_count: number;
  groups: OrganizeSuggestion[];
  leftovers: OrganizeSku[];
}
export interface OrganizeGroupBody {
  product_id?: string;
  name?: string;
  category?: string;
  brand?: string | null;
  sku_ids: string[];
}
export interface OrganizeResult {
  styles_created: number;
  skus_moved: number;
}
```

In `frontend/src/api/products.ts` extend the type import to `import type { OrganizeGroupBody, OrganizeResult, OrganizeSuggestions, Product } from "@/types/api";` and add to `productsApi` after `deleteAll`:

```ts
  organizeSummary: () =>
    apiClient.get<{ ungrouped_count: number }>("/products/organize/summary").then((r) => r.data),
  organizeSuggestions: () =>
    apiClient.get<OrganizeSuggestions>("/products/organize/suggestions").then((r) => r.data),
  organize: (groups: OrganizeGroupBody[]) =>
    apiClient.post<OrganizeResult>("/products/organize", { groups }).then((r) => r.data),
```

In `frontend/src/api/integrations.ts`, above `export interface ImportTable`, add:

```ts
export interface StylePreview {
  styles: number;
  variants: number;
  ungrouped: number;
  sample: { name: string; variants: number }[];
}
```

and inside `ImportTable` add `style_preview?: StylePreview;`. In the `UploadResult` interface in the same file (it declares `skus_created: number;` at line 106), add `skus_in_styles?: number; skus_ungrouped?: number;` below it.

- [ ] **Step 4: Run the test and typecheck**

Run: `cd frontend && npx vitest run src/utils/catalog.test.ts && npm run typecheck`
Expected: PASS, no type errors

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/utils/catalog.ts frontend/src/utils/catalog.test.ts frontend/src/types/api.ts frontend/src/api/products.ts frontend/src/api/integrations.ts
git commit -m "feat(catalog-ui): organize types, API calls and style wording helper

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/utils/catalog.ts frontend/src/utils/catalog.test.ts frontend/src/types/api.ts frontend/src/api/products.ts frontend/src/api/integrations.ts
```

---

### Task 11: The uploader offers buying fields and shows the style preview

**Files:**
- Modify: `frontend/src/components/integrations/ImportUploader.tsx` (`LEGACY_FIELDS` line 17; table block lines 205-208; result block near line 175)
- Test: `frontend/src/components/integrations/ImportUploader.test.tsx` (append)

**Interfaces:**
- Consumes: `ImportTable.style_preview`, `UploadResult.skus_in_styles/skus_ungrouped` (Task 10); `styleNoun` (Task 10); `useWorkspaceIndustry` from `@/hooks/useWorkspaceIndustry`.

- [ ] **Step 1: Write the failing test** (append; add `vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));` next to the existing `vi.mock` lines at the top)

```tsx
it("previews the styles a catalogue file will create and hides it once the mapping changes", async () => {
  useAuthStore.setState({ role: "admin" });
  api.analyze.mockResolvedValue({
    ...analysis, fields: ["sku", "name", "style", "size", "color", "unit_cost"],
    tables: [{ ...analysis.tables[0], sheet: "Catalog",
      columns: [{ id: "c1", label: "SKU", display_label: "SKU", kind: "text" },
        { id: "c2", label: "Name", display_label: "Name", kind: "text" },
        { id: "c3", label: "Cost", display_label: "Cost", kind: "number" }],
      mapping: { sku: "c1", name: "c2", unit_cost: "c3" },
      style_preview: { styles: 5, variants: 25, ungrouped: 1, sample: [{ name: "Kora Draped Linen Blazer", variants: 6 }] } }],
  });
  const { container } = render(<ImportUploader kind="products" />);
  await userEvent.upload(container.querySelector('input[type="file"]')!, new File(["x"], "catalog.csv", { type: "text/csv" }));
  expect(await screen.findByText("25 variants in 5 styles")).toBeInTheDocument();
  expect(screen.getByText(/1 row without a style or name stays in Imported items/)).toBeInTheDocument();
  expect(screen.getByText("Kora Draped Linen Blazer · 6")).toBeInTheDocument();
  expect(screen.getByLabelText("Catalog: unit_cost")).toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("Catalog: name"), "");
  expect(screen.queryByText("25 variants in 5 styles")).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd frontend && npx vitest run src/components/integrations/ImportUploader.test.tsx -t "previews the styles"`
Expected: FAIL (`Unable to find an element with the text: 25 variants in 5 styles`)

- [ ] **Step 3: Write the minimal implementation**

In `ImportUploader.tsx`:

- imports: `import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";` and `import { styleNoun } from "@/utils/catalog";`
- `LEGACY_FIELDS.products` becomes:

```ts
  products: ["sku", "name", "style", "brand", "category", "description", "gtin", "price", "unit_cost", "lead_time_days", "moq", "safety_stock", "reorder_point", "size", "color", "currency"],
```

- module scope, under `LEGACY_FIELDS`:

```ts
/** Fields the style preview was computed from; changing any of them makes it stale. */
const STYLE_FIELDS = ["style", "name", "size", "color"] as const;
```

- inside the component body, next to the other hooks: `const industry = useWorkspaceIndustry();`
- directly after the `{selected && <>` line and its "Suggest mapping" button, insert:

```tsx
          {kind === "products" && table.style_preview && STYLE_FIELDS.every((f) => (selected.mapping[f] || "") === (table.mapping[f] || "")) && (
            <div role="status" className="space-y-1 rounded-xl border border-line bg-surface p-3 text-xs">
              <p className="font-medium text-content">
                {table.style_preview.variants} variants in {table.style_preview.styles} {styleNoun(industry, table.style_preview.styles !== 1)}
              </p>
              {table.style_preview.ungrouped > 0 && (
                <p className="text-content-muted">
                  {table.style_preview.ungrouped} row{table.style_preview.ungrouped === 1 ? " without a style or name stays" : "s without a style or name stay"} in Imported items. You can group {table.style_preview.ungrouped === 1 ? "it" : "them"} on the Products page.
                </p>
              )}
              {table.style_preview.sample.length > 0 && (
                <details><summary>See {styleNoun(industry, true)}</summary>
                  <ul className="mt-1 max-h-40 overflow-y-auto">{table.style_preview.sample.map((s) => <li key={s.name}>{s.name} · {s.variants}</li>)}</ul>
                </details>
              )}
            </div>
          )}
```

- in the result block, directly after the `source_columns_preserved` paragraph, add:

```tsx
      {kind === "products" && (result.skus_in_styles ?? 0) + (result.skus_ungrouped ?? 0) > 0 && <p>
        {result.skus_in_styles ?? 0} item{result.skus_in_styles === 1 ? "" : "s"} placed in {styleNoun(industry, true)}{result.products_created ? ` (${result.products_created} new)` : ""}.
        {(result.skus_ungrouped ?? 0) > 0 && ` ${result.skus_ungrouped} still in Imported items.`}
      </p>}
```

(`result` is the component's `useState<UploadResult | null>` set after `integrationsApi.upload`. The first table is selected automatically after analysis, line 94, so `selected` is defined for it.)

- [ ] **Step 4: Run the uploader and onboarding tests**

Run: `cd frontend && npx vitest run src/components/integrations/ImportUploader.test.tsx src/pages/onboarding/StepData.test.tsx src/pages/Integrations.test.tsx`
Expected: PASS. If `StepData.test.tsx` or `Integrations.test.tsx` fail on `useWorkspaceIndustry`, add the same `vi.mock` line to them.

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/components/integrations/ImportUploader.tsx frontend/src/components/integrations/ImportUploader.test.tsx
git commit -m "feat(import-ui): buying fields and a style preview before importing a catalogue

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/components/integrations/ImportUploader.tsx frontend/src/components/integrations/ImportUploader.test.tsx
```

(Add `StepData.test.tsx` / `Integrations.test.tsx` to both pathspecs if they changed.)

---

### Task 12: Required fields carry the asterisk the help text promises

**Files:**
- Modify: `frontend/src/components/ui/Input.tsx`
- Modify: `frontend/src/pages/Products.tsx` (Single Product form, lines ~454-470)
- Test: `frontend/src/components/ui/Input.test.tsx` (create), `frontend/src/pages/Products.test.tsx` (append)

**Interfaces:**
- Produces: `Input` prop `requiredMark?: boolean` — renders a visual `*` after the label, outside the `<label>` element (so `getByLabelText("Product Name")` still matches and screen readers rely on `required`).

- [ ] **Step 1: Write the failing tests**

```tsx
// frontend/src/components/ui/Input.test.tsx
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Input } from "@/components/ui/Input";

it("marks a required field visibly without changing its accessible name", () => {
  render(<Input label="Product Name" required requiredMark />);
  expect(screen.getByLabelText("Product Name")).toBeRequired();
  expect(screen.getByText("*")).toHaveAttribute("aria-hidden", "true");
});
```

Append to `frontend/src/pages/Products.test.tsx`:

```tsx
it("marks the Single Product form's required fields with an asterisk", async () => {
  show();
  fireEvent.click(await screen.findByRole("button", { name: "New Product" }));
  expect(screen.getByLabelText("Product Name")).toBeRequired();
  expect(screen.getByLabelText("Category")).toBeRequired();
  expect(screen.getAllByText("*", { selector: "span[aria-hidden='true']" }).length).toBeGreaterThanOrEqual(2);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd frontend && npx vitest run src/components/ui/Input.test.tsx src/pages/Products.test.tsx -t "asterisk|marks a required"`
Expected: FAIL (no `*`; `getByLabelText("Category")` finds no associated control)

- [ ] **Step 3: Write the minimal implementation**

In `Input.tsx` add `requiredMark?: boolean;` to `Props`, destructure `requiredMark` in the component signature, and replace the label block with:

```tsx
        {label && (
          <div className="flex items-baseline gap-0.5">
            <label htmlFor={inputId} className="label">
              {label}
            </label>
            {requiredMark && <span aria-hidden="true" className="text-rose-600 dark:text-rose-400">*</span>}
          </div>
        )}
```

In `Products.tsx` Single Product form:

- `<Input name="name" label="Product Name" required requiredMark placeholder="e.g. My Product" />`
- replace the Category label/select pair with:

```tsx
                <div className="space-y-1">
                  <div className="flex items-baseline gap-0.5">
                    <label htmlFor="create-product-category" className="label">Category</label>
                    <span aria-hidden="true" className="text-rose-600 dark:text-rose-400">*</span>
                  </div>
                  <select
                    id="create-product-category"
                    name="category"
                    required
                    className="input w-full bg-surface dark:bg-surface/50"
                  >
```

(keep the existing `<option>` children and closing tags.)

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/components/ui src/pages/Products.test.tsx src/pages/Login.test.tsx src/pages/AuthPages.test.tsx`
Expected: PASS (other Inputs are unchanged: `requiredMark` defaults off)

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/components/ui/Input.tsx frontend/src/components/ui/Input.test.tsx frontend/src/pages/Products.tsx frontend/src/pages/Products.test.tsx
git commit -m "fix(products): required fields show the promised asterisk

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/components/ui/Input.tsx frontend/src/components/ui/Input.test.tsx frontend/src/pages/Products.tsx frontend/src/pages/Products.test.tsx
```

---

### Task 13: Products page banner for ungrouped items

**Files:**
- Modify: `frontend/src/pages/Products.tsx` (query + banner after `{header}`, line ~303)
- Test: `frontend/src/pages/Products.test.tsx` (append; extend the `api` hoisted mock with `organizeSummary: vi.fn()`, default `api.organizeSummary.mockResolvedValue({ ungrouped_count: 0 })` in `beforeEach`)

**Interfaces:**
- Consumes: `productsApi.organizeSummary` (Task 10), `styleNoun` (Task 10).

- [ ] **Step 1: Write the failing tests**

```tsx
it("invites the owner to organize items that aren't in a style yet", async () => {
  api.organizeSummary.mockResolvedValue({ ungrouped_count: 25 });
  show();
  const banner = await screen.findByRole("region", { name: "Items not in a style" });
  expect(within(banner).getByText("25 items aren't in a style yet. The Buying Sheet needs styles to plan buys.")).toBeInTheDocument();
  expect(within(banner).getByRole("link", { name: "Organize into styles" })).toHaveAttribute("href", "/workspace/products/organize");
  expect(within(banner).getByText("Or re-upload your catalog file. We'll group it for you.")).toBeInTheDocument();
});

it("shows no banner when every item is in a style", async () => {
  show();
  await screen.findByText("Product 0");
  expect(screen.queryByRole("region", { name: "Items not in a style" })).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd frontend && npx vitest run src/pages/Products.test.tsx -t "organize|banner"`
Expected: FAIL (no region)

- [ ] **Step 3: Write the minimal implementation**

In `Products.tsx`: change `import { useNavigate } from "react-router-dom";` to `import { Link, useNavigate } from "react-router-dom";`, add `import { styleNoun } from "@/utils/catalog";`, and next to the other `useQuery` calls:

```tsx
  const { data: organize } = useQuery({
    queryKey: ["products", "organize", "summary"],
    queryFn: productsApi.organizeSummary,
    staleTime: 30_000,
  });
  const ungrouped = organize?.ungrouped_count ?? 0;
```

Right after `{header}` in the main return:

```tsx
      {ungrouped > 0 && (
        <section aria-label={`Items not in a ${styleNoun(industry)}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-content">
              {ungrouped} item{ungrouped === 1 ? " isn't" : "s aren't"} in a {styleNoun(industry)} yet. The Buying Sheet needs {styleNoun(industry, true)} to plan buys.
            </p>
            <p className="mt-0.5 text-xs text-content-muted">Or re-upload your catalog file. We'll group it for you.</p>
          </div>
          <Link to="/workspace/products/organize" className="focus-ring inline-flex items-center rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white">
            Organize into {styleNoun(industry, true)}
          </Link>
        </section>
      )}
```

- [ ] **Step 4: Run the tests**

Run: `cd frontend && npx vitest run src/pages/Products.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/pages/Products.tsx frontend/src/pages/Products.test.tsx
git commit -m "feat(products): banner that leads ungrouped items to Organize

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/pages/Products.tsx frontend/src/pages/Products.test.tsx
```

---

### Task 14: Organize page

**Files:**
- Create: `frontend/src/pages/ProductsOrganize.tsx`, `frontend/src/pages/ProductsOrganize.test.tsx`
- Modify: `frontend/src/App.tsx` (lazy import + route next to `products/:id`, line ~236)

**Interfaces:**
- Consumes: `productsApi.organizeSuggestions`, `productsApi.organize`, `productsApi.listAll` (Task 10 + existing); `styleNoun`, `isCatchAll`.
- Produces: route `/workspace/products/organize` rendering `ProductsOrganizePage`.

- [ ] **Step 1: Write the failing tests**

```tsx
// frontend/src/pages/ProductsOrganize.test.tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ organizeSuggestions: vi.fn(), organize: vi.fn(), listAll: vi.fn() }));
vi.mock("@/api/products", () => ({ productsApi: api }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));
import { ProductsOrganizePage } from "@/pages/ProductsOrganize";

const sku = (id: string, color: string | null, size: string | null) => ({ id, sku_code: id, color, size, description: null });
const suggestions = {
  ungrouped_count: 4,
  groups: [{ key: "kora tee", name: "Kora Tee", category: null, brand: "Atelier Kora", skus: [sku("T-M", "Black", "M"), sku("T-L", "Black", "L")] }],
  leftovers: [sku("LOOSE-1", null, null)],
};
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <MemoryRouter initialEntries={["/workspace/products/organize"]}><Routes>
    <Route path="/workspace/products/organize" element={<ProductsOrganizePage />} />
    <Route path="/workspace/products" element={<p>Products list</p>} />
  </Routes></MemoryRouter></QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  api.organizeSuggestions.mockResolvedValue(suggestions);
  api.listAll.mockResolvedValue([{ id: "p9", name: "Kaftans Edit", external_id: null }, { id: "ca", name: "Imported items", external_id: "__imported__" }]);
  api.organize.mockResolvedValue({ styles_created: 1, skus_moved: 2 });
});

it("needs a category, then creates the style with the ticked items", async () => {
  show();
  const group = await screen.findByRole("group", { name: "Kora Tee" });
  const create = screen.getByRole("button", { name: "Create 1 style" });
  expect(create).toBeDisabled();
  await userEvent.type(within(group).getByLabelText("Category"), "Tops");
  await userEvent.click(within(group).getByRole("checkbox", { name: "T-L" }));
  await userEvent.click(create);
  await waitFor(() => expect(api.organize).toHaveBeenCalledWith([
    { name: "Kora Tee", category: "Tops", brand: "Atelier Kora", sku_ids: ["T-M"] },
  ]));
  expect(await screen.findByText("Products list")).toBeInTheDocument();
});

it("adds a leftover to an existing style, never to Imported items", async () => {
  show();
  const leftover = await screen.findByRole("group", { name: "Not grouped" });
  const picker = within(leftover).getByLabelText("Add LOOSE-1 to");
  expect(within(picker).queryByRole("option", { name: "Imported items" })).not.toBeInTheDocument();
  await userEvent.selectOptions(picker, "product:p9");
  await userEvent.type(within(await screen.findByRole("group", { name: "Kora Tee" })).getByLabelText("Category"), "Tops");
  await userEvent.click(screen.getByRole("button", { name: "Create 1 style" }));
  await waitFor(() => expect(api.organize).toHaveBeenCalledWith([
    { name: "Kora Tee", category: "Tops", brand: "Atelier Kora", sku_ids: ["T-M", "T-L"] },
    { product_id: "p9", sku_ids: ["LOOSE-1"] },
  ]));
});

it("keeps the screen as it was and shows the server's message on failure", async () => {
  api.organize.mockRejectedValue({ response: { data: { detail: "Sku not found" } } });
  show();
  await userEvent.type(within(await screen.findByRole("group", { name: "Kora Tee" })).getByLabelText("Category"), "Tops");
  await userEvent.click(screen.getByRole("button", { name: "Create 1 style" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Sku not found");
  expect(screen.getByRole("group", { name: "Kora Tee" })).toBeInTheDocument();
});

it("says so when every item is already in a style", async () => {
  api.organizeSuggestions.mockResolvedValue({ ungrouped_count: 0, groups: [], leftovers: [] });
  show();
  expect(await screen.findByText("Every item is in a style.")).toBeInTheDocument();
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd frontend && npx vitest run src/pages/ProductsOrganize.test.tsx`
Expected: FAIL (`Failed to resolve import "@/pages/ProductsOrganize"`)

- [ ] **Step 3: Write the minimal implementation**

```tsx
// frontend/src/pages/ProductsOrganize.tsx
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { ArrowLeft, Layers } from "@/components/ui/icons";
import { productsApi } from "@/api/products";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { getErrorMessage } from "@/utils/errors";
import { isCatchAll, styleNoun } from "@/utils/catalog";
import type { OrganizeGroupBody, OrganizeSku } from "@/types/api";

interface Draft { key: string; name: string; category: string; brand: string | null; skus: OrganizeSku[]; ticked: Set<string> }

const variantLabel = (s: OrganizeSku) => [s.color, s.size].filter(Boolean).join(" · ") || s.description || "—";

export const ProductsOrganizePage = () => {
  const industry = useWorkspaceIndustry();
  const noun = styleNoun(industry);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const suggestions = useQuery({ queryKey: ["products", "organize", "suggestions"], queryFn: productsApi.organizeSuggestions });
  const existing = useQuery({ queryKey: ["products", "list", "all"], queryFn: productsApi.listAll });
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!suggestions.data) return;
    setDrafts(suggestions.data.groups.map((g) => ({ key: g.key, name: g.name, category: g.category ?? "", brand: g.brand,
      skus: g.skus, ticked: new Set(g.skus.map((s) => s.id)) })));
  }, [suggestions.data]);

  const leftovers = suggestions.data?.leftovers ?? [];
  const styles = (existing.data ?? []).filter((p) => !isCatchAll(p));
  const update = (key: string, patch: Partial<Draft>) => setDrafts((old) => old.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const body = useMemo<OrganizeGroupBody[]>(() => {
    const extra: Record<string, string[]> = {};
    const intoProducts: Record<string, string[]> = {};
    for (const [skuId, target] of Object.entries(targets)) {
      if (target.startsWith("group:")) (extra[target.slice(6)] ??= []).push(skuId);
      if (target.startsWith("product:")) (intoProducts[target.slice(8)] ??= []).push(skuId);
    }
    const fromDrafts = drafts
      .map((d) => ({ name: d.name.trim(), category: d.category.trim(), brand: d.brand,
        sku_ids: [...d.skus.filter((s) => d.ticked.has(s.id)).map((s) => s.id), ...(extra[d.key] ?? [])] }))
      .filter((g) => g.sku_ids.length > 0);
    return [...fromDrafts, ...Object.entries(intoProducts).map(([product_id, sku_ids]) => ({ product_id, sku_ids }))];
  }, [drafts, targets]);
  const newCount = body.filter((g) => !g.product_id).length;
  const incomplete = body.some((g) => !g.product_id && (!g.name || !g.category));

  const save = useMutation({
    mutationFn: () => productsApi.organize(body),
    onSuccess: (r) => {
      toast.success(`${r.styles_created} ${styleNoun(industry, r.styles_created !== 1)} created, ${r.skus_moved} items organized.`);
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["skus"] });
      navigate("/workspace/products");
    },
    onError: (e) => setError(getErrorMessage(e, "Nothing was changed. Please try again.")),
  });

  const header = (
    <div className="space-y-4">
      <Link to="/workspace/products" className="focus-ring inline-flex items-center gap-2 rounded text-sm font-medium text-content-muted hover:text-content">
        <ArrowLeft size={14} aria-hidden="true" /> Back to Products
      </Link>
      <PageHeader title={`Organize into ${styleNoun(industry, true)}`}
        description={`Each ${noun} is one product with its colours and sizes. Check the groups we found, give each a category, and create them in one go.`} />
    </div>
  );
  if (suggestions.isPending) return <div className="space-y-6">{header}<LoadingState variant="card" label="Finding groups" /></div>;
  if (suggestions.isError) return <div className="space-y-6">{header}<ErrorState title="Suggestions could not be loaded" retryLabel="Retry" onRetry={() => void suggestions.refetch()} /></div>;
  if (suggestions.data.groups.length === 0 && leftovers.length === 0) {
    return <div className="space-y-6">{header}<EmptyState icon={<Layers size={20} aria-hidden="true" />} title={`Every item is in a ${noun}.`} /></div>;
  }

  return (
    <div className="space-y-6">
      {header}
      {drafts.map((d) => (
        <fieldset key={d.key} aria-label={d.name || "Unnamed"} className="space-y-3 rounded-2xl border border-line bg-surface p-4">
          <legend className="sr-only">{d.name || "Unnamed"}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label={`${noun[0].toUpperCase()}${noun.slice(1)} name`} value={d.name} required requiredMark onChange={(e) => update(d.key, { name: e.target.value })} />
            <Input label="Category" value={d.category} required requiredMark placeholder="e.g. Blazers" onChange={(e) => update(d.key, { category: e.target.value })} />
          </div>
          <ul className="grid gap-1 sm:grid-cols-2">
            {d.skus.map((s) => (
              <li key={s.id}>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" aria-label={s.sku_code} checked={d.ticked.has(s.id)} onChange={(e) => {
                    const next = new Set(d.ticked);
                    if (e.target.checked) next.add(s.id); else next.delete(s.id);
                    update(d.key, { ticked: next });
                  }} />
                  <span className="font-mono text-xs">{s.sku_code}</span>
                  <span className="text-content-muted">{variantLabel(s)}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ))}
      {leftovers.length > 0 && (
        <fieldset aria-label="Not grouped" className="space-y-2 rounded-2xl border border-line bg-surface-2 p-4">
          <legend className="sr-only">Not grouped</legend>
          <p className="text-sm text-content-muted">These items have no {noun} or name we could group by. Choose where each one goes, or leave it for later.</p>
          {leftovers.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-mono text-xs">{s.sku_code}</span>
              <select aria-label={`Add ${s.sku_code} to`} className="input max-w-xs" value={targets[s.id] ?? ""}
                onChange={(e) => setTargets((old) => ({ ...old, [s.id]: e.target.value }))}>
                <option value="">Leave for later</option>
                {drafts.map((d) => <option key={d.key} value={`group:${d.key}`}>{d.name}</option>)}
                {styles.map((p) => <option key={p.id} value={`product:${p.id}`}>{p.name}</option>)}
              </select>
            </div>
          ))}
        </fieldset>
      )}
      {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={save.isPending} disabled={body.length === 0 || incomplete} onClick={() => { setError(null); save.mutate(); }}>
          {newCount > 0 ? `Create ${newCount} ${styleNoun(industry, newCount !== 1)}` : "Save"}
        </Button>
        {incomplete && <p className="text-xs text-content-muted">Every new {noun} needs a name and a category.</p>}
      </div>
    </div>
  );
};
```

In `App.tsx` add next to the other lazy pages:

```tsx
const ProductsOrganizePage = lazy(() =>
  import("@/pages/ProductsOrganize").then((m) => ({ default: m.ProductsOrganizePage }))
);
```

and next to the `products/:id` route:

```tsx
            <Route path="products/organize" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><ProductsOrganizePage /></Suspense></ErrorBoundary>} />
```

- [ ] **Step 4: Run the tests and typecheck**

Run: `cd frontend && npx vitest run src/pages/ProductsOrganize.test.tsx && npm run typecheck`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/pages/ProductsOrganize.tsx frontend/src/pages/ProductsOrganize.test.tsx frontend/src/App.tsx
git commit -m "feat(products): Organize screen groups imported items into styles

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/pages/ProductsOrganize.tsx frontend/src/pages/ProductsOrganize.test.tsx frontend/src/App.tsx
```

---

### Task 15: Edit a product and add a variant

**Files:**
- Create: `frontend/src/components/products/ProductEditModal.tsx`, `frontend/src/components/products/AddVariantModal.tsx`
- Modify: `frontend/src/pages/detail/ProductDetail.tsx` (header buttons near line 151; catch-all notice)
- Test: `frontend/src/pages/detail/ProductDetail.test.tsx` (append; extend mocks: `products` gets `update: vi.fn()`, `skus` gets `create: vi.fn()`, add `vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));` and `import { useAuthStore } from "@/stores/auth";`)

**Interfaces:**
- Consumes: `productsApi.update(id, Partial<ProductCreateBody>)`, `skusApi.create(productId, SkuCreateBody)`, `isCatchAll`, `styleNoun`.
- Produces: `ProductEditModal({ product, open, onClose })`, `AddVariantModal({ productId, open, onClose })`.

- [ ] **Step 1: Write the failing tests** (append to `ProductDetail.test.tsx`)

```tsx
it("edits the product's name and category", async () => {
  skus.listAll.mockResolvedValue([]);
  products.update.mockResolvedValue({ ...product, name: "Linen Shirt Classic" });
  show();
  await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
  const dialog = screen.getByRole("dialog", { name: "Edit product" });
  await userEvent.clear(within(dialog).getByLabelText("Name"));
  await userEvent.type(within(dialog).getByLabelText("Name"), "Linen Shirt Classic");
  await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(products.update).toHaveBeenCalledWith("p1", {
    name: "Linen Shirt Classic", category: "Shirts", subcategory: undefined, brand: undefined, status: "active" }));
});

it("adds a variant with colour, size and buying figures", async () => {
  skus.listAll.mockResolvedValue([]);
  skus.create.mockResolvedValue({});
  show();
  await userEvent.click(await screen.findByRole("button", { name: "Add variant" }));
  const dialog = screen.getByRole("dialog", { name: "Add variant" });
  await userEvent.type(within(dialog).getByLabelText("SKU code"), "LS-OLV-M");
  await userEvent.type(within(dialog).getByLabelText("Colour"), "Olive");
  await userEvent.type(within(dialog).getByLabelText("Size"), "M");
  await userEvent.type(within(dialog).getByLabelText("Unit cost"), "850");
  await userEvent.click(within(dialog).getByRole("button", { name: "Add variant" }));
  await waitFor(() => expect(skus.create).toHaveBeenCalledWith("p1", {
    sku_code: "LS-OLV-M", unit_cost: 850, unit_price: undefined, lead_time_days: undefined,
    attributes: { color: "Olive", size: "M" } }));
});

it("offers no editing to viewers or on Imported items", async () => {
  skus.listAll.mockResolvedValue([]);
  useAuthStore.setState({ role: "viewer" });
  show();
  await screen.findByText("Linen shirt");
  expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  useAuthStore.setState({ role: "admin" });
});

it("explains Imported items and links to Organize", async () => {
  skus.listAll.mockResolvedValue([]);
  products.get.mockResolvedValue({ ...product, name: "Imported items", external_id: "__imported__" });
  show();
  expect(await screen.findByText("This holds items that aren't in a style yet.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Organize into styles" })).toHaveAttribute("href", "/workspace/products/organize");
  expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
});
```

(Add `import userEvent from "@testing-library/user-event";` and `waitFor` to the imports.)

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd frontend && npx vitest run src/pages/detail/ProductDetail.test.tsx`
Expected: FAIL (no "Edit" button)

- [ ] **Step 3: Write the minimal implementation**

```tsx
// frontend/src/components/products/ProductEditModal.tsx
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { productsApi } from "@/api/products";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { getErrorMessage } from "@/utils/errors";
import type { Product, ProductStatus } from "@/types/api";

const STATUSES: { value: ProductStatus; label: string }[] = [
  { value: "active", label: "Active" }, { value: "seasonal", label: "Seasonal" }, { value: "clearance", label: "Clearance" },
  { value: "pre_launch", label: "Pre-launch" }, { value: "discontinued", label: "Discontinued" },
];

export function ProductEditModal({ product, open, onClose }: { product: Product; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: product.name, category: product.category, subcategory: product.subcategory ?? "",
    brand: product.brand ?? "", status: product.status });
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => productsApi.update(product.id, { name: form.name.trim(), category: form.category.trim(),
      subcategory: form.subcategory.trim() || undefined, brand: form.brand.trim() || undefined, status: form.status }),
    onSuccess: () => {
      toast.success("Product saved");
      qc.invalidateQueries({ queryKey: ["product", product.id] });
      qc.invalidateQueries({ queryKey: ["products"] });
      onClose();
    },
    onError: (e) => setError(getErrorMessage(e, "Could not save this product")),
  });
  const ready = form.name.trim() && form.category.trim();
  return (
    <Modal open={open} onClose={onClose} title="Edit product" footer={<>
      <Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button loading={save.isPending} disabled={!ready} onClick={() => save.mutate()}>Save</Button>
    </>}>
      <div className="space-y-3">
        <Input label="Name" required requiredMark value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Category" required requiredMark value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
          <Input label="Subcategory" value={form.subcategory} onChange={(e) => setForm({ ...form, subcategory: e.target.value })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Brand" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
          <div>
            <label htmlFor="edit-product-status" className="label">Status</label>
            <select id="edit-product-status" className="input w-full" value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as ProductStatus })}>
              {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      </div>
    </Modal>
  );
}
```

```tsx
// frontend/src/components/products/AddVariantModal.tsx
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { skusApi } from "@/api/skus";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { getErrorMessage } from "@/utils/errors";

const num = (v: string) => (v.trim() === "" ? undefined : Number(v));

export function AddVariantModal({ productId, open, onClose }: { productId: string; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ sku_code: "", color: "", size: "", unit_price: "", unit_cost: "", lead_time_days: "" });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });
  const create = useMutation({
    mutationFn: () => skusApi.create(productId, {
      sku_code: form.sku_code.trim(), unit_cost: num(form.unit_cost), unit_price: num(form.unit_price),
      lead_time_days: num(form.lead_time_days),
      attributes: { ...(form.color.trim() ? { color: form.color.trim() } : {}), ...(form.size.trim() ? { size: form.size.trim() } : {}) },
    }),
    onSuccess: () => {
      toast.success("Variant added");
      qc.invalidateQueries({ queryKey: ["skus"] });
      onClose();
    },
    // The server checks sizes against the industry's size list; its message names the problem.
    onError: (e) => setError(getErrorMessage(e, "Could not add this variant")),
  });
  return (
    <Modal open={open} onClose={onClose} title="Add variant" footer={<>
      <Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button loading={create.isPending} disabled={!form.sku_code.trim()} onClick={() => create.mutate()}>Add variant</Button>
    </>}>
      <div className="space-y-3">
        <Input label="SKU code" required requiredMark value={form.sku_code} onChange={set("sku_code")} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Colour" value={form.color} onChange={set("color")} />
          <Input label="Size" value={form.size} onChange={set("size")} />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Input label="Selling price" type="number" min={0} value={form.unit_price} onChange={set("unit_price")} />
          <Input label="Unit cost" type="number" min={0} value={form.unit_cost} onChange={set("unit_cost")} />
          <Input label="Lead time (days)" type="number" min={0} value={form.lead_time_days} onChange={set("lead_time_days")} />
        </div>
        {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      </div>
    </Modal>
  );
}
```

In `ProductDetail.tsx`:

- imports: `import { useAuthStore } from "@/stores/auth";`, `import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";`, `import { isCatchAll, styleNoun } from "@/utils/catalog";`, `import { ProductEditModal } from "@/components/products/ProductEditModal";`, `import { AddVariantModal } from "@/components/products/AddVariantModal";`
- in the component body, before the early returns: `const readOnly = useAuthStore((s) => s.role === "viewer");`, `const industry = useWorkspaceIndustry();`, `const [editing, setEditing] = useState(false);`, `const [adding, setAdding] = useState(false);`
- after the early returns: `const holding = isCatchAll(product);`
- in the top-right button group (before the Delete button):

```tsx
          {!readOnly && !holding && <>
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>Edit</Button>
            <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>Add variant</Button>
          </>}
```

- right after that button row's closing `</div>`:

```tsx
      {holding && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          <p>This holds items that aren't in a {styleNoun(industry)} yet.</p>
          <Link to="/workspace/products/organize" className="focus-ring rounded font-medium text-accent underline">Organize into {styleNoun(industry, true)}</Link>
        </div>
      )}
      {editing && <ProductEditModal product={product} open onClose={() => setEditing(false)} />}
      {adding && <AddVariantModal productId={product.id} open onClose={() => setAdding(false)} />}
```

- [ ] **Step 4: Run the tests and typecheck**

Run: `cd frontend && npx vitest run src/pages/detail/ProductDetail.test.tsx && npm run typecheck`
Expected: PASS. (`Modal` renders `role="dialog"` with `aria-labelledby` pointing at its title, so the dialog's accessible name is the title.)

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/components/products/ProductEditModal.tsx frontend/src/components/products/AddVariantModal.tsx frontend/src/pages/detail/ProductDetail.tsx frontend/src/pages/detail/ProductDetail.test.tsx
git commit -m "feat(products): edit a product and add a variant from its page

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/components/products/ProductEditModal.tsx frontend/src/components/products/AddVariantModal.tsx frontend/src/pages/detail/ProductDetail.tsx frontend/src/pages/detail/ProductDetail.test.tsx
```

---

### Task 16: SKU buying details and Change style

**Files:**
- Create: `frontend/src/components/products/SkuBuyingDetails.tsx`, `frontend/src/components/products/StylePickerModal.tsx`
- Modify: `frontend/src/pages/detail/SkuDetail.tsx` (parent style link in header; Buying details section after "Key figures")
- Test: `frontend/src/pages/detail/SkuDetail.test.tsx` (append; add `const products = vi.hoisted(() => ({ get: vi.fn(), listAll: vi.fn(), organize: vi.fn() }));` + `vi.mock("@/api/products", () => ({ productsApi: products }));` at the top, and in `beforeEach`: `products.get.mockResolvedValue({ id: "p", name: "Kora Tee", external_id: "style:kora tee" }); products.listAll.mockResolvedValue([{ id: "p", name: "Kora Tee", external_id: "style:kora tee" }, { id: "p2", name: "Kora Tee Classic", external_id: null }, { id: "ca", name: "Imported items", external_id: "__imported__" }]);`)

**Interfaces:**
- Consumes: `skusApi.update`, `productsApi.get/listAll/organize`, `isCatchAll`, `styleNoun`.
- Produces: `SkuBuyingDetails({ sku, readOnly })`; `StylePickerModal({ skuId, currentProductId, open, onClose })`.

- [ ] **Step 1: Write the failing tests** (append)

```tsx
it("edits buying details with plain explanations and keeps other attributes server-side", async () => {
  skus.update.mockResolvedValue(sku);
  show();
  await userEvent.click(await screen.findByRole("button", { name: "Edit buying details" }));
  expect(screen.getByText("Days from placing an order to stock arriving.")).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Lead time (days)"), "21");
  await userEvent.clear(screen.getByLabelText("MOQ"));
  await userEvent.type(screen.getByLabelText("MOQ"), "6");
  await userEvent.type(screen.getByLabelText("Colour"), "Olive");
  await userEvent.click(screen.getByRole("button", { name: "Save buying details" }));
  await waitFor(() => expect(skus.update).toHaveBeenCalledWith("s1", {
    unit_cost: 40, unit_price: 100, lead_time_days: 21, moq: 6, safety_stock: 10, reorder_point: 12,
    description: "Tee", attributes: { color: "Olive", size: null } }));
});

it("shows the parent style and moves the SKU to another one", async () => {
  products.organize.mockResolvedValue({ styles_created: 0, skus_moved: 1 });
  show();
  expect(await screen.findByRole("link", { name: "Kora Tee" })).toHaveAttribute("href", "/workspace/products/p");
  await userEvent.click(screen.getByRole("button", { name: "Change…" }));
  const dialog = screen.getByRole("dialog");
  await userEvent.click(within(dialog).getByRole("combobox", { name: "Style" }));
  expect(screen.queryByRole("option", { name: "Imported items" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("option", { name: "Kora Tee Classic" }));
  await userEvent.click(within(dialog).getByRole("button", { name: "Move" }));
  await waitFor(() => expect(products.organize).toHaveBeenCalledWith([{ product_id: "p2", sku_ids: ["s1"] }]));
});
```

(Add `userEvent` and `waitFor` imports. `SearchableSelect`'s trigger is a `role="combobox"` button labelled by its `label`.)

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd frontend && npx vitest run src/pages/detail/SkuDetail.test.tsx`
Expected: the two new tests FAIL; the three existing tests still PASS.

- [ ] **Step 3: Write the minimal implementation**

```tsx
// frontend/src/components/products/SkuBuyingDetails.tsx
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { skusApi } from "@/api/skus";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Section } from "@/components/ui/Section";
import { getErrorMessage } from "@/utils/errors";
import type { Sku } from "@/types/api";

const FIELDS = [
  { key: "unit_cost", label: "Unit cost", hint: "What you pay for one piece." },
  { key: "unit_price", label: "Selling price", hint: "What a customer pays for one piece." },
  { key: "lead_time_days", label: "Lead time (days)", hint: "Days from placing an order to stock arriving." },
  { key: "moq", label: "MOQ", hint: "The smallest order your supplier accepts." },
  { key: "safety_stock", label: "Safety stock", hint: "Pieces kept aside so you don't run out while waiting for stock." },
  { key: "reorder_point", label: "Reorder point", hint: "When stock falls to this, it's time to order." },
] as const;
type NumKey = (typeof FIELDS)[number]["key"];
const text = (v: unknown) => (v == null ? "" : String(v));
const num = (v: string) => (v.trim() === "" ? undefined : Number(v));

export function SkuBuyingDetails({ sku, readOnly }: { sku: Sku; readOnly: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const initial = () => ({
    ...Object.fromEntries(FIELDS.map((f) => [f.key, text(sku[f.key])])) as Record<NumKey, string>,
    color: text(sku.attributes.color), size: text(sku.attributes.size), description: sku.description ?? "",
  });
  const [form, setForm] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => skusApi.update(sku.id, {
      unit_cost: num(form.unit_cost), unit_price: num(form.unit_price), lead_time_days: num(form.lead_time_days),
      moq: num(form.moq), safety_stock: num(form.safety_stock), reorder_point: num(form.reorder_point),
      description: form.description.trim() || undefined,
      // Merged server-side: other stored attributes survive; null clears.
      attributes: { color: form.color.trim() || null, size: form.size.trim() || null },
    }),
    onSuccess: () => {
      toast.success("Buying details saved");
      qc.invalidateQueries({ queryKey: ["sku", sku.id] });
      qc.invalidateQueries({ queryKey: ["skus"] });
      setEditing(false);
    },
    onError: (e) => setError(getErrorMessage(e, "Could not save buying details")),
  });

  return (
    <Section title="Buying details" description="Leave a number blank to keep the value already saved."
      actions={!readOnly && !editing && <Button size="sm" variant="secondary" onClick={() => { setForm(initial()); setEditing(true); }}>Edit buying details</Button>}>
      {editing ? (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setError(null); save.mutate(); }}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS.map((f) => (
              <Input key={f.key} label={f.label} hint={f.hint} type="number" min={f.key === "moq" ? 1 : 0}
                value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
            ))}
            <Input label="Colour" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
            <Input label="Size" value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} />
            <Input label="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" loading={save.isPending}>Save buying details</Button>
            <Button type="button" variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <p className="text-sm text-content-muted">Cost, price, lead time and order rules used for buy plans.</p>
      )}
    </Section>
  );
}
```

`Input` renders `hint` as text when there is no error (already supported).

```tsx
// frontend/src/components/products/StylePickerModal.tsx
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { productsApi } from "@/api/products";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { getErrorMessage } from "@/utils/errors";
import { isCatchAll, styleNoun } from "@/utils/catalog";

export function StylePickerModal({ skuId, currentProductId, open, onClose }: {
  skuId: string; currentProductId: string; open: boolean; onClose: () => void;
}) {
  const industry = useWorkspaceIndustry();
  const noun = styleNoun(industry);
  const qc = useQueryClient();
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const products = useQuery({ queryKey: ["products", "list", "all"], queryFn: productsApi.listAll, enabled: open });
  const options = (products.data ?? [])
    .filter((p) => !isCatchAll(p) && p.id !== currentProductId)
    .map((p) => ({ value: p.id, label: p.name }));
  const move = useMutation({
    mutationFn: () => productsApi.organize([{ product_id: target, sku_ids: [skuId] }]),
    onSuccess: () => {
      toast.success(`Moved to another ${noun}`);
      qc.invalidateQueries({ queryKey: ["sku", skuId] });
      qc.invalidateQueries({ queryKey: ["skus"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      onClose();
    },
    onError: (e) => setError(getErrorMessage(e, "Could not move this item")),
  });
  return (
    <Modal open={open} onClose={onClose} title={`Change ${noun}`} footer={<>
      <Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button disabled={!target} loading={move.isPending} onClick={() => move.mutate()}>Move</Button>
    </>}>
      <SearchableSelect label={`${noun[0].toUpperCase()}${noun.slice(1)}`} value={target} options={options}
        onChange={setTarget} loading={products.isPending} />
      {error && <p role="alert" className="mt-2 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
    </Modal>
  );
}
```

In `SkuDetail.tsx`:

- imports: `import { productsApi } from "@/api/products";`, `import { useAuthStore } from "@/stores/auth";`, `import { styleNoun } from "@/utils/catalog";`, `import { SkuBuyingDetails } from "@/components/products/SkuBuyingDetails";`, `import { StylePickerModal } from "@/components/products/StylePickerModal";`
- hooks (before early returns): `const readOnly = useAuthStore((s) => s.role === "viewer");`, `const [changingStyle, setChangingStyle] = useState(false);`, and

```tsx
  const parent = useQuery({
    queryKey: ["product", sku?.product_id],
    queryFn: () => productsApi.get(sku!.product_id),
    enabled: !!sku?.product_id,
  });
```

- in the header `<dl>`, before "Created":

```tsx
            <div>
              <dt className="inline capitalize">{styleNoun(industry)} </dt>
              <dd className="inline">
                {parent.data ? <Link to={`/workspace/products/${parent.data.id}`} className="text-accent underline">{parent.data.name}</Link> : "—"}
                {!readOnly && <button type="button" className="ml-2 text-accent underline" onClick={() => setChangingStyle(true)}>Change…</button>}
              </dd>
            </div>
```

- after the "Key figures" `</Section>`:

```tsx
      <SkuBuyingDetails sku={sku} readOnly={readOnly} />
      {changingStyle && <StylePickerModal skuId={sku.id} currentProductId={sku.product_id} open onClose={() => setChangingStyle(false)} />}
```

- [ ] **Step 4: Run the tests and typecheck**

Run: `cd frontend && npx vitest run src/pages/detail/SkuDetail.test.tsx && npm run typecheck`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/components/products/SkuBuyingDetails.tsx frontend/src/components/products/StylePickerModal.tsx frontend/src/pages/detail/SkuDetail.tsx frontend/src/pages/detail/SkuDetail.test.tsx
git commit -m "feat(skus): edit buying details and change a SKU's style

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/components/products/SkuBuyingDetails.tsx frontend/src/components/products/StylePickerModal.tsx frontend/src/pages/detail/SkuDetail.tsx frontend/src/pages/detail/SkuDetail.test.tsx
```

---

### Task 17: Buying Sheet links to Organize

**Files:**
- Modify: `frontend/src/pages/BuyingSheet.tsx:166-167`
- Test: `frontend/src/pages/BuyingSheet.test.tsx:136-143`

- [ ] **Step 1: Change the existing expectation to the new behaviour (failing)**

Replace the last line of the `it.each(['no_forecast', 'no_sales', 'no_styles'] ...)` test with:

```tsx
  const links: Record<typeof state, [string, string]> = {
    no_forecast: ['/workspace/forecasts', 'Go to Forecasts'],
    no_sales: ['/workspace/integrations', 'Go to Integrations'],
    no_styles: ['/workspace/products/organize', 'Organize items'],
  };
  expect(screen.getByRole('link', { name: links[state][1] })).toHaveAttribute('href', links[state][0]);
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd frontend && npx vitest run src/pages/BuyingSheet.test.tsx -t "reason without grid"`
Expected: FAIL for `no_styles`

- [ ] **Step 3: Write the minimal implementation**

Replace the `action={<Link ...>}` expression with:

```tsx
      action={(() => {
        const [to, label] = sheet.state === 'no_forecast' ? ['/workspace/forecasts', 'Go to Forecasts']
          : sheet.state === 'no_styles' ? ['/workspace/products/organize', 'Organize items']
          : ['/workspace/integrations', 'Go to Integrations'];
        return <Link className="focus-ring rounded text-sm text-accent underline" to={to}>{label}</Link>;
      })()} /> : <>
```

(keep whatever followed `/>` on the original line.)

- [ ] **Step 4: Run the Buying Sheet tests**

Run: `cd frontend && npx vitest run src/pages/BuyingSheet.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/pages/BuyingSheet.tsx frontend/src/pages/BuyingSheet.test.tsx
git commit -m "fix(buying-sheet): missing styles link straight to Organize

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/pages/BuyingSheet.tsx frontend/src/pages/BuyingSheet.test.tsx
```

---

### Task 18: Full checks

**Files:** none changed unless a check fails (then fix in the task that owns the code, re-run, and commit with that task's paths).

- [ ] **Step 1: Frontend**

Run: `cd frontend && npm run typecheck && npm run lint && npm test`
Expected: typecheck clean; lint no errors (warnings no higher than the baseline recorded before Task 1); Vitest all passing except tests already failing at baseline.

- [ ] **Step 2: Backend**

Run: `cd backend && uv run pytest -q -p no:cacheprovider`
Expected: all passing except tests already failing at baseline. Report the exact counts against the baseline.

- [ ] **Step 3: Review the diff**

Run: `git diff upgrade/2026-11-18-models --stat` and read every changed file once. Check: no `lucide-react`/`react-iconly` imports outside `icons.tsx`; no superuser DB use; every new query filters `tenant_id`.

---

### Task 19: Live QA as Atelier Kora

**Files:**
- Create: `docs/audit/2026-11-28-fashion-catalog/fixtures/atelier-kora-catalog.csv` (25 SKUs, 5 styles, with `Style Code`, `Product Name`, `Colour`, `Size`, `Category`, `Selling Price`, `Unit Cost`, `Lead Time (days)`, `MOQ`), `.../atelier-kora-catalog-no-style.csv` (same rows without the style column), and screenshots under `docs/audit/2026-11-28-fashion-catalog/`.
- Create: `docs/audit/2026-11-28-fashion-catalog/README.md` — what was checked, what it showed, and anything that failed.

Fixture files are labelled "Synthetic QA fixture — not client data" on their first line comment in the README; they are never loaded by the app.

- [ ] **Step 1: Start the stack from this worktree**

Stop any running dev stack first (`scripts/stop-dev.bat` in the main checkout), check ports 5173/8001/8010 are free (`netstat -ano | findstr :8010`), copy `backend/.env` and `backend/ml/.env` from the main checkout into the worktree (gitignored; never commit them), then start it with `preview_start` using the worktree's `.claude/launch.json` entry for the dev stack.

- [ ] **Step 2: Walk the catalog flow in the in-app browser**

1. Sign in to a fresh fashion workspace (create it with the existing local provisioning script used for test accounts; never a real client workspace).
2. Integrations → CSV upload → products → upload `atelier-kora-catalog.csv`. Confirm the preview reads "25 variants in 5 styles". Import.
3. Products shows 5 styles and no "Imported items"; open one style and one SKU; edit a lead time; add a variant.
4. Upload sales and stock, run a forecast, then open Buying Sheet: it is ready.
5. Check style names on Forecasts, Hybrid forecasts, Sales Analytics and Dashboard Best Sellers.
6. Check Data Quality, Decisions (capital committed), ROI and Financial Impact now show money figures.
7. In a second workspace import `atelier-kora-catalog-no-style.csv` after first importing SKU codes only; confirm the banner, run Organize, confirm Buying Sheet no longer says items aren't grouped.

- [ ] **Step 3: Record and commit the evidence**

Save screenshots of steps 2.2, 2.3, 2.4, 2.5 and 2.7 and write the README with what each showed. Commit:

```bash
git add -- docs/audit/2026-11-28-fashion-catalog
git commit -m "docs(audit): live QA of fashion catalog styles, costs and editing

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- docs/audit/2026-11-28-fashion-catalog
```

---

## Spec coverage check

| Spec section | Task |
|---|---|
| 1. Style column, rule, stripping, find-or-create, placement, idempotency, warnings | 1, 3, 4 |
| 1. Results counts | 4 (backend), 11 (UI) |
| 1. Preview before saving | 5 (backend), 11 (UI) |
| 1. Every industry, "Style" vs "Product group" | 10 (`styleNoun`), 11, 13, 14 |
| 2. Cost and buying fields, cost fix, layout/planner fields | 2, 4 |
| 3. Banner, Organize screen, suggestions/apply endpoints, catch-all hidden, Buying Sheet text + link | 6, 7, 9, 13, 14, 17 |
| 4. Product edit, Add variant, catch-all notice, SKU buying details, merged attributes, Change style, viewer, asterisk | 8, 12, 15, 16 |
| 5. Names everywhere | 4 (top-products test), 19 |
| 6. Money pages light up | 19 |
| Security and tenancy | 3, 6, 7 (cross-tenant tests), 18 |
