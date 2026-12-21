# Data Intake Agent, Plan 2: Understanding

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Work out what each column means from its name and its contents, keep the columns that stay uncertain as open questions, and stop personal details being stored.

**Architecture:** A new pure module, `column_profiler.py`, reads column values and runs the maths check. `import_plan.understand()` combines names, contents and maths into an `Understanding`: what is sure, what is pending, and which columns are personal. AI suggestions merge into it through `apply_suggestion`, and travel in the signed token so preview needs no new AI call.

**Tech Stack:** Python 3.11+, pytest, React, TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-02-data-intake-agent-design.md`

**Depends on:** Plan 1, including `_apply(table, decision, rules_identity, known)` and `_evaluate(table, decision, rules_identity, known)`.

## Global Constraints

- Work on branch `feature/data-intake-agent`. Nothing is pushed or merged.
- Commit by explicit path: `git add <paths>` then `git commit -m "..." -- <paths>`. End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Backend tests need Docker Desktop running. Run them from `backend/` with `uv run pytest`. Frontend commands run from `frontend/`.
- **Number-column rule:** `quantity, available, reserved, inbound, price, revenue, cogs, discount, returns, timestamp, unit_cost, lead_time_days, moq, safety_stock, reorder_point` are never auto-applied from contents or AI alone. They need a strong name match, a saved answer, a passing maths check, or the user's answer.
- What the AI receives does not widen. Personal columns are removed from both `columns` and `rows` before any AI call.
- The shared `_ALIASES` map in `file_import.py` does not change. New names go in the planner's `_EXTRA`.
- `column_profiler.py` stays pure: no database, no network.
- Client data files are never committed. The sample files use made-up data.

---

### Task 1: Store cost and lead time from imports

**Files:**
- Modify: `backend/app/services/integrations/file_import.py`
- Modify: `backend/app/services/integrations/import_plan.py`
- Modify: `backend/app/services/llm/import_plan_task.py`
- Modify: `frontend/src/components/integrations/SmartImport.tsx`
- Test: `backend/tests/test_smart_import.py`, `backend/tests/test_import_plan.py`

**Interfaces:**
- Produces: `map_product_row` returns `unit_cost`, `lead_time_days`, `moq`, `safety_stock`, `reorder_point`. `DESTINATION_FIELDS["products"]` includes them.

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/test_import_plan.py`:

```python
def test_cost_price_maps_to_unit_cost_not_selling_price():
    m = p.rules_mapping(STOCK)
    assert (m["unit_cost"], m["price"]) == ("c8", "c9")


def test_safety_stock_and_reorder_point_stay_separate():
    m = p.rules_mapping(cols("SKU", "Safety Stock", "Reorder Point", "Lead Time", "MOQ"))
    assert (m["safety_stock"], m["reorder_point"], m["lead_time_days"], m["moq"]) == ("c2", "c3", "c4", "c5")
```

Append to `backend/tests/test_smart_import.py`:

```python
CATALOGUE = (b"SKU,Brand,Cost Price,Retail Price,Lead Time,MOQ,Safety Stock,Reorder Point\n"
             b"A-1,Acme,120.50,299,21,50,10,25\n")
NO_COST = b"SKU,Brand,Retail Price\nA-1,Acme,349\n"


async def test_cost_and_lead_time_reach_the_sku_and_survive_a_later_file(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    ctx = await seed(app_role_db)
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("items.csv", CATALOGUE)]))["files"][0]
    await confirm_plan(app_role_db, ctx, SECRET, "items.csv", CATALOGUE, plan["plan_token"], plan["decision"])
    later = (await plan_files(app_role_db, None, ctx, SECRET, [("prices.csv", NO_COST)]))["files"][0]
    await confirm_plan(app_role_db, ctx, SECRET, "prices.csv", NO_COST, later["plan_token"], later["decision"])
    row = "SELECT {} FROM skus WHERE tenant_id=:t AND sku_code='A-1'"
    assert await scalar(app_role_db, ctx, row.format("unit_cost")) == Decimal("120.5")
    assert await scalar(app_role_db, ctx, row.format("unit_price")) == 349
    assert await scalar(app_role_db, ctx, row.format("lead_time_days")) == 21
    assert await scalar(app_role_db, ctx, row.format("moq")) == 50
    assert await scalar(app_role_db, ctx, row.format("safety_stock")) == 10
    assert await scalar(app_role_db, ctx, row.format("reorder_point")) == 25
```

Add `from decimal import Decimal` to the top of the test file.

- [ ] **Step 2: Run them and watch them fail**

Run: `uv run pytest tests/test_import_plan.py tests/test_smart_import.py -k "cost or safety" -q`
Expected: FAIL with `KeyError: 'unit_cost'`.

- [ ] **Step 3: Read the new fields in `map_product_row`**

In `backend/app/services/integrations/file_import.py`, add above `map_sales_row`:

```python
def _whole_field(row: dict, hmap: dict, field: str, sku: str) -> int | None:
    value = _decimal_field(row, hmap, field, sku)
    if value is None:
        return None
    if value < 0 or value != value.to_integral_value():
        raise RowError(f"{field.replace('_', ' ')} for SKU {sku} must be a whole number, zero or more")
    return int(value)
```

Add to the dict `map_product_row` returns, after `unit_price`:

```python
        "unit_cost": _decimal_field(row, hmap, "unit_cost", sku),
        "lead_time_days": _whole_field(row, hmap, "lead_time_days", sku),
        "moq": _whole_field(row, hmap, "moq", sku),
        "safety_stock": _whole_field(row, hmap, "safety_stock", sku),
        "reorder_point": _whole_field(row, hmap, "reorder_point", sku),
```

- [ ] **Step 4: Write them without clearing known values**

In `import_rows`, above `insert = pg_insert(Sku)`:

```python
                catalogue = {k: m[k] for k in ("unit_cost", "lead_time_days", "moq", "safety_stock", "reorder_point")
                             if m[k] is not None}
```

Add `**catalogue,` to `.values(...)`, and add this to the `set_` dict:

```python
                            **{k: getattr(insert.excluded, k) for k in catalogue},
```

`moq`, `safety_stock` and `reorder_point` are NOT NULL with defaults, so they must be left out of the insert when the file does not supply them.

- [ ] **Step 5: Teach the planner the fields and names**

In `backend/app/services/integrations/import_plan.py`, extend the `products` entry of `DESTINATION_FIELDS`:

```python
    "products": ("sku", "name", "brand", "category", "description", "gtin", "price", "size", "color", "currency",
                 "unit_cost", "lead_time_days", "moq", "safety_stock", "reorder_point"),
```

Add these entries to `_EXTRA`:

```python
    "unit_cost": {"cost", "costprice", "unitcost", "purchaseprice", "purchaserate", "buyprice", "buyingprice",
                  "landedcost", "costrate"},
    "lead_time_days": {"leadtime", "leadtimedays", "leaddays", "supplierleadtime"},
    "moq": {"moq", "minorderqty", "minimumorderqty", "minimumorderquantity"},
    "safety_stock": {"safetystock", "safetylevel", "minstock", "minimumstock"},
    "reorder_point": {"reorderpoint", "reorderlevel", "rop"},
```

The shared map folds safety stock into `reorder_point`, so skip that field from it. Replace the `mapping = {...}` line in `rules_mapping`:

```python
    mapping = {f: by_label[label] for f, label in _build_header_map(list(by_label)).items()
               if f in PLAN_FIELDS and f != "reorder_point"}
```

- [ ] **Step 6: Allow the fields in the AI vocabulary**

In `backend/app/services/llm/import_plan_task.py`, add the five names to the `PlanField` literal:

```python
    "size", "color", "currency", "style", "cogs", "unit_cost", "lead_time_days", "moq",
    "safety_stock", "reorder_point",
```

Add this line to `PLAN_SYSTEM`, after the `style is a style/design number` line:

```python
unit_cost is cost per piece. lead_time_days is supplier lead time. moq is minimum order quantity.
```

- [ ] **Step 7: Mirror the fields in the frontend**

In `frontend/src/components/integrations/SmartImport.tsx`, extend `FIELDS.products`:

```tsx
  products: ["sku", "name", "brand", "category", "description", "gtin", "price", "size", "color", "currency",
    "unit_cost", "lead_time_days", "moq", "safety_stock", "reorder_point"],
```

- [ ] **Step 8: Run the tests**

Run: `uv run pytest tests/test_import_plan.py tests/test_smart_import.py tests/test_smart_import_api.py tests/llm/test_import_plan_task.py tests/test_import_confirmation.py -q`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add backend/app/services/integrations/file_import.py backend/app/services/integrations/import_plan.py backend/app/services/llm/import_plan_task.py frontend/src/components/integrations/SmartImport.tsx backend/tests/test_import_plan.py backend/tests/test_smart_import.py
git commit -m "feat(import): store cost, lead time and stock policy from imports

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/file_import.py backend/app/services/integrations/import_plan.py backend/app/services/llm/import_plan_task.py frontend/src/components/integrations/SmartImport.tsx backend/tests/test_import_plan.py backend/tests/test_smart_import.py
```

---

### Task 2: Stop guessing selling price, and learn more names

**Files:**
- Modify: `backend/app/services/integrations/import_plan.py`
- Test: `backend/tests/test_import_plan.py`

**Interfaces:**
- Produces: `rules_mapping` leaves `amount`, `rate` and every cost name out of `price`, and no longer guesses `timestamp` from a date-typed column. `NUMBER_FIELDS: frozenset[str]`, `AMBIGUOUS_MONEY: dict[str, tuple[str, str]]`.

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/test_import_plan.py`:

```python
import pytest


@pytest.mark.parametrize("labels", [("SKU", "Qty", "Amount"), ("SKU", "Qty", "Rate", "Amount"), ("SKU", "Qty", "Cost")])
def test_ambiguous_money_columns_are_not_assumed_to_be_selling_price(labels):
    assert "price" not in p.rules_mapping(cols(*labels))


def test_an_unnamed_date_column_is_not_assumed_to_be_the_sale_date():
    m = p.rules_mapping(cols("SKU", "Qty", "Posted", kinds=["text", "integer", "date"]))
    assert "timestamp" not in m


@pytest.mark.parametrize(("label", "field"), [
    ("Pcs Sold", "quantity"), ("Sold Qty", "quantity"), ("Bill Qty", "quantity"), ("Net Qty", "quantity"),
    ("Lineitem quantity", "quantity"), ("Bill Date", "timestamp"), ("Voucher Date", "timestamp"),
    ("Txn Date", "timestamp"), ("Item No", "sku"), ("Article", "sku"), ("Article No", "sku"),
    ("Model No", "sku"), ("Lineitem sku", "sku"), ("Stock Qty", "available"), ("SOH", "available"),
    ("Bal Qty", "available"), ("Godown", "warehouse"), ("Showroom", "warehouse"), ("Shop", "warehouse"),
    ("Sold Price", "price"), ("Lineitem price", "price"), ("Net Amount", "revenue"), ("Bill Amount", "revenue"),
    ("Sales Amount", "revenue"), ("Lineitem name", "name"), ("Voucher No", "order_id"), ("Bill No", "order_id"),
])
def test_common_export_names_are_recognised(label, field):
    assert p.rules_mapping(cols(label))[field] == "c1"
```

- [ ] **Step 2: Run them and watch them fail**

Run: `uv run pytest tests/test_import_plan.py -q`
Expected: FAIL. Selling price is still assumed, and several names are not recognised.

- [ ] **Step 3: Add the names and the constants**

In `backend/app/services/integrations/import_plan.py`, add above `_EXTRA`:

```python
#: Fields that drive the numbers. Contents or AI alone never fill these; they need
#: a strong name, a saved answer, a passing maths check, or the user's answer.
NUMBER_FIELDS = frozenset({"quantity", "available", "reserved", "inbound", "price", "revenue", "cogs", "discount",
                           "returns", "timestamp", "unit_cost", "lead_time_days", "moq", "safety_stock",
                           "reorder_point"})
#: Names that could be a unit price or a row total, best guess first.
AMBIGUOUS_MONEY = {"rate": ("price", "revenue"), "amount": ("revenue", "price")}
#: Shared aliases for ``price`` that this planner does not trust as a selling price.
_NOT_SELLING_PRICE = {"amount", "rate", "cost", "costprice", "unitcost"}
```

Replace these entries of `_EXTRA`:

```python
    "sku": {"stockno", "stockcode", "barcodeno", "itemno", "itemnumber", "article", "articleno", "articlecode",
            "modelno", "partno", "partnumber", "productno", "productid", "skuno", "lineitemsku"},
    "available": {"closingbalqty", "closingqty", "closingstock", "balanceqty", "balqty", "stockqty", "soh",
                  "qtyonhand", "currentqty"},
    "warehouse": {"companyname", "storename", "branch", "outlet", "store", "godown", "showroom", "shop",
                  "shopname", "branchname"},
    "revenue": {"netsalesvalue", "netsales", "netamount", "billamount", "salesamount", "invoiceamount", "salesvalue"},
```

Add these entries:

```python
    "quantity": {"pcssold", "soldqty", "billqty", "netqty", "lineitemquantity", "salequantity"},
    "timestamp": {"billdate", "voucherdate", "txndate", "invdate", "vchdate", "postingdate"},
    "name": {"lineitemname"},
    "order_id": {"voucherno", "vouchernumber", "billno", "billnumber", "invoiceno", "invno", "vchno"},
```

Bill and voucher numbers look like item codes, so naming them here keeps them from raising a question about the item column.

Extend `_RETAIL`:

```python
_RETAIL = ("retailprice", "mrp", "sellingprice", "saleprice", "soldprice", "price", "unitprice", "lineitemprice")
```

- [ ] **Step 4: Change `rules_mapping`**

Replace the body of `rules_mapping`:

```python
def rules_mapping(columns) -> dict[str, str]:
    """field → column id from header names alone."""
    by_label: dict[str, str] = {}
    for column in columns:
        by_label.setdefault(column.label, column.id)
    mapping = {f: by_label[label] for f, label in _build_header_map(list(by_label)).items()
               if f in PLAN_FIELDS and f != "reorder_point"}
    norms = {column.id: _norm(column.label) for column in columns}
    if norms.get(mapping.get("price")) in _NOT_SELLING_PRICE:
        del mapping["price"]
    retail = next((cid for name in _RETAIL for cid, n in norms.items() if n == name), None)
    if retail:
        mapping["price"] = retail
    for field, aliases in _EXTRA.items():
        if field in mapping:
            continue
        used = set(mapping.values())
        match = next((cid for cid, n in norms.items() if n in aliases and cid not in used), None)
        if match:
            mapping[field] = match
    return mapping
```

- [ ] **Step 5: Run the tests**

Run: `uv run pytest tests/test_import_plan.py tests/test_smart_import.py tests/test_smart_import_api.py -q`
Expected: PASS, with the stock file still grouping `S49159WL58646` pieces into `SUKANYA-49159-WHITE-L`.

- [ ] **Step 6: Commit**

```bash
git add backend/app/services/integrations/import_plan.py backend/tests/test_import_plan.py
git commit -m "fix(import): stop treating amount, rate and cost as selling price

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/import_plan.py backend/tests/test_import_plan.py
```

---

### Task 3: Read what a column contains

**Files:**
- Create: `backend/app/services/integrations/column_profiler.py`
- Test: `backend/tests/test_column_profiler.py` (create)

**Interfaces:**
- Produces:

```python
@dataclass(frozen=True)
class Signal:
    field: str
    confidence: str    # "high" | "medium"
    evidence: str

@dataclass
class ColumnProfile:
    column_id: str
    filled: float      # share of rows with a value
    distinct: float    # share of values that are unique
    numeric: float     # share of values that read as numbers
    digest: str        # identical columns share a digest
    personal: bool
    signals: list[Signal]

def profile_columns(columns, records, *, known_skus=(), known_locations=()) -> dict[str, ColumnProfile]
```

- [ ] **Step 1: Write the failing tests**

Create `backend/tests/test_column_profiler.py`:

```python
from app.services.integrations.column_profiler import _valid_aadhaar, _valid_gtin, _verhoeff, profile_columns
from app.services.integrations.import_layout import PhysicalColumn


def profile(label, values, **kwargs):
    column = PhysicalColumn("c1", label, label)
    return profile_columns([column], [{"c1": value} for value in values], **kwargs)["c1"]


def fields(result):
    return {(s.field, s.confidence) for s in result.signals}


def test_known_item_codes_identify_the_item_column_whatever_it_is_called():
    result = profile("Thing", ["a-1", "A-2", "A-3"], known_skus={"A-1", "A-2", "A-3"})
    assert ("sku", "high") in fields(result)


def test_a_few_unknown_codes_do_not_count_as_known():
    result = profile("Thing", ["A-1", "X-9", "Y-8", "Z-7"], known_skus={"A-1"})
    assert ("sku", "high") not in fields(result)


def test_code_shaped_unique_values_might_be_the_item_column():
    assert ("sku", "medium") in fields(profile("Ref", ["KT-1001-M", "KT-1002-L", "KT-1003-S"]))


def test_plain_words_are_not_code_shaped():
    assert fields(profile("Note", ["hello", "world", "again"])) == set()


def test_valid_barcodes_are_recognised():
    assert _valid_gtin("4006381333931")
    assert not _valid_gtin("4006381333932")
    assert ("gtin", "high") in fields(profile("Code", ["4006381333931", "5901234123457"]))


def test_dates_only_suggest_the_sale_date():
    assert ("timestamp", "medium") in fields(profile("Posted", ["2026-09-01", "2026-09-02"]))


def test_known_locations_identify_the_location_column():
    assert ("warehouse", "high") in fields(profile("Place", ["Alwal", "WH"], known_locations={"alwal", "wh"}))


def test_size_and_colour_words():
    assert ("size", "high") in fields(profile("Fit", ["S", "M", "XL", "2X"]))
    assert ("color", "high") in fields(profile("Tone", ["Navy", "Maroon", "White"]))


def test_numbers_are_measured_and_get_no_signal():
    result = profile("Moved", [4, 2, 7])
    assert result.numeric == 1.0
    assert result.signals == []


def test_mostly_blank_columns_report_how_full_they_are():
    assert profile("Notes", ["x", None, None, None]).filled == 0.25


def test_identical_columns_share_a_digest():
    columns = [PhysicalColumn("c1", "A", "A"), PhysicalColumn("c2", "B", "B"), PhysicalColumn("c3", "C", "C")]
    records = [{"c1": "1", "c2": "1", "c3": "2"}, {"c1": "3", "c2": "3", "c3": "4"}]
    profiles = profile_columns(columns, records)
    assert profiles["c1"].digest == profiles["c2"].digest != profiles["c3"].digest


def test_personal_details_by_pattern():
    assert profile("Contact", ["asha@example.test", "ravi@example.test"]).personal
    assert profile("Id", ["ABCDE1234F", "PQRSX5678G"]).personal
    assert profile("Reg", ["36ABCDE1234F1Z5", "29PQRSX5678G1Z2"]).personal


def test_personal_details_by_label():
    assert profile("Customer Name", ["Asha", "Ravi"]).personal
    assert profile("Party Name", ["Mehta Stores"]).personal


def test_phone_shaped_numbers_need_a_supporting_label():
    assert profile("Billing Phone", ["9876543210", "9123456780"]).personal
    assert not profile("Stock No", ["9876543210", "9123456780"]).personal


def test_aadhaar_needs_its_checksum():
    assert _verhoeff("2363")
    stem = "23456789012"
    valid = next(stem + d for d in "0123456789" if _verhoeff(stem + d))
    assert _valid_aadhaar(valid)
    assert profile("Reference", [valid, valid]).personal


def test_a_twelve_digit_barcode_column_is_not_personal():
    assert not profile("Reference", ["036000291452", "012345678905"]).personal


def test_personal_columns_get_no_signals():
    assert profile("Contact", ["asha@example.test"]).signals == []


def test_large_files_are_sampled_not_read_whole():
    values = ["A-1"] * 40_000
    assert profile("Thing", values, known_skus={"A-1"}).filled == 1.0
```

- [ ] **Step 2: Run them and watch them fail**

Run: `uv run pytest tests/test_column_profiler.py -q`
Expected: FAIL with `ModuleNotFoundError`.

- [ ] **Step 3: Write the module**

Create `backend/app/services/integrations/column_profiler.py`:

```python
"""What a column's values say it is, whatever its header claims.

Pure: no database, no network. Personal columns are recognised here so that
nothing later saves them or shows them to an AI model.
"""
from __future__ import annotations

import hashlib
import re
from collections.abc import Callable, Collection, Iterable
from dataclasses import dataclass, field

from app.services.fashion_sizes import normalize_size
from app.services.integrations.file_import import _norm
from app.services.integrations.import_layout import _type

SAMPLE_ROWS = 5000
_KNOWN_SKU_SHARE = 0.95
_KNOWN_LOCATION_SHARE = 0.8
_PATTERN_SHARE = 0.8
_DATE_SHARE = 0.9
_GTIN_SHARE = 0.9
_COLOUR_SHARE = 0.7

_EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
_PAN = re.compile(r"[A-Z]{5}\d{4}[A-Z]")
_GSTIN = re.compile(r"\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]")
_PHONE = re.compile(r"(?:\+?91[\s-]?|0)?[6-9]\d{9}")
_CONTACT_LABEL = re.compile(r"phone|mobile|contact|whatsapp|cell")
_CODE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._/-]{2,39}")
_PERSONAL_LABELS = {
    "customer", "customername", "customerphone", "customermobile", "customeremail", "customeraddress",
    "partyname", "buyername", "phone", "phoneno", "phonenumber", "mobile", "mobileno", "mobilenumber",
    "email", "emailid", "address", "pan", "panno", "aadhaar", "aadhar", "aadhaarno", "gstin", "gstno",
}
_COLOURS = {
    "beige", "black", "blue", "brown", "cream", "gold", "golden", "gray", "green", "grey", "khaki", "lavender",
    "lemon", "magenta", "maroon", "mint", "multi", "multicolor", "multicolour", "mustard", "navy", "offwhite",
    "olive", "orange", "peach", "pink", "purple", "red", "rust", "silver", "skyblue", "teal", "white", "wine",
    "yellow",
}
_VERHOEFF_D = ((0, 1, 2, 3, 4, 5, 6, 7, 8, 9), (1, 2, 3, 4, 0, 6, 7, 8, 9, 5), (2, 3, 4, 0, 1, 7, 8, 9, 5, 6),
               (3, 4, 0, 1, 2, 8, 9, 5, 6, 7), (4, 0, 1, 2, 3, 9, 5, 6, 7, 8), (5, 9, 8, 7, 6, 0, 4, 3, 2, 1),
               (6, 5, 9, 8, 7, 1, 0, 4, 3, 2), (7, 6, 5, 9, 8, 2, 1, 0, 4, 3), (8, 7, 6, 5, 9, 3, 2, 1, 0, 4),
               (9, 8, 7, 6, 5, 4, 3, 2, 1, 0))
_VERHOEFF_P = ((0, 1, 2, 3, 4, 5, 6, 7, 8, 9), (1, 5, 7, 6, 2, 8, 3, 0, 9, 4), (5, 8, 0, 3, 7, 9, 6, 1, 4, 2),
               (8, 9, 1, 6, 0, 4, 3, 5, 2, 7), (9, 4, 5, 3, 1, 2, 6, 8, 7, 0), (4, 2, 8, 6, 5, 7, 3, 9, 0, 1),
               (2, 7, 9, 3, 8, 0, 6, 4, 1, 5), (7, 0, 4, 6, 9, 1, 3, 2, 5, 8))


@dataclass(frozen=True)
class Signal:
    field: str
    confidence: str
    evidence: str


@dataclass
class ColumnProfile:
    column_id: str
    filled: float
    distinct: float
    numeric: float
    digest: str
    personal: bool = False
    signals: list[Signal] = field(default_factory=list)


def sample(records: list[dict]) -> list[dict]:
    """Evenly spaced rows, so a large file costs the same as a medium one."""
    return records[::max(1, len(records) // SAMPLE_ROWS)]


def _share(values: Iterable, test: Callable) -> float:
    values = list(values)
    return sum(1 for value in values if test(value)) / len(values) if values else 0.0


def _verhoeff(number: str) -> bool:
    check = 0
    for index, digit in enumerate(reversed(number)):
        check = _VERHOEFF_D[check][_VERHOEFF_P[index % 8][int(digit)]]
    return check == 0


def _valid_aadhaar(value: str) -> bool:
    return len(value) == 12 and value.isdigit() and value[0] not in "01" and _verhoeff(value)


def _valid_gtin(value: str) -> bool:
    if not value.isdigit() or len(value) not in (8, 12, 13, 14):
        return False
    digits = [int(ch) for ch in value]
    total = sum(d * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(digits[:-1])))
    return (10 - total % 10) % 10 == digits[-1]


def _is_personal(column, values: list[str]) -> bool:
    label = _norm(column.label)
    if label in _PERSONAL_LABELS:
        return True
    upper = [value.upper() for value in values]
    if max(_share(values, _EMAIL.fullmatch), _share(upper, _PAN.fullmatch), _share(upper, _GSTIN.fullmatch)) >= _PATTERN_SHARE:
        return True
    digits = [re.sub(r"[\s-]", "", value) for value in values]
    # Barcodes first: a 12-digit barcode must not read as an Aadhaar number.
    if _share(digits, _valid_gtin) >= _GTIN_SHARE:
        return False
    if _share(values, _PHONE.fullmatch) >= _PATTERN_SHARE and _CONTACT_LABEL.search(label):
        return True
    return _share(digits, _valid_aadhaar) >= _PATTERN_SHARE


def _signals(values: list[str], distinct: float, numeric: float, skus: set[str], locations: set[str]) -> list[Signal]:
    folded = [value.casefold() for value in values]
    found = []
    if skus and _share(folded, skus.__contains__) >= _KNOWN_SKU_SHARE:
        found.append(Signal("sku", "high", "known_sku_codes"))
    if _share(values, _valid_gtin) >= _GTIN_SHARE:
        found.append(Signal("gtin", "high", "gtin_check_digit"))
    dates = _share(values, lambda value: _type(value) == "date")
    if dates >= _DATE_SHARE:
        found.append(Signal("timestamp", "medium", "date_values"))
    if locations and _share(folded, locations.__contains__) >= _KNOWN_LOCATION_SHARE:
        found.append(Signal("warehouse", "high", "known_locations"))
    if _share(values, lambda value: normalize_size(value) is not None) >= _PATTERN_SHARE:
        found.append(Signal("size", "high", "size_words"))
    if _share(folded, lambda value: re.sub(r"[\s-]", "", value) in _COLOURS) >= _COLOUR_SHARE:
        found.append(Signal("color", "high", "colour_words"))
    if (not found and numeric < 0.5 and distinct >= 0.9 and _share(values, _CODE.fullmatch) >= 0.9
            and _share(values, lambda value: any(ch.isdigit() for ch in value)) >= 0.5):
        found.append(Signal("sku", "medium", "code_shaped"))
    return found


def _profile(column, cells: list, skus: set[str], locations: set[str]) -> ColumnProfile:
    values = [text for text in (str(cell).strip() for cell in cells if cell is not None) if text]
    digest = hashlib.sha256("\x1f".join("" if c is None else str(c).strip() for c in cells).encode()).hexdigest()
    if not values:
        return ColumnProfile(column.id, 0.0, 0.0, 0.0, digest)
    numeric = _share(values, lambda value: _type(value) in ("integer", "decimal"))
    distinct = len(set(values)) / len(values)
    result = ColumnProfile(column.id, len(values) / (len(cells) or 1), distinct, numeric, digest)
    result.personal = _is_personal(column, values)
    if not result.personal:
        result.signals = _signals(values, distinct, numeric, skus, locations)
    return result


def profile_columns(columns, records: list[dict], *, known_skus: Collection[str] = (),
                    known_locations: Collection[str] = ()) -> dict[str, ColumnProfile]:
    rows = sample(records)
    skus = {str(code).casefold() for code in known_skus}
    locations = {str(name).casefold() for name in known_locations}
    return {column.id: _profile(column, [row.get(column.id) for row in rows], skus, locations) for column in columns}
```

- [ ] **Step 4: Run the tests**

Run: `uv run pytest tests/test_column_profiler.py -q`
Expected: PASS. If `036000291452` or `012345678905` fails the check digit, replace them with values that pass `_valid_gtin`. Those are the standard UPC examples, so a failure means `_valid_gtin` has a bug: fix that first.

- [ ] **Step 5: Commit**

```bash
git add backend/app/services/integrations/column_profiler.py backend/tests/test_column_profiler.py
git commit -m "feat(import): read what a column contains, whatever it is called

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/column_profiler.py backend/tests/test_column_profiler.py
```

---

### Task 4: Settle unit price and row total with maths

**Files:**
- Modify: `backend/app/services/integrations/column_profiler.py`
- Test: `backend/tests/test_column_profiler.py`

**Interfaces:**
- Produces: `maths_check(records, quantity: str, money: list[str]) -> dict | None`, returning `{"unit": column_id, "total": column_id, "rows": int}`.

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/test_column_profiler.py`:

```python
from app.services.integrations.column_profiler import maths_check


def sales(*rows):
    return [{"q": q, "a": a, "b": b} for q, a, b in rows]


def test_quantity_times_rate_equals_amount():
    records = sales((3, 450, 1350), (2, 100, 200), (5, 80, 400), (1, 60, 60))
    assert maths_check(records, "q", ["a", "b"]) == {"unit": "a", "total": "b", "rows": 4}


def test_the_check_finds_the_pair_in_either_column_order():
    records = sales((3, 1350, 450), (2, 200, 100), (5, 400, 80))
    assert maths_check(records, "q", ["a", "b"])["unit"] == "b"


def test_rounding_inside_one_percent_still_passes():
    records = sales((3, 33.33, 100), (3, 33.33, 100), (7, 14.29, 100))
    assert maths_check(records, "q", ["a", "b"])["total"] == "b"


def test_one_line_that_disagrees_does_not_sink_a_long_file():
    records = sales(*[(2, 50, 100)] * 40, (2, 50, 90))
    assert maths_check(records, "q", ["a", "b"])["unit"] == "a"


def test_too_many_disagreements_prove_nothing():
    assert maths_check(sales((2, 50, 100), (2, 50, 90), (2, 50, 80), (3, 10, 90)), "q", ["a", "b"]) is None


def test_quantities_of_one_cannot_tell_unit_from_total():
    assert maths_check(sales((1, 50, 50), (1, 70, 70), (1, 90, 90)), "q", ["a", "b"]) is None


def test_two_rows_are_too_few():
    assert maths_check(sales((2, 50, 100), (3, 10, 30)), "q", ["a", "b"]) is None


def test_text_and_blanks_are_skipped():
    records = sales((3, 450, 1350), ("x", None, 1), (2, 100, 200), (5, 80, 400))
    assert maths_check(records, "q", ["a", "b"])["rows"] == 3
```

- [ ] **Step 2: Run them and watch them fail**

Run: `uv run pytest tests/test_column_profiler.py -q`
Expected: FAIL with `ImportError` for `maths_check`.

- [ ] **Step 3: Implement it**

In `column_profiler.py`, add to the imports:

```python
from decimal import Decimal

from app.services.integrations.file_import import _norm, _to_decimal
```

Add below the constants:

```python
_MATHS_AGREE = 0.95
_MATHS_TOLERANCE = Decimal("0.01")
_MATHS_MIN_GAP = Decimal("0.5")
_MATHS_MIN_ROWS = 3
_MATHS_MAX_COLUMNS = 6
```

Append to the module:

```python
def maths_check(records: list[dict], quantity: str, money: list[str]) -> dict | None:
    """The (unit, total) pair where quantity × unit ≈ total on nearly every row.

    Rows selling one piece cannot tell a unit from a total, so a file needs some
    rows selling more than one before the check says anything.
    """
    rows = sample(records)
    best = None
    columns = money[:_MATHS_MAX_COLUMNS]
    for unit in columns:
        for total in columns:
            if unit == total:
                continue
            checked = hits = informative = 0
            for row in rows:
                q, u, t = _to_decimal(row.get(quantity)), _to_decimal(row.get(unit)), _to_decimal(row.get(total))
                if q is None or u is None or t is None or not q:
                    continue
                checked += 1
                informative += abs(q) != 1
                hits += abs(q * u - t) <= max(abs(t) * _MATHS_TOLERANCE, _MATHS_MIN_GAP)
            if (checked >= _MATHS_MIN_ROWS and informative >= max(2, checked * 0.05)
                    and hits / checked >= _MATHS_AGREE and (best is None or hits > best["rows"])):
                best = {"unit": unit, "total": total, "rows": hits}
    return best
```

- [ ] **Step 4: Run the tests**

Run: `uv run pytest tests/test_column_profiler.py -q`
Expected: PASS. If `_to_decimal("x")` raises instead of returning `None`, wrap the conversion in a small local helper that returns `None` on `ValueError`.

- [ ] **Step 5: Commit**

```bash
git add backend/app/services/integrations/column_profiler.py backend/tests/test_column_profiler.py
git commit -m "feat(import): settle unit price and row total with a maths check

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/column_profiler.py backend/tests/test_column_profiler.py
```

---

### Task 5: Combine everything into one understanding

**Files:**
- Modify: `backend/app/services/integrations/import_plan.py`
- Test: `backend/tests/test_import_plan.py`

**Interfaces:**
- Consumes: `profile_columns`, `maths_check`, `ColumnProfile`; `NUMBER_FIELDS`, `AMBIGUOUS_MONEY`.
- Produces:

```python
@dataclass
class Understanding:
    mapping: dict[str, str]                  # field → column id, sure
    sources: dict[str, str]                  # column id → saved | alias | contents | maths | ai
    pending: dict[str, list[dict]]           # column id → [{"field", "confidence", "source"}], best first
    profiles: dict[str, ColumnProfile]
    personal: set[str]                       # column ids
    def best_guess(self) -> dict[str, str]

def understand(columns, records, *, known_skus=(), known_locations=(), saved=None) -> Understanding
def compact_suggestion(suggestion: dict | None) -> dict | None
def apply_suggestion(understanding: Understanding, compact: dict) -> list[str]
```

`merge_ai` is deleted.

- [ ] **Step 1: Write the failing tests**

In `backend/tests/test_import_plan.py`, delete `test_ai_fills_gaps_but_never_replaces` and `test_ai_without_destinations_keeps_rules_destinations`, then append:

```python
def table(labels, rows, kinds=None):
    columns = cols(*labels, kinds=kinds)
    return columns, [dict(zip([c.id for c in columns], row, strict=True)) for row in rows]


def test_names_are_sure_and_unknown_columns_stay_out():
    columns, records = table(("SKU", "Available Stock", "Season"), [("A-1", 4, "Summer"), ("A-2", 5, "Winter")])
    u = p.understand(columns, records)
    assert u.mapping == {"sku": "c1", "available": "c2"}
    assert u.sources == {"c1": "alias", "c2": "alias"}
    assert u.pending == {}


def test_contents_fill_a_field_that_is_not_a_number():
    columns, records = table(("Thing", "Available Stock"), [("A-1", 4), ("A-2", 5)])
    u = p.understand(columns, records, known_skus={"A-1", "A-2"})
    assert u.mapping["sku"] == "c1"
    assert u.sources["c1"] == "contents"


def test_contents_never_fill_a_number_field():
    columns, records = table(("SKU", "Qty", "Posted"), [("A-1", 2, "2026-09-01"), ("A-2", 3, "2026-09-02")])
    u = p.understand(columns, records)
    assert "timestamp" not in u.mapping
    assert u.pending["c3"] == [{"field": "timestamp", "confidence": "medium", "source": "contents"}]


def test_maths_settles_rate_and_amount():
    columns, records = table(("SKU", "Qty", "Rate", "Amount"), [("A", 3, 450, 1350), ("B", 2, 100, 200), ("C", 5, 80, 400)])
    u = p.understand(columns, records)
    assert (u.mapping["price"], u.mapping["revenue"]) == ("c3", "c4")
    assert u.sources["c3"] == u.sources["c4"] == "maths"
    assert u.pending == {}


def test_without_maths_amount_becomes_a_question():
    columns, records = table(("SKU", "Qty", "Amount"), [("A", 1, 500), ("B", 1, 700)])
    u = p.understand(columns, records)
    assert "price" not in u.mapping
    assert [o["field"] for o in u.pending["c3"]] == ["revenue", "price"]


def test_cost_columns_never_join_the_maths():
    columns, records = table(("SKU", "Qty", "Cost Price", "Cost Value"), [("A", 3, 100, 300), ("B", 2, 50, 100), ("C", 5, 10, 50)])
    u = p.understand(columns, records)
    assert u.mapping["unit_cost"] == "c3"
    assert "price" not in u.mapping
    assert "revenue" not in u.mapping


def test_an_unnamed_quantity_is_offered_when_nothing_else_is():
    columns, records = table(("SKU", "Moved"), [("A-1", 4), ("A-2", 2)], kinds=["text", "integer"])
    u = p.understand(columns, records)
    assert [o["field"] for o in u.pending["c2"]] == ["available", "quantity"]


def test_with_a_date_nearby_quantity_is_the_better_guess():
    columns, records = table(("SKU", "Moved", "Posted"), [("A-1", 4, "2026-09-01"), ("A-2", 2, "2026-09-02")],
                             kinds=["text", "integer", "date"])
    assert [o["field"] for o in p.understand(columns, records).pending["c2"]] == ["quantity", "available"]


def test_a_store_day_summary_offers_no_quantity_question():
    columns, records = table(("Store", "Bills"), [("Alwal", 41), ("WH", 12)], kinds=["text", "integer"])
    u = p.understand(columns, records)
    assert u.pending == {}
    assert p.rules_destinations(u.best_guess(), columns) == ([], "no_item_column")


def test_personal_columns_are_never_mapped_or_pending():
    columns, records = table(("SKU", "Available Stock", "Customer Phone"), [("A-1", 4, "9876543210")])
    u = p.understand(columns, records)
    assert u.personal == {"c3"}
    assert "c3" not in u.mapping.values()
    assert "c3" not in u.pending


def test_best_guess_adds_pending_fields_without_changing_the_sure_mapping():
    columns, records = table(("Ref", "Moved", "Posted"), [("KT-1001", 4, "2026-09-01"), ("KT-1002", 2, "2026-09-02")],
                             kinds=["text", "integer", "date"])
    u = p.understand(columns, records)
    assert u.mapping == {}
    assert u.best_guess() == {"sku": "c1", "quantity": "c2", "timestamp": "c3"}
    assert p.rules_destinations(u.best_guess(), columns) == (["sales"], None)


def test_saved_answers_replace_everything_else():
    columns, records = table(("Ref", "Moved"), [("KT-1001", 4), ("KT-1002", 2)])
    u = p.understand(columns, records, saved={"available": "c2", "sku": "c1"})
    assert u.mapping == {"available": "c2", "sku": "c1"}
    assert u.sources == {"c2": "saved", "c1": "saved"}
    assert u.pending == {}


def suggested(*selections, destinations=()):
    return {"selections": [list(s) for s in selections], "destinations": list(destinations)}


def test_ai_high_confidence_fills_a_non_number_field_and_clears_its_question():
    columns, records = table(("Ref", "Available Stock"), [("KT-1001", 4), ("KT-1002", 2)])
    u = p.understand(columns, records)
    assert u.pending["c1"][0]["field"] == "sku"
    assert p.apply_suggestion(u, suggested(("c1", "sku", "high"))) == ["c1"]
    assert u.mapping["sku"] == "c1"
    assert u.sources["c1"] == "ai"
    assert "c1" not in u.pending


def test_ai_alone_never_fills_a_number_field():
    columns, records = table(("SKU", "On Shelf"), [("A-1", 4), ("A-2", 5)], kinds=["text", "integer"])
    u = p.understand(columns, records)
    assert p.apply_suggestion(u, suggested(("c2", "available", "high"))) == []
    assert "available" not in u.mapping
    assert u.pending["c2"][0] == {"field": "available", "confidence": "high", "source": "ai"}


def test_ai_medium_confidence_asks_and_ai_never_replaces():
    columns, records = table(("SKU", "Season"), [("A-1", "Summer"), ("A-2", "Winter")])
    u = p.understand(columns, records)
    p.apply_suggestion(u, suggested(("c2", "brand", "medium"), ("c1", "name", "high"), ("c2", "sku", "high")))
    assert u.mapping == {"sku": "c1"}
    assert u.pending["c2"][0]["field"] == "brand"


def test_compact_keeps_only_what_can_be_used():
    compact = p.compact_suggestion({"selections": [
        {"column_id": "c1", "field": "sku", "confidence": "high"},
        {"column_id": "c2", "field": None, "confidence": "high"},
        {"column_id": "c3", "field": "brand", "confidence": "low"},
    ], "destinations": ["inventory", "nope"]})
    assert compact == {"selections": [["c1", "sku", "high"]], "destinations": ["inventory"]}
    assert p.compact_suggestion(None) is None
```

- [ ] **Step 2: Run them and watch them fail**

Run: `uv run pytest tests/test_import_plan.py -q`
Expected: FAIL with `AttributeError: module has no attribute 'understand'`.

- [ ] **Step 3: Add the understanding to `import_plan.py`**

Add to the imports:

```python
from dataclasses import dataclass

from app.services.integrations.column_profiler import ColumnProfile, maths_check, profile_columns
```

Delete `merge_ai` and append:

```python
_MIN_NUMERIC = 0.9


@dataclass
class Understanding:
    mapping: dict[str, str]
    sources: dict[str, str]
    pending: dict[str, list[dict]]
    profiles: dict[str, ColumnProfile]
    personal: set[str]

    def best_guess(self) -> dict[str, str]:
        """The sure mapping plus each open question's best answer. Decides destinations, never writes."""
        merged = dict(self.mapping)
        for column, options in self.pending.items():
            option = next((o for o in options if o["field"] not in merged), None)
            if option:
                merged[option["field"]] = column
        return merged


def _option(field: str, confidence: str, source: str) -> dict:
    return {"field": field, "confidence": confidence, "source": source}


def _apply_maths(mapping, sources, columns, records, profiles, personal) -> None:
    norms = {c.id: _norm(c.label) for c in columns}
    used = set(mapping.values())
    open_money = {mapping.get("price"), mapping.get("revenue")}
    money = [c.id for c in columns
             if c.id not in personal and c.id != mapping["quantity"] and "cost" not in norms[c.id]
             and (c.id not in used or c.id in open_money) and profiles[c.id].numeric >= _MIN_NUMERIC]
    found = maths_check(records, mapping["quantity"], money)
    if not found:
        return
    for field, column in (("price", found["unit"]), ("revenue", found["total"])):
        if field not in mapping and column not in mapping.values():
            mapping[field] = column
            sources[column] = "maths"


def _apply_contents(mapping, sources, pending, columns, profiles, personal) -> None:
    for column in columns:
        if column.id in mapping.values() or column.id in personal:
            continue
        for signal in profiles[column.id].signals:
            if signal.field in mapping:
                continue
            if signal.confidence == "high" and signal.field not in NUMBER_FIELDS:
                mapping[signal.field] = column.id
                sources[column.id] = "contents"
                pending.pop(column.id, None)
                break
            pending.setdefault(column.id, []).append(_option(signal.field, signal.confidence, "contents"))


def _offer_quantity(mapping, pending, columns, profiles, personal) -> None:
    """A file with items but no quantity at all: its likeliest number column is worth one question."""
    named_item = "sku" in mapping or "name" in mapping
    guessed_item = any(o["field"] == "sku" for options in pending.values() for o in options)
    if not (named_item or guessed_item) or {"quantity", "available"} & set(mapping):
        return
    candidates = [c for c in columns if c.id not in mapping.values() and c.id not in personal and c.id not in pending
                  and c.kind in ("integer", "decimal") and profiles[c.id].numeric >= _MIN_NUMERIC]
    if not candidates:
        return
    column = min(candidates, key=lambda c: c.kind != "integer")
    dated = "timestamp" in mapping or any(o["field"] == "timestamp" for options in pending.values() for o in options)
    fields = ("quantity", "available") if dated else ("available", "quantity")
    pending[column.id] = [_option(field, "medium", "contents") for field in fields]


def understand(columns, records, *, known_skus=(), known_locations=(), saved=None) -> Understanding:
    """What each column means, in order: saved answers, names, maths, contents."""
    profiles = profile_columns(columns, records, known_skus=known_skus, known_locations=known_locations)
    personal = {column_id for column_id, profile in profiles.items() if profile.personal}
    if saved is not None:
        return Understanding(dict(saved), dict.fromkeys(saved.values(), "saved"), {}, profiles, personal)
    mapping = {f: c for f, c in rules_mapping(columns).items() if c not in personal}
    sources = dict.fromkeys(mapping.values(), "alias")
    pending: dict[str, list[dict]] = {}
    if "quantity" in mapping:
        _apply_maths(mapping, sources, columns, records, profiles, personal)
    _apply_contents(mapping, sources, pending, columns, profiles, personal)
    for column in columns:
        fields = AMBIGUOUS_MONEY.get(_norm(column.label))
        if fields and column.id not in mapping.values() and column.id not in personal:
            pending[column.id] = [_option(field, "medium", "alias") for field in fields]
    _offer_quantity(mapping, pending, columns, profiles, personal)
    return Understanding(mapping, sources, pending, profiles, personal)


def compact_suggestion(suggestion: dict | None) -> dict | None:
    """The usable parts of an AI answer, small enough to travel in the signed plan token."""
    if not suggestion:
        return None
    selections = [[s["column_id"], s["field"], s["confidence"]] for s in suggestion.get("selections", [])
                  if s.get("field") in PLAN_FIELDS and s.get("confidence") in ("high", "medium")]
    return {"selections": selections[:60],
            "destinations": [d for d in suggestion.get("destinations", []) if d in DESTINATIONS]}


def apply_suggestion(understanding: Understanding, compact: dict) -> list[str]:
    """Fill gaps from AI. Number fields and medium answers become questions; nothing sure is replaced."""
    added = []
    for column, field, confidence in compact["selections"]:
        if (field in understanding.mapping or column in understanding.mapping.values()
                or column in understanding.personal):
            continue
        if confidence == "high" and field not in NUMBER_FIELDS:
            understanding.mapping[field] = column
            understanding.sources[column] = "ai"
            understanding.pending.pop(column, None)
            added.append(column)
            continue
        others = [o for o in understanding.pending.get(column, []) if o["field"] != field]
        understanding.pending[column] = [_option(field, confidence, "ai"), *others]
    return added
```

- [ ] **Step 4: Run the tests**

Run: `uv run pytest tests/test_import_plan.py tests/test_column_profiler.py -q`
Expected: PASS. `smart_import.py` still calls `merge_ai`, which Task 6 removes, so do not run the Smart Import tests yet.

Do not commit yet. Task 6 completes this change, because deleting `merge_ai` breaks `smart_import.py` until then.

---

### Task 6: Use the understanding in Smart Import

**Files:**
- Modify: `backend/app/services/integrations/import_profiles.py`
- Modify: `backend/app/services/integrations/smart_import.py`
- Modify: `frontend/src/api/integrations.ts`
- Modify: `frontend/src/components/integrations/SmartImport.tsx`
- Test: `backend/tests/test_smart_import.py`
- Test: `frontend/src/components/integrations/SmartImport.test.tsx`

**Interfaces:**
- Consumes: `planner.understand`, `compact_suggestion`, `apply_suggestion`, `Understanding`.
- Produces: `_understood(table, known, locations, suggestion) -> Understanding`. `_evaluate(table, decision, rules_identity, known, understanding)`. `_apply(table, decision, rules_identity, known, personal=frozenset())`. `_verified` returns `(table, decision, claims)`. `_workspace_names(session, ctx) -> tuple[dict, list[str]]`. Evaluation key `pending: dict[str, list[dict]]`. `issue_analysis(..., suggestion=None)` adds a `suggestion` claim.

- [ ] **Step 1: Write the failing tests**

In `backend/tests/test_smart_import.py`, replace `test_ai_suggestion_fills_an_unmapped_column`:

```python
async def test_ai_fills_gaps_but_number_columns_stay_questions(app_role_db):
    from app.services.integrations.smart_import import plan_files
    ctx = await seed(app_role_db)
    content = b"Item Ref,On Shelf\nA-1,4\n"
    output = PlanOutput(selections=[PlanSelection(column_id="c1", field="sku", confidence="high"),
                                    PlanSelection(column_id="c2", field="available", confidence="medium")],
                        destinations=["inventory"])
    ai = AsyncMock()
    ai.run.return_value = AIResult(state="success", value=output)
    plan = (await plan_files(app_role_db, ai, ctx, SECRET, [("x.csv", content)]))["files"][0]
    assert plan["plan_source"] == "ai"
    assert plan["provenance"] == {"c1": "ai"}
    assert plan["decision"]["mapping"] == {"sku": "c1"}
    assert plan["decision"]["destinations"] == ["inventory"]
    assert plan["pending"]["c2"][0] == {"field": "available", "confidence": "medium", "source": "ai"}
    assert plan["missing"]["inventory"] == ["available"]
    assert ai.run.await_args.args[0].task_name == "import_plan"
```

Append:

```python
PHONES = (b"SKU,Brand,Available Stock,Customer Phone,Season\n"
          b"A-1,Acme,4,9876543210,Summer\nA-2,Acme,5,9123456780,Winter\n")


async def test_personal_details_are_never_stored(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    ctx = await seed(app_role_db)
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("stock.csv", PHONES)]))["files"][0]
    await confirm_plan(app_role_db, ctx, SECRET, "stock.csv", PHONES, plan["plan_token"], plan["decision"])
    assert await scalar(app_role_db, ctx, "SELECT count(*) FROM skus WHERE tenant_id=:t AND attributes::text LIKE '%987654%'") == 0
    assert await scalar(app_role_db, ctx, "SELECT count(*) FROM skus WHERE tenant_id=:t AND attributes::text LIKE '%Summer%'") == 1


async def test_personal_details_never_reach_the_ai(app_role_db):
    from app.services.integrations.smart_import import plan_files
    ctx = await seed(app_role_db)
    ai = AsyncMock()
    ai.run.return_value = AIResult(state="unavailable", reason="timeout")
    await plan_files(app_role_db, ai, ctx, SECRET, [("stock.csv", PHONES)])
    task, rows = ai.run.await_args.args[1], ai.run.await_args.kwargs["rows"]
    assert "Customer Phone" not in [c.label for c in task.input.columns]
    assert not any("9876543210" in str(row) for row in rows)


async def test_a_user_can_still_map_a_column_flagged_as_personal(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    ctx = await seed(app_role_db)
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("stock.csv", PHONES)]))["files"][0]
    decision = {**plan["decision"], "mapping": {**plan["decision"]["mapping"], "description": "c4"}}
    await confirm_plan(app_role_db, ctx, SECRET, "stock.csv", PHONES, plan["plan_token"], decision)
    assert await scalar(app_role_db, ctx, "SELECT count(*) FROM skus WHERE tenant_id=:t AND description='9876543210'") == 1


async def test_preview_keeps_ai_questions_without_a_new_ai_call(app_role_db):
    from app.services.integrations.smart_import import plan_files, preview_plan
    ctx = await seed(app_role_db)
    content = b"Item Ref,On Shelf\nA-1,4\n"
    output = PlanOutput(selections=[PlanSelection(column_id="c2", field="available", confidence="high")],
                        destinations=["inventory"])
    ai = AsyncMock()
    ai.run.return_value = AIResult(state="success", value=output)
    plan = (await plan_files(app_role_db, ai, ctx, SECRET, [("x.csv", content)]))["files"][0]
    preview = await preview_plan(app_role_db, ctx, SECRET, "x.csv", content, plan["plan_token"], plan["decision"])
    assert preview["pending"]["c2"][0] == {"field": "available", "confidence": "high", "source": "ai"}
    assert ai.run.await_count == 1


async def test_answering_a_question_closes_it(app_role_db):
    from app.services.integrations.smart_import import plan_files, preview_plan
    ctx = await seed(app_role_db)
    content = b"SKU,Qty,Posted\nA-1,2,2026-09-01\nA-2,3,2026-09-02\n"
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("x.csv", content)]))["files"][0]
    assert plan["decision"]["destinations"] == ["sales"]
    assert plan["missing"]["sales"] == ["timestamp"]
    assert "c3" in plan["pending"]
    decision = {**plan["decision"], "mapping": {**plan["decision"]["mapping"], "timestamp": "c3"}}
    preview = await preview_plan(app_role_db, ctx, SECRET, "x.csv", content, plan["plan_token"], decision)
    assert preview["pending"] == {}
    assert preview["missing"]["sales"] == []
```

- [ ] **Step 2: Run them and watch them fail**

Run: `uv run pytest tests/test_smart_import.py -k "personal or ai or question" -q`
Expected: FAIL. `planner.merge_ai` no longer exists.

- [ ] **Step 3: Carry AI suggestions in the token**

In `backend/app/services/integrations/import_profiles.py`, change `issue_analysis`:

```python
def issue_analysis(secret, tenant, actor, kind, content, tables, *, lifetime_s=1800, overrides=None,
                   profile_revisions=None, suggestion=None):
    now = datetime.now(UTC)
    return jwt.encode({"purpose": "import_analysis", "tenant": str(tenant), "actor": str(actor),
                       "kind": kind, "digest": hashlib.sha256(content).hexdigest(), "tables": tables,
                       "overrides": overrides or {}, "profiles": profile_revisions or {}, "suggestion": suggestion,
                       "version": "1", "jti": uuid.uuid4().hex,
                       "iat": now, "exp": now + timedelta(seconds=lifetime_s)}, secret, algorithm="HS256")
```

- [ ] **Step 4: Strip personal columns in the pipeline**

In `smart_import.py`, change the `_apply` signature and its row loop:

```python
def _apply(table, decision, rules_identity, known, personal=frozenset()):
```

```python
    keep_out = set(personal) - set(mapping.values())
    records = []
    for number, record in zip(table.row_numbers, table.records, strict=True):
        if tx.is_summary_row(record, rules_identity or identity):
            exclusions.append({"row": number, "reason": "summary_row"})
        elif identity and all(tx._blank(record.get(c)) for c in identity):
            exclusions.append({"row": number, "reason": "no_item"})
        else:
            records.append({k: v for k, v in record.items() if k not in keep_out})
```

- [ ] **Step 5: Evaluate with the understanding**

Add these helpers above the `# ── Planning` section:

```python
async def _workspace_names(session, ctx: AIContext) -> tuple[dict, list[str]]:
    """Item codes and location names this workspace already uses."""
    known = await _load_sku_map(session, ctx.tenant_id)
    rows = await session.execute(text("""SELECT location FROM inventory_levels WHERE tenant_id=:t
        UNION SELECT name FROM locations WHERE tenant_id=:t UNION SELECT code FROM locations WHERE tenant_id=:t"""),
        {"t": ctx.tenant_id})
    return known, [row[0] for row in rows if row[0]]


def _understood(table, known, locations, suggestion):
    understanding = planner.understand(table.columns, table.records, known_skus=known, known_locations=locations)
    if suggestion:
        planner.apply_suggestion(understanding, suggestion)
    return understanding
```

Change `_evaluate`:

```python
def _evaluate(table, decision, rules_identity, known, understanding) -> dict:
    """Preview a decision. Bad values are reported as problems here; confirm refuses them."""
    new_items = {"count": 0, "sample": [], "needs_confirmation": False}
    try:
        records, item_rows, exclusions, conflicts, codes = _apply(table, decision, rules_identity, known,
                                                                  understanding.personal)
        new_items = _new_items(records, decision, known)
        problems = []
    except ValueError as exc:
        records, item_rows, exclusions, conflicts, codes = [], 0, [], 0, []
        problems = [str(exc)]
    preview = _preview(table, records, item_rows, decision, exclusions, conflicts)
    mapped = set(decision["mapping"].values())
    return {"preview": preview, "exclusions": exclusions[:_LISTED_EXCLUSIONS], "size_codes": codes,
            "missing": _missing(decision), "problems": problems, "new_items": new_items,
            "date_review": _date_review(table, decision),
            "pending": {c: options for c, options in understanding.pending.items() if c not in mapped}}
```

- [ ] **Step 6: Plan from the understanding**

Replace `_ai_suggestion` and `_plan_one`:

```python
async def _ai_suggestion(ai, ctx: AIContext, table, personal):
    if ai is None:
        return None, "disabled"
    columns = [Column(id=c.id, label=(c.label or c.display_label)[:512], kind=c.kind)
               for c in table.columns if c.id not in personal]
    if not columns:
        return None, "disabled"
    task = TaskRequest("import_plan", PlanInput.model_validate({
        "columns": columns, "allowed_fields": list(planner.PLAN_FIELDS),
        "row_count": len(table.records),
    }))
    rows = [{k: v for k, v in record.items() if k not in personal} for record in table.records[:3]]
    result = await ai.run(replace(ctx, task_name="import_plan"), task, rows=rows)
    return (result.value.model_dump() if result.state == "success" else None), result.state


async def _plan_one(ai, ctx: AIContext, secret: str, filename: str, content: bytes, known, locations) -> dict:
    table, kind, lines = await run_in_threadpool(_discover, filename, content)
    understanding = await run_in_threadpool(_understood, table, known, locations, None)
    suggestion, ai_state = await _ai_suggestion(ai, ctx, table, understanding.personal)
    compact = planner.compact_suggestion(suggestion)
    source = "rules"
    if compact:
        added = planner.apply_suggestion(understanding, compact)
        source = "ai" if added or compact["destinations"] else "rules"
    destinations, reason = planner.rules_destinations(understanding.best_guess(), table.columns)
    if compact and compact["destinations"]:
        destinations = compact["destinations"]
    if suggestion:
        reason = None if destinations else (suggestion.get("reason") or reason)
    mapping = dict(understanding.mapping)
    fashion = ctx.industry == IndustryCode.fashion
    parse = bool(fashion and "description" in mapping and "size" not in mapping)
    group = bool(parse and "sales" not in destinations)
    if parse:
        mapping.setdefault("size", "x_size")
        mapping.setdefault("color", "x_colour")
    if group:
        mapping["sku"] = "x_sku"
    period = tx.parse_period(lines)
    decision = _decision({"destinations": destinations, "mapping": mapping,
                          "transforms": {"parse_variant": parse, "group_pieces": group},
                          "period": period and {"start": period[0].isoformat(), "end": period[1].isoformat()}},
                         {c.id for c in table.columns})
    token = issue_analysis(secret, ctx.tenant_id, ctx.user_id, f"plan:{kind}", content, [table.id],
                           overrides={table.sheet: [table.header_start, table.header_end]}, suggestion=compact)
    return {"filename": filename, "plan_token": token, "plan_source": source, "ai_state": ai_state,
            "table": {"sheet": table.sheet, "header_start": table.header_start, "header_end": table.header_end,
                      "rows_total": len(table.records)},
            "columns": _columns(table), "provenance": understanding.sources, "decision": decision,
            "unusable_reason": reason, "warnings": (import_layout.read_warnings(content) + table.warnings)[:50],
            **_evaluate(table, decision, _rules_identity(table), known, understanding)}
```

In `plan_files`:

```python
    async with db.session(str(ctx.tenant_id)) as session:
        await _member(session, ctx)
        known, locations = await _workspace_names(session, ctx)
```

```python
            slot = await _plan_one(ai, ctx, secret, filename, content, known, locations)
```

- [ ] **Step 7: Update preview and confirm**

Change the end of `_verified` to return the claims:

```python
    return table, _decision(raw_decision, {c.id for c in table.columns}), claims
```

Replace `preview_plan`:

```python
async def preview_plan(db, ctx: AIContext, secret, filename, content, token, raw_decision) -> dict:
    async with db.session(str(ctx.tenant_id)) as session:
        await _member(session, ctx)
        known, locations = await _workspace_names(session, ctx)
    table, decision, claims = await run_in_threadpool(_verified, ctx, secret, filename, content, token, raw_decision)
    understanding = await run_in_threadpool(_understood, table, known, locations, claims.get("suggestion"))
    return {"decision": decision, **_evaluate(table, decision, _rules_identity(table), known, understanding)}
```

In `confirm_plan`, unpack the new tuple, and pass personal columns to `_apply`:

```python
    table, decision, _ = await run_in_threadpool(_verified, ctx, secret, filename, content, token, raw_decision)
```

```python
        known = await _load_sku_map(session, ctx.tenant_id)
        personal = planner.understand(table.columns, table.records).personal
        records, _, exclusions, _, _ = _apply(table, decision, _rules_identity(table), known, personal)
```

- [ ] **Step 8: Run the backend tests**

Run: `uv run pytest tests/test_smart_import.py tests/test_smart_import_api.py tests/test_import_plan.py tests/test_column_profiler.py -q`
Expected: PASS.

- [ ] **Step 9: Write the failing frontend test**

Append to `SmartImport.test.tsx`:

```tsx
it("names the columns it is unsure about", async () => {
  api.planImport.mockResolvedValue({ files: [{ ...stock, columns: [...stock.columns, { id: "c3", label: "Rate", kind: "integer", derived: false }],
    pending: { c3: [{ field: "price", confidence: "medium", source: "alias" }] } }] });
  const { container } = render(<SmartImport />);
  await userEvent.upload(container.querySelector('input[type="file"]')!, [new File(["a"], "stock.csv")]);
  const card = await screen.findByRole("region", { name: "stock.csv" });
  expect(card).toHaveTextContent(/Not sure about: Rate/);
});
```

Run: `npx vitest run src/components/integrations/SmartImport.test.tsx`
Expected: FAIL.

- [ ] **Step 10: Show open columns until Plan 3 adds the questions**

In `frontend/src/api/integrations.ts`, add to `PlanEvaluation`:

```ts
  /** Columns still unclear, with what each might be, best guess first. */
  pending?: Record<string, { field: string; confidence: string; source: string }[]>;
```

In `PlanCard`, above the `missing` alert:

```tsx
      {Object.keys(evaluation.pending ?? {}).length > 0 && <p className="text-xs text-content-muted">
        Not sure about: {plan.columns.filter((c) => evaluation.pending?.[c.id]).map((c) => c.label).join(", ")}. Set these under Column mapping if they matter.
      </p>}
```

Update the AI line so it stays true when the plan comes from our own checks:

```tsx
        <Sparkles size={12} aria-hidden="true" />{plan.plan_source === "ai" ? "AI-assisted plan" : "Plan from your file"}
```

Update any test expecting `Rules plan`.

- [ ] **Step 11: Run the frontend tests**

Run: `npx vitest run src/components/integrations && npm run typecheck`
Expected: PASS.

- [ ] **Step 12: Commit Tasks 5 and 6 together**

```bash
git add backend/app/services/integrations/import_plan.py backend/app/services/integrations/import_profiles.py backend/app/services/integrations/smart_import.py backend/tests/test_import_plan.py backend/tests/test_smart_import.py frontend/src/api/integrations.ts frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
git commit -m "feat(import): understand columns by name, contents and maths

Number columns need a strong name, a maths check or an answer. Personal
details are left out of storage and AI calls.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/import_plan.py backend/app/services/integrations/import_profiles.py backend/app/services/integrations/smart_import.py backend/tests/test_import_plan.py backend/tests/test_smart_import.py frontend/src/api/integrations.ts frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
```

---

### Task 7: Measure it on messy sample files

**Files:**
- Create: `backend/tests/fixtures/messy_exports/*.csv`, `backend/tests/fixtures/messy_exports/expected.json`
- Test: `backend/tests/test_messy_exports.py` (create)

**Interfaces:**
- Produces: the sample set Plan 3 reuses for its question-count pass mark. `expected.json` maps each file name to `{"mapping": {field: column label}, "pending": int, "unusable": bool}`.

- [ ] **Step 1: Create the sample files**

All data below is made up.

`backend/tests/fixtures/messy_exports/pos_stock_balance.csv`:

```csv
Company Name,Stock No,Item Description,Category,Brand,Style No,Cost Price,Retail Price,Closing Bal.Qty
ALWAL,S1001WL1,KURTA - KURTA - ACME - 1001 - WHITE - L,KURTA,ACME,1001,454.00,699.00,1
ALWAL,S1001WL2,KURTA - KURTA - ACME - 1001 - WHITE - L,KURTA,ACME,1001,454.00,699.00,2
WH,M2002BM1,PLAZO - PLAZO - ZETA - 2002 - BLUE - M,PLAZO,ZETA,2002,395.00,799.00,3
```

`backend/tests/fixtures/messy_exports/shopify_orders.csv`:

```csv
Name,Created at,Lineitem quantity,Lineitem name,Lineitem price,Lineitem sku,Email,Billing Phone
#1001,2026-09-03 10:15:00,2,Linen Shirt - Blue / M,1499.00,LS-BLU-M,asha@example.test,9876543210
#1002,2026-09-03 11:40:00,1,Linen Shirt - Blue / L,1499.00,LS-BLU-L,ravi@example.test,9123456780
#1003,2026-09-04 09:05:00,3,Cotton Tee - White / S,599.00,CT-WHT-S,mina@example.test,9988776655
```

`backend/tests/fixtures/messy_exports/tally_sales_register.csv`:

```csv
Date,Voucher No,Party Name,Item Name,Qty,Rate,Amount
03/04/2026,S-101,Mehta Stores,Cotton Kurta Blue,3,450,1350
04/04/2026,S-102,Rao Traders,Cotton Kurta Red,2,450,900
05/04/2026,S-103,Mehta Stores,Silk Saree Green,1,2200,2200
25/04/2026,S-104,Shah & Sons,Cotton Kurta Blue,5,430,2150
```

`backend/tests/fixtures/messy_exports/distributor_stock.csv`:

```csv
Article,Shade,Size,Godown,SOH,MRP
KT-1001,Navy,M,Hyderabad Main,14,1299
KT-1001,Navy,L,Hyderabad Main,9,1299
KT-1002,Maroon,M,Pune Depot,21,1499
```

`backend/tests/fixtures/messy_exports/pharma_batches.csv`:

```csv
Item Code,Item Name,Batch No,Expiry,Stock Qty,MRP,Purchase Rate
PCM500,Paracetamol 500mg,B2291,06/2027,120,24.50,16.10
AMX250,Amoxicillin 250mg,A1173,11/2026,80,68.00,47.25
CTZ010,Cetirizine 10mg,C8841,03/2028,200,31.00,19.80
```

`backend/tests/fixtures/messy_exports/warehouse_ledger.csv`:

```csv
Ref,Posted,Moved
KT-1001-M,2026-09-01,4
KT-1002-L,2026-09-02,2
KT-1003-S,2026-09-03,7
```

`backend/tests/fixtures/messy_exports/daily_store_summary.csv`:

```csv
Store,Date,Bills,Sales Amount
Alwal,2026-09-01,41,62500
Alwal,2026-09-02,38,57100
Pune,2026-09-01,29,44800
```

`backend/tests/fixtures/messy_exports/electronics_sales.csv`:

```csv
Model No,IMEI,Invoice Date,Qty,Sold Price,Customer Mobile
PX-200,356938035643809,2026-09-04,1,18999,9876543210
PX-300,490154203237518,2026-09-05,1,24999,9123456780
```

`backend/tests/fixtures/messy_exports/amount_only_sales.csv`:

```csv
SKU,Qty,Amount,Date
A-1,1,500,2026-09-01
A-2,1,700,2026-09-02
A-3,1,650,2026-09-03
```

`backend/tests/fixtures/messy_exports/expected.json`:

```json
{
  "pos_stock_balance.csv": {"mapping": {"sku": "Stock No", "available": "Closing Bal.Qty", "price": "Retail Price", "unit_cost": "Cost Price"}, "pending": 0, "unusable": false},
  "shopify_orders.csv": {"mapping": {"sku": "Lineitem sku", "quantity": "Lineitem quantity", "price": "Lineitem price", "timestamp": "Created at"}, "pending": 0, "unusable": false},
  "tally_sales_register.csv": {"mapping": {"quantity": "Qty", "price": "Rate", "revenue": "Amount", "timestamp": "Date"}, "pending": 0, "unusable": false},
  "distributor_stock.csv": {"mapping": {"sku": "Article", "available": "SOH", "price": "MRP"}, "pending": 0, "unusable": false},
  "pharma_batches.csv": {"mapping": {"sku": "Item Code", "available": "Stock Qty", "price": "MRP", "unit_cost": "Purchase Rate"}, "pending": 0, "unusable": false},
  "warehouse_ledger.csv": {"mapping": {}, "pending": 3, "unusable": false},
  "daily_store_summary.csv": {"mapping": {"revenue": "Sales Amount", "timestamp": "Date"}, "pending": 0, "unusable": true},
  "electronics_sales.csv": {"mapping": {"sku": "Model No", "quantity": "Qty", "price": "Sold Price", "timestamp": "Invoice Date"}, "pending": 0, "unusable": false},
  "amount_only_sales.csv": {"mapping": {"sku": "SKU", "quantity": "Qty", "timestamp": "Date"}, "pending": 1, "unusable": false}
}
```

- [ ] **Step 2: Write the test**

Create `backend/tests/test_messy_exports.py`:

```python
"""The pass mark: on made-up files shaped like real exports, no number column is mapped wrongly."""
import json
from pathlib import Path

import pytest

from app.services.integrations import import_plan as planner
from app.services.integrations.smart_import import _discover

FIXTURES = Path(__file__).parent / "fixtures" / "messy_exports"
EXPECTED = json.loads((FIXTURES / "expected.json").read_text(encoding="utf-8"))


def load(name):
    table, _, _ = _discover(name, (FIXTURES / name).read_bytes())
    return table, planner.understand(table.columns, table.records)


@pytest.mark.parametrize("name", sorted(EXPECTED))
def test_number_columns_and_item_codes_map_exactly_as_expected(name):
    table, understanding = load(name)
    labels = {c.id: c.label for c in table.columns}
    watched = planner.NUMBER_FIELDS | {"sku"}
    assert {f: labels[c] for f, c in understanding.mapping.items() if f in watched} == EXPECTED[name]["mapping"]


@pytest.mark.parametrize("name", sorted(EXPECTED))
def test_only_the_expected_columns_stay_unclear(name):
    assert len(load(name)[1].pending) == EXPECTED[name]["pending"]


@pytest.mark.parametrize("name", sorted(EXPECTED))
def test_usable_files_are_told_apart_from_summaries(name):
    table, understanding = load(name)
    destinations, _ = planner.rules_destinations(understanding.best_guess(), table.columns)
    assert (not destinations) == EXPECTED[name]["unusable"]


def test_personal_columns_are_found_in_the_samples():
    def personal(name):
        table, understanding = load(name)
        return {c.label for c in table.columns if c.id in understanding.personal}
    assert personal("shopify_orders.csv") == {"Email", "Billing Phone"}
    assert personal("electronics_sales.csv") == {"Customer Mobile"}
    assert personal("tally_sales_register.csv") == {"Party Name"}
```

- [ ] **Step 3: Run it and fix what it finds**

Run: `uv run pytest tests/test_messy_exports.py -q`

Treat a failure as a finding, in this order:
1. A number column mapped wrongly is a bug. Fix the code, never the expected file.
2. A file with more open columns than expected: add the missing common name to `_EXTRA` if it is a real export spelling, or lower the expected count only if a question genuinely helps and say so in the commit message.

Expected after fixes: PASS.

- [ ] **Step 4: Commit**

```bash
git add backend/tests/fixtures/messy_exports backend/tests/test_messy_exports.py backend/app/services/integrations/import_plan.py
git commit -m "test(import): measure column understanding on messy sample files

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/tests/fixtures/messy_exports backend/tests/test_messy_exports.py backend/app/services/integrations/import_plan.py
```

---

### Task 8: Verify the stage

**Files:** none.

- [ ] **Step 1: Run the backend suite for import and AI**

Run: `uv run pytest tests/test_smart_import.py tests/test_smart_import_api.py tests/test_import_plan.py tests/test_column_profiler.py tests/test_messy_exports.py tests/test_import_confirmation.py tests/test_ingestion_readiness.py tests/test_sku_period_sales_rls.py tests/llm/test_import_plan_task.py tests/llm/test_redwine_acceptance.py -q`
Expected: PASS.

- [ ] **Step 2: Run the frontend checks**

Run: `npm run typecheck && npm run lint && npm test`
Expected: PASS.

- [ ] **Step 3: Reconcile a real export locally**

If the Sai Balaji exports are on this machine, run them through the Browser pane on an isolated database, using the launcher from the `preview-launcher-env-isolation` memory. They must still reconcile to 38,419 stock units and 28,923 net period units. Do not copy the files into the repo. If they are not available, say so in the report rather than claiming this check ran.

- [ ] **Step 4: Report**

State the commands run and their real output, and list any check that was skipped.
