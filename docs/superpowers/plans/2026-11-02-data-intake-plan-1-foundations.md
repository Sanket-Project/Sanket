# Data Intake Agent, Plan 1: Foundations

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clear the dead ends in Smart Import (ambiguous dates, new items) and read every spreadsheet format customers actually export.

**Architecture:** `smart_import.py` keeps its plan → preview → confirm pipeline. The plan decision gains `date_order` and `allow_new_skus`, so answers travel as edits the server re-checks. `import_layout._read` sniffs bytes instead of trusting the extension, and gains readers for old Excel and HTML tables.

**Tech Stack:** Python 3.11+, FastAPI, xlrd (new), xlwt (test only), pytest with testcontainers, React, TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-02-data-intake-agent-design.md`

## Global Constraints

- Work on branch `feature/data-intake-agent`. Nothing is pushed or merged.
- Commit by explicit path: `git add <paths>` then `git commit -m "..." -- <paths>`. End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Backend tests need Docker Desktop running (testcontainers). Run them from `backend/` with `uv run pytest`. Pure tests with no database fixture run without Docker.
- Frontend commands run from `frontend/`.
- Never bypass RLS. Client data files are never committed.
- Icons come only from `@/components/ui/icons`.
- A failing row never becomes a zero, and nothing is written before Import is pressed.
- Match the dense style of `smart_import.py`. Do not reformat lines you are not changing.

---

### Task 1: Snapshot the pending work and branch

**Files:** none changed by hand.

- [ ] **Step 0: Check nobody else is working in this folder**

Other sessions share this checkout, and "Forecast dashboard redesign" has SKU board plans that are not built yet. Call `mcp__ccd_session_mgmt__list_sessions` and look for any session with `cwd` set to this folder and `isRunning: true`. The snapshot commits everything here and the next step changes the branch, so if one is running, **stop and ask the user**.

- [ ] **Step 1: Check nothing sensitive would be committed**

```bash
git status --short --untracked-files=all | grep -E '\.(xlsx|xlsm|xls|csv|tsv|env|pem|key|sqlite|dump)$'
git grep -n -I --untracked -E 'rzp_live_|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|BEGIN (RSA |EC )?PRIVATE KEY'
```

Expected: the first command lists only files you can explain (test fixtures, templates), the second prints nothing. If a client export, a `.env` file or a real key appears, **stop and ask the user**. Do not delete it and do not edit `.gitignore` without their approval.

- [ ] **Step 2: Snapshot everything on the current branch**

```bash
git branch --show-current
git add -A
git commit -m "chore: snapshot work in progress before data intake agent

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: first line prints `design/premium-minimal-pass-2`. The three deleted root PDFs are the user's own pending deletions and stay in the snapshot.

- [ ] **Step 3: Branch from the snapshot**

```bash
git switch -c feature/data-intake-agent
```

- [ ] **Step 4: Record the starting test state**

Run: `uv run pytest tests/test_smart_import.py tests/test_smart_import_api.py tests/test_import_plan.py tests/test_import_layout.py tests/test_import_confirmation.py -q`
Run from `frontend/`: `npx vitest run src/components/integrations`
Expected: all pass. If anything fails, report it to the user before starting Task 2, because those failures are not caused by this work.

---

### Task 2: Ask for a date order instead of refusing the file

**Files:**
- Modify: `backend/app/services/integrations/import_dates.py`
- Modify: `backend/app/services/integrations/smart_import.py`
- Test: `backend/tests/test_import_date_order.py` (create)
- Test: `backend/tests/test_smart_import.py`

**Interfaces:**
- Produces: `infer_date_order(rows: list[dict], column: str) -> str | None`. Plan decision key `date_order: "dmy" | "mdy" | None`. Evaluation key `date_review: {"count": int, "samples": [{"row", "value", "dmy", "mdy"}]} | None`.

- [ ] **Step 1: Write the failing tests**

Create `backend/tests/test_import_date_order.py`:

```python
from app.services.integrations.import_dates import infer_date_order


def rows(*values):
    return [{"d": value} for value in values]


def test_a_day_above_twelve_settles_the_order():
    assert infer_date_order(rows("03/04/2026", "25/04/2026"), "d") == "dmy"
    assert infer_date_order(rows("03/04/2026", "04/25/2026"), "d") == "mdy"


def test_dates_that_fit_both_orders_are_not_settled():
    assert infer_date_order(rows("03/04/2026", "05/04/2026"), "d") is None


def test_a_file_mixing_both_orders_is_not_settled():
    assert infer_date_order(rows("25/04/2026", "04/25/2026"), "d") is None


def test_non_numeric_dates_are_ignored():
    assert infer_date_order(rows("2026-04-03", "Jul 15, 2026"), "d") is None
```

Append to `backend/tests/test_smart_import.py`:

```python
DATED = b"SKU,Brand,Qty,Order Date\nA-1,Acme,2,03/04/2026\nA-2,Acme,1,05/04/2026\n"
SETTLED = b"SKU,Brand,Qty,Order Date\nA-1,Acme,2,03/04/2026\nA-2,Acme,1,25/04/2026\n"


async def test_ambiguous_dates_ask_for_an_order_and_import_with_it(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    ctx = await seed(app_role_db)
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("orders.csv", DATED)]))["files"][0]
    assert plan["date_review"]["count"] == 2
    assert plan["date_review"]["samples"][0]["dmy"] == "2026-04-03"
    with pytest.raises(ValueError, match="date order"):
        await confirm_plan(app_role_db, ctx, SECRET, "orders.csv", DATED, plan["plan_token"], plan["decision"])
    decision = {**plan["decision"], "date_order": "dmy"}
    await confirm_plan(app_role_db, ctx, SECRET, "orders.csv", DATED, plan["plan_token"], decision)
    assert str(await scalar(app_role_db, ctx, "SELECT min(sale_time)::date FROM historical_sales WHERE tenant_id=:t")) == "2026-04-03"


async def test_a_row_that_proves_the_order_means_no_question(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    ctx = await seed(app_role_db)
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("orders.csv", SETTLED)]))["files"][0]
    assert plan["date_review"] is None
    await confirm_plan(app_role_db, ctx, SECRET, "orders.csv", SETTLED, plan["plan_token"], plan["decision"])
    assert str(await scalar(app_role_db, ctx, "SELECT min(sale_time)::date FROM historical_sales WHERE tenant_id=:t")) == "2026-04-03"


async def test_unknown_date_order_is_refused(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    ctx = await seed(app_role_db)
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("orders.csv", DATED)]))["files"][0]
    with pytest.raises(ValueError, match="Invalid date order"):
        await confirm_plan(app_role_db, ctx, SECRET, "orders.csv", DATED, plan["plan_token"],
                           {**plan["decision"], "date_order": "ymd"})
```

- [ ] **Step 2: Run them and watch them fail**

Run: `uv run pytest tests/test_import_date_order.py tests/test_smart_import.py -k "date or order" -q`
Expected: FAIL. `infer_date_order` cannot be imported, and `plan["date_review"]` raises `KeyError`.

- [ ] **Step 3: Add `infer_date_order`**

Append to `backend/app/services/integrations/import_dates.py`:

```python
def infer_date_order(rows, column):
    """The one order every numeric date fits, when the rows themselves settle it."""
    viable = {"dmy", "mdy"}
    for row in rows:
        value = row.get(column)
        if not _NUMERIC.fullmatch(str(value or "").strip()):
            continue
        fits = set()
        for order in ("dmy", "mdy"):
            try:
                _interpret(value, order)
                fits.add(order)
            except ValueError:
                pass
        viable &= fits
    return viable.pop() if len(viable) == 1 else None
```

- [ ] **Step 4: Carry `date_order` through the decision**

In `backend/app/services/integrations/smart_import.py`, add the import:

```python
from app.services.integrations.import_dates import date_preview, infer_date_order, resolve_dates
```

Replace the first check in `_decision`:

```python
_DECISION_KEYS = {"destinations", "mapping", "transforms", "size_map", "period", "currency", "date_order"}
```

```python
    if not isinstance(raw, dict) or set(raw) - _DECISION_KEYS:
        raise ValueError("Unknown plan decision fields")
```

Add before the `return` of `_decision`:

```python
    date_order = raw.get("date_order")
    if date_order not in (None, "dmy", "mdy"):
        raise ValueError("Invalid date order")
```

and add `"date_order": date_order` to the returned dict.

- [ ] **Step 5: Resolve dates in the shared pipeline**

At the end of `_apply`, before the `return`:

```python
    if "sales" in decision["destinations"] and "timestamp" in mapping:
        order = decision["date_order"] or infer_date_order(records, mapping["timestamp"])
        if order:
            records = resolve_dates(records, mapping["timestamp"], order)
```

Add this helper after `_missing`:

```python
def _date_review(table, decision) -> dict | None:
    """Numeric dates that read differently day-first and month-first, when no row settles them."""
    column = decision["mapping"].get("timestamp")
    if "sales" not in decision["destinations"] or not column or decision["date_order"]:
        return None
    if infer_date_order(table.records, column):
        return None
    rows = date_preview(table.records, column, table.row_numbers)
    return {"count": len(rows), "samples": rows[:3]} if rows else None
```

Add `"date_review": _date_review(table, decision)` to the dict returned by `_evaluate`.

In `confirm_plan`, right after the `if not records:` check:

```python
    if "sales" in decision["destinations"]:
        records = resolve_dates(records, decision["mapping"]["timestamp"], None)
```

`_apply` has already rewritten settled dates as ISO, so this line refuses only dates still ambiguous.

- [ ] **Step 6: Run the tests**

Run: `uv run pytest tests/test_import_date_order.py tests/test_smart_import.py tests/test_smart_import_api.py -q`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add backend/app/services/integrations/import_dates.py backend/app/services/integrations/smart_import.py backend/tests/test_import_date_order.py backend/tests/test_smart_import.py
git commit -m "fix(import): let smart import choose a date order

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/import_dates.py backend/app/services/integrations/smart_import.py backend/tests/test_import_date_order.py backend/tests/test_smart_import.py
```

---

### Task 3: Confirm new items instead of stopping the import

**Files:**
- Modify: `backend/app/services/integrations/smart_import.py`
- Test: `backend/tests/test_smart_import.py`

**Interfaces:**
- Consumes: `_load_sku_map`, `_resolve_sku_codes`, `map_product_row` from `file_import`.
- Produces: plan decision key `allow_new_skus: True | False | None`. Evaluation key `new_items: {"count": int, "sample": list[str], "needs_confirmation": bool}`. `_evaluate(table, decision, rules_identity, known)` and `_apply(table, decision, rules_identity, known)` both gain `known: dict[str, UUID]`.

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/test_smart_import.py`:

```python
STOCK_ONLY = b"SKU,Available Stock\nNEW-1,4\nNEW-2,6\n"
PERIOD_ONLY = workbook({"Sheet1": [
    [LETTERHEAD] * 2, ["Stock No", "Sales Qty"], ["NEW-1", 3], ["NEW-2", 5],
]})


async def test_new_items_stop_until_the_user_says_add_them(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    ctx = await seed(app_role_db)
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("stock.csv", STOCK_ONLY)]))["files"][0]
    assert plan["decision"]["destinations"] == ["inventory"]
    assert plan["new_items"] == {"count": 2, "sample": ["NEW-1", "NEW-2"], "needs_confirmation": True}
    with pytest.raises(ValueError, match="2 new items"):
        await confirm_plan(app_role_db, ctx, SECRET, "stock.csv", STOCK_ONLY, plan["plan_token"], plan["decision"])
    decision = {**plan["decision"], "allow_new_skus": True}
    result = await confirm_plan(app_role_db, ctx, SECRET, "stock.csv", STOCK_ONLY, plan["plan_token"], decision)
    assert result["destinations"]["inventory"]["inventory_rows"] == 2
    assert await scalar(app_role_db, ctx, "SELECT count(*) FROM skus WHERE tenant_id=:t") == 2


async def test_leaving_new_items_out_imports_only_known_items(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    ctx = await seed(app_role_db)
    first = (await plan_files(app_role_db, None, ctx, SECRET, [("stock.csv", STOCK_ONLY)]))["files"][0]
    await confirm_plan(app_role_db, ctx, SECRET, "stock.csv", STOCK_ONLY, first["plan_token"],
                       {**first["decision"], "allow_new_skus": True})
    content = STOCK_ONLY + b"NEW-3,9\n"
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("stock.csv", content)]))["files"][0]
    assert plan["new_items"]["count"] == 1
    decision = {**plan["decision"], "allow_new_skus": False}
    result = await confirm_plan(app_role_db, ctx, SECRET, "stock.csv", content, plan["plan_token"], decision)
    assert result["destinations"]["inventory"]["inventory_rows"] == 2
    assert await scalar(app_role_db, ctx, "SELECT count(*) FROM skus WHERE tenant_id=:t") == 2


async def test_a_catalogue_file_creates_items_without_asking(app_role_db):
    from app.services.integrations.smart_import import plan_files
    ctx = await seed(app_role_db)
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("stock.csv", STOCK)]))["files"][0]
    assert plan["new_items"]["needs_confirmation"] is False


async def test_period_totals_for_new_items_need_the_same_ok(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    ctx = await seed(app_role_db)
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("gp.xlsx", PERIOD_ONLY)]))["files"][0]
    assert plan["decision"]["destinations"] == ["period_sales"]
    with pytest.raises(ValueError, match="2 new items"):
        await confirm_plan(app_role_db, ctx, SECRET, "gp.xlsx", PERIOD_ONLY, plan["plan_token"], plan["decision"])
    result = await confirm_plan(app_role_db, ctx, SECRET, "gp.xlsx", PERIOD_ONLY, plan["plan_token"],
                                {**plan["decision"], "allow_new_skus": True})
    assert result["destinations"]["period_sales"]["period_rows"] == 2
```

- [ ] **Step 2: Run them and watch them fail**

Run: `uv run pytest tests/test_smart_import.py -k "new_items or period_totals" -q`
Expected: FAIL with `KeyError: 'new_items'`.

- [ ] **Step 3: Accept the answer in the decision**

Add `"allow_new_skus"` to `_DECISION_KEYS`. Add to `_decision`, before the `return`:

```python
    allow_new = raw.get("allow_new_skus")
    if allow_new is not None and type(allow_new) is not bool:
        raise ValueError("New item choice must be true, false or empty")
```

and add `"allow_new_skus": allow_new` to the returned dict.

- [ ] **Step 4: Work out which items are new**

Extend the `file_import` import in `smart_import.py` with `_resolve_sku_codes` and `map_product_row`. Add this helper above `_apply`:

```python
def _codes(records, mapping) -> list[str]:
    """Each row's item code, resolved the way the importers derive it from a SKU or a name."""
    identity = {f: c for f, c in mapping.items() if f in ("sku", "name")}
    rows = []
    for record in records:
        try:
            rows.append({"_sku_code": map_product_row(record, identity)["_sku_code"]})
        except ValueError:
            rows.append({"_sku_code": ""})
    return rows


def _new_items(records, decision, known) -> dict:
    """Item codes this import would add, and whether the user must approve them."""
    rows = [row for row in _codes(records, decision["mapping"]) if row["_sku_code"]]
    _resolve_sku_codes(rows, known)
    codes = sorted({row["_sku_code"] for row in rows} - set(known))
    return {"count": len(codes), "sample": codes[:5],
            "needs_confirmation": bool(codes) and "products" not in decision["destinations"]}
```

- [ ] **Step 5: Leave new items out when the user says so**

Change the `_apply` signature to `def _apply(table, decision, rules_identity, known):` and add this immediately after the date block from Task 2:

```python
    if decision["allow_new_skus"] is False and "products" not in decision["destinations"]:
        rows = _codes(records, mapping)
        _resolve_sku_codes([row for row in rows if row["_sku_code"]], known)
        kept = []
        for record, row in zip(records, rows, strict=True):
            if row["_sku_code"] in known:
                kept.append(record)
            elif row["_sku_code"]:
                exclusions.append({"row": row["_sku_code"], "reason": "new_item"})
        records = kept
```

- [ ] **Step 6: Report new items in preview**

Replace `_evaluate`:

```python
def _evaluate(table, decision, rules_identity, known) -> dict:
    """Preview a decision. Bad values are reported as problems here; confirm refuses them."""
    new_items = {"count": 0, "sample": [], "needs_confirmation": False}
    try:
        records, item_rows, exclusions, conflicts, codes = _apply(table, decision, rules_identity, known)
        new_items = _new_items(records, decision, known)
        problems = []
    except ValueError as exc:
        records, item_rows, exclusions, conflicts, codes = [], 0, [], 0, []
        problems = [str(exc)]
    preview = _preview(table, records, item_rows, decision, exclusions, conflicts)
    return {"preview": preview, "exclusions": exclusions[:_LISTED_EXCLUSIONS], "size_codes": codes,
            "missing": _missing(decision), "problems": problems, "new_items": new_items,
            "date_review": _date_review(table, decision)}
```

- [ ] **Step 7: Load known items once per request**

`plan_files` and `preview_plan` load the map in the session they already open, and pass it down:

```python
    async with db.session(str(ctx.tenant_id)) as session:
        await _member(session, ctx)
        known = await _load_sku_map(session, ctx.tenant_id)
```

Change `_plan_one` to `async def _plan_one(ai, ctx, secret, filename, content, known):`, update its call in `plan_files`, and pass `known` to its `_evaluate` call. In `preview_plan`, call `_evaluate(table, decision, _rules_identity(table), known)`.

- [ ] **Step 8: Enforce it at confirm**

Change `_write_period` to take `allow_new` and pass it on:

```python
async def _write_period(session, ctx: AIContext, records, mapping, period, currency, allow_new) -> dict:
```

```python
        sku_id = await _get_or_create_sku(session, ctx.tenant_id, ctx.industry, sku, sku_map, product_id,
                                          currency=currency, allow_new=allow_new)
```

Replace the top of `confirm_plan`, up to and including the start of the session block:

```python
async def confirm_plan(db, ctx: AIContext, secret, filename, content, token, raw_decision) -> dict:
    table, decision = await run_in_threadpool(_verified, ctx, secret, filename, content, token, raw_decision)
    if not decision["destinations"]:
        raise ValueError("Choose at least one destination for this file")
    missing = {d: m for d, m in _missing(decision).items() if m}
    if missing:
        raise ValueError("Map required fields first: " + "; ".join(f"{d}: {', '.join(m)}" for d, m in missing.items()))
    headers = [c.id for c in table.columns] + list(DERIVED)
    results = {}
    async with db.session(str(ctx.tenant_id)) as session:
        await _member(session, ctx, writing=True)
        known = await _load_sku_map(session, ctx.tenant_id)
        records, _, exclusions, _, _ = _apply(table, decision, _rules_identity(table), known)
        if not records:
            raise ValueError("No item rows left to import")
        if "sales" in decision["destinations"]:
            records = resolve_dates(records, decision["mapping"]["timestamp"], None)
        new_items = _new_items(records, decision, known)
        if new_items["needs_confirmation"] and decision["allow_new_skus"] is not True:
            raise ValueError(f"{new_items['count']} new items need your OK before they join the catalogue")
```

In the destination loop, pass the answer to both writers:

```python
                results[destination] = await _write_period(session, ctx, records, mapping, decision["period"],
                                                            decision["currency"], decision["allow_new_skus"] is True)
```

```python
            stats = await import_rows(db=_BoundDB(session), tenant_id=ctx.tenant_id, industry=ctx.industry,
                                      kind=destination, headers=headers, records=rows, column_mapping=mapping,
                                      currency=decision["currency"], allow_new_skus=decision["allow_new_skus"] is True)
```

Delete the `resolve_dates` lines that Task 2 added after the old `if not records:` check, because the block above replaces them.

- [ ] **Step 9: Run the tests**

Run: `uv run pytest tests/test_smart_import.py tests/test_smart_import_api.py -q`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add backend/app/services/integrations/smart_import.py backend/tests/test_smart_import.py
git commit -m "fix(import): confirm new items instead of stopping the import

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/smart_import.py backend/tests/test_smart_import.py
```

---

### Task 4: Read old Excel, disguised files and other encodings

**Files:**
- Modify: `backend/pyproject.toml`, `backend/uv.lock`
- Modify: `backend/app/services/integrations/import_layout.py`
- Modify: `backend/app/services/integrations/smart_import.py`
- Test: `backend/tests/test_import_file_formats.py` (create)

**Interfaces:**
- Produces: `decode_text(content: bytes) -> tuple[str, bool]` (text, needed the Windows-1252 fallback). `read_warnings(content: bytes) -> list[str]`. `_read` accepts `.xls`.

- [ ] **Step 1: Add the dependencies**

```bash
uv add "xlrd>=2.0.1"
uv add --dev "xlwt>=1.3.0"
```

Expected: `pyproject.toml` lists `xlrd` under dependencies and `xlwt` under `[dependency-groups] dev`. xlwt is only used to build test files.

- [ ] **Step 2: Write the failing tests**

Create `backend/tests/test_import_file_formats.py`:

```python
import io
from datetime import datetime

import pytest
import xlwt

from app.services.integrations.import_layout import _read, decode_text, discover_tables, read_warnings


def legacy_xls(rows, sheet="Stock"):
    book = xlwt.Workbook()
    page = book.add_sheet(sheet)
    date_style = xlwt.easyxf(num_format_str="DD/MM/YYYY")
    for r, row in enumerate(rows):
        for c, value in enumerate(row):
            page.write(r, c, value, date_style if isinstance(value, datetime) else xlwt.Style.default_style)
    stream = io.BytesIO()
    book.save(stream)
    return stream.getvalue()


def test_old_excel_keeps_numbers_as_numbers():
    sheets = _read("stock.xls", legacy_xls([["SKU", "Available Stock"], ["A-1", 5], ["A-2", 7.5]]))
    assert sheets[0][0] == "Stock"
    assert sheets[0][1] == [["SKU", "Available Stock"], ["A-1", 5], ["A-2", 7.5]]


def test_old_excel_dates_stay_dates_and_blanks_stay_blank():
    rows = _read("sales.xls", legacy_xls([["SKU", "Date", "Note"], ["A-1", datetime(2026, 4, 3), ""]]))[0][1]
    assert rows[1] == ["A-1", datetime(2026, 4, 3), None]


def test_old_excel_flows_into_table_discovery():
    tables = discover_tables("stock.xls", legacy_xls([["SKU", "Available Stock"], ["A-1", 5]]), "inventory")
    assert tables[0].mapping == {"sku": "c1", "available": "c2"}


def test_html_saved_as_xls_is_read():
    content = (b"<html><body><table><tr><td colspan='2'>Stock report</td></tr>"
               b"<tr><th>SKU</th><th>Qty</th></tr><tr><td>A-1</td><td>4</td></tr></table></body></html>")
    assert _read("report.xls", content)[0][1] == [["Stock report", ""], ["SKU", "Qty"], ["A-1", "4"]]


def test_text_saved_as_xls_is_read():
    assert _read("report.xls", b"SKU\tQty\nA-1\t4\n")[0][1] == [["SKU", "Qty"], ["A-1", "4"]]


def test_zip_workbook_named_xls_is_read():
    from test_import_layout import workbook
    assert _read("report.xls", workbook({"Sheet1": [["SKU", "Qty"], ["A-1", 4]]}))[0][1][1] == ["A-1", 4]


def test_xml_spreadsheet_gets_a_clear_message():
    content = b'<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"></Workbook>'
    with pytest.raises(ValueError, match="save it as .xlsx"):
        _read("report.xls", content)


def test_corrupt_old_excel_is_a_readable_error():
    with pytest.raises(ValueError, match="Invalid Excel workbook"):
        _read("report.xls", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 64)


@pytest.mark.parametrize("encoded", ["SKU,Qty\nA-1,4\n".encode("utf-16"), "SKU,Qty\nA-1,4\n".encode("utf-8-sig")])
def test_utf16_and_bom_csv_are_read(encoded):
    assert _read("report.csv", encoded)[0][1] == [["SKU", "Qty"], ["A-1", "4"]]


def test_windows_encoded_csv_is_read_with_a_warning():
    content = "SKU,Item\nA-1,Café\n".encode("cp1252")
    assert _read("report.csv", content)[0][1][1] == ["A-1", "Café"]
    assert decode_text(content) == ("SKU,Item\nA-1,Café\n", True)
    assert read_warnings(content)
    assert read_warnings(b"SKU,Qty\nA-1,4\n") == []


def test_a_table_breaking_control_byte_is_a_readable_error():
    with pytest.raises(ValueError, match="could not be read"):
        _read("report.csv", b"SKU,Qty\nA-1\x00,4\n")


def test_unknown_extensions_name_what_is_accepted():
    with pytest.raises(ValueError, match="XLS"):
        _read("report.pdf", b"%PDF-1.7")
```

- [ ] **Step 3: Run them and watch them fail**

Run: `uv run pytest tests/test_import_file_formats.py -q`
Expected: FAIL with `ImportError` for `decode_text`.

- [ ] **Step 4: Split `_read` by format**

In `backend/app/services/integrations/import_layout.py`, update the imports:

```python
from html.parser import HTMLParser

from app.services.integrations.file_limits import MAX_CELLS, MAX_COLUMNS, bounded_rows, validate_size, validate_workbook
```

Move the body of today's `if suffix in {"xlsx", "xlsm"}:` branch, unchanged, into `def _read_xlsx(content: bytes):`. Move the text half of `_read` into `_read_text`. Then replace `_read`:

```python
_OLE2 = b"\xd0\xcf\x11\xe0"
_ZIP = b"PK\x03\x04"


def decode_text(content: bytes) -> tuple[str, bool]:
    """Decoded text, and whether it needed the Windows-1252 fallback."""
    if content.startswith((b"\xff\xfe", b"\xfe\xff")):
        return content.decode("utf-16"), False
    try:
        return content.decode("utf-8-sig"), False
    except UnicodeDecodeError:
        return content.decode("cp1252", errors="replace"), True


def read_warnings(content: bytes) -> list[str]:
    """Reading caveats worth showing. Binary workbooks have none."""
    if content.startswith((_OLE2, _ZIP)) or not decode_text(content)[1]:
        return []
    return ["This file is not saved as UTF-8, so some special characters may look wrong."]


def _read_text(content: bytes, suffix: str):
    text, _ = decode_text(content)
    try:
        delimiter = "\t" if suffix == "tsv" else csv.Sniffer().sniff(text[:8192], delimiters=",;\t|").delimiter
    except csv.Error:
        delimiter = "\t" if suffix == "tsv" else ","
    rows = []
    try:
        for row in bounded_rows(csv.reader(io.StringIO(text), delimiter=delimiter)):
            rows.append([cell.strip() for cell in row])
    except csv.Error as exc:
        raise ValueError("This file could not be read as a table") from exc
    return [("CSV", rows, [], set())]


def _xls_cell(cell, datemode):
    import xlrd
    if cell.ctype in (xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK, xlrd.XL_CELL_ERROR):
        return None
    if cell.ctype == xlrd.XL_CELL_DATE:
        return xlrd.xldate_as_datetime(cell.value, datemode)
    if cell.ctype == xlrd.XL_CELL_BOOLEAN:
        return bool(cell.value)
    if cell.ctype == xlrd.XL_CELL_NUMBER and cell.value == int(cell.value):
        return int(cell.value)
    return (cell.value.strip() or None) if isinstance(cell.value, str) else cell.value


def _read_xls(content: bytes):
    """Old binary Excel. Merged cells are not reported, so no forward-fill warnings apply."""
    import xlrd
    try:
        book = xlrd.open_workbook(file_contents=content, on_demand=True, logfile=io.StringIO())
        if book.nsheets > 20:
            raise ValueError("Workbook exceeds 20 sheets")
        result, cells = [], 0
        for index in range(book.nsheets):
            sheet = book.sheet_by_index(index)
            if sheet.ncols > MAX_COLUMNS:
                raise ValueError("Table exceeds 200 columns")
            cells += sheet.nrows * sheet.ncols
            if cells > MAX_CELLS:
                raise ValueError("Workbook exceeds 3,000,000 examined cells")
            rows = [[_xls_cell(cell, book.datemode) for cell in sheet.row(r)] for r in range(sheet.nrows)]
            result.append((sheet.name, rows, [], set()))
            book.unload_sheet(index)
        return result
    except (xlrd.XLRDError, xlrd.compdoc.CompDocError, AssertionError, IndexError, struct.error) as exc:
        raise ValueError("Invalid Excel workbook") from exc


class _HtmlTables(HTMLParser):
    """Tables from an HTML report. A cell spanning columns keeps its place with blanks."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables, self.row, self.cell, self.span = [], None, None, 1

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            self.tables.append([])
        elif tag == "tr" and self.tables:
            self.row = []
        elif tag in ("td", "th") and self.row is not None:
            raw = dict(attrs).get("colspan") or "1"
            self.cell, self.span = [], min(int(raw), MAX_COLUMNS) if raw.isdigit() and int(raw) > 0 else 1

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.cell is not None:
            self.row.extend([" ".join("".join(self.cell).split())] + [""] * (self.span - 1))
            self.cell = None
        elif tag == "tr" and self.row is not None:
            if self.row:
                self.tables[-1].append(self.row)
            self.row = None

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)


def _read_html(content: bytes):
    parser = _HtmlTables()
    parser.feed(decode_text(content)[0])
    tables = [list(bounded_rows(rows)) for rows in parser.tables if rows]
    if not tables:
        raise ValueError("No data table found in this file")
    return [(f"Table {i}", rows, [], set()) for i, rows in enumerate(tables, 1)]


def _read(filename: str, content: bytes):
    validate_size(content)
    suffix = filename.rsplit(".", 1)[-1].lower()
    if suffix in {"xlsx", "xlsm"}:
        return _read_xlsx(content)
    if suffix == "xls":
        # POS tools often save text, HTML or a modern workbook under an old name.
        if content.startswith(_OLE2):
            return _read_xls(content)
        if content.startswith(_ZIP):
            return _read_xlsx(content)
        head = decode_text(content)[0][:4096].lstrip().lower()
        if head.startswith("<?xml") and "office:spreadsheet" in head:
            raise ValueError("This file is an XML spreadsheet. Open it in Excel and save it as .xlsx")
        if "<table" in head or head.startswith(("<html", "<!doctype html")):
            return _read_html(content)
    elif suffix not in {"csv", "tsv", "txt"}:
        raise ValueError("Use CSV, TSV, XLS or XLSX")
    return _read_text(content, suffix)
```

Add `import struct` to the module imports. `validate_size` raises the same two messages the old checks raised.

- [ ] **Step 5: Run the tests**

Run: `uv run pytest tests/test_import_file_formats.py tests/test_import_layout.py -q`
Expected: PASS. If `test_corrupt_old_excel_is_a_readable_error` raises a different xlrd exception type, add that exception to the `except` tuple in `_read_xls`.

- [ ] **Step 6: Show the encoding warning**

In `smart_import.py`, in the dict `_plan_one` returns, replace `"warnings": table.warnings[:50]` with:

```python
            "warnings": (import_layout.read_warnings(content) + table.warnings)[:50],
```

- [ ] **Step 7: Run the smart import tests**

Run: `uv run pytest tests/test_smart_import.py tests/test_smart_import_api.py -q`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add backend/pyproject.toml backend/uv.lock backend/app/services/integrations/import_layout.py backend/app/services/integrations/smart_import.py backend/tests/test_import_file_formats.py
git commit -m "feat(import): read old Excel, disguised files and non-UTF-8 text

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/pyproject.toml backend/uv.lock backend/app/services/integrations/import_layout.py backend/app/services/integrations/smart_import.py backend/tests/test_import_file_formats.py
```

---

### Task 5: Let the user answer both questions on the card

Plan 3 replaces these controls with the question steps. They exist so that this stage ships with no dead end.

**Files:**
- Modify: `frontend/src/api/integrations.ts`
- Modify: `frontend/src/components/integrations/SmartImport.tsx`
- Test: `frontend/src/components/integrations/SmartImport.test.tsx`

**Interfaces:**
- Consumes: evaluation keys `date_review` and `new_items`, decision keys `date_order` and `allow_new_skus` from Tasks 2 and 3.

- [ ] **Step 1: Write the failing tests**

Append to `SmartImport.test.tsx`:

```tsx
async function planOne(overrides: Record<string, unknown>) {
  api.planImport.mockResolvedValue({ files: [{ ...stock, ...overrides }] });
  const { container } = render(<SmartImport />);
  await userEvent.upload(container.querySelector('input[type="file"]')!, [new File(["a"], "stock.csv")]);
  return screen.findByRole("region", { name: "stock.csv" });
}

it("waits for a date order before importing ambiguous dates", async () => {
  const card = await planOne({ date_review: { count: 2, samples: [{ row: 2, value: "03/04/2026", dmy: "2026-04-03", mdy: "2026-03-04" }] } });
  const importButton = within(card).getByRole("button", { name: "Import this file" });
  expect(importButton).toBeDisabled();
  expect(card).toHaveTextContent("03/04/2026");
  await userEvent.selectOptions(within(card).getByLabelText("How to read these dates"), "dmy");
  expect(importButton).toBeEnabled();
  await userEvent.click(importButton);
  await waitFor(() => expect(api.confirmPlan).toHaveBeenCalled());
  expect(api.confirmPlan.mock.calls[0][2]).toMatchObject({ date_order: "dmy" });
});

it("waits for an answer about new items", async () => {
  const card = await planOne({ new_items: { count: 2, sample: ["NEW-1", "NEW-2"], needs_confirmation: true } });
  const importButton = within(card).getByRole("button", { name: "Import this file" });
  expect(importButton).toBeDisabled();
  expect(card).toHaveTextContent("NEW-1");
  await userEvent.selectOptions(within(card).getByLabelText("New items in this file"), "add");
  expect(importButton).toBeEnabled();
  await userEvent.click(importButton);
  await waitFor(() => expect(api.confirmPlan).toHaveBeenCalled());
  expect(api.confirmPlan.mock.calls[0][2]).toMatchObject({ allow_new_skus: true });
});

it("shows reading warnings", async () => {
  const card = await planOne({ warnings: ["This file is not saved as UTF-8, so some special characters may look wrong."] });
  expect(card).toHaveTextContent("not saved as UTF-8");
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run src/components/integrations/SmartImport.test.tsx`
Expected: the three new tests FAIL, with the first unable to find a disabled Import button.

- [ ] **Step 3: Extend the API types**

In `frontend/src/api/integrations.ts`, add to `PlanDecision`:

```ts
  date_order?: "dmy" | "mdy" | null;
  allow_new_skus?: boolean | null;
```

and to `PlanEvaluation`:

```ts
  /** Dates that read differently day-first and month-first, when no row settles them. */
  date_review?: { count: number; samples: { row: number; value: string; dmy: string; mdy: string }[] } | null;
  /** Item codes this import would add. */
  new_items?: { count: number; sample: string[]; needs_confirmation: boolean };
```

- [ ] **Step 4: Gate the Import button**

In `SmartImport.tsx`, replace `ready`:

```tsx
function ready(card: Card) {
  const { decision, evaluation } = card;
  return decision.destinations.length > 0 && !card.result && !evaluation.problems?.length
    && Object.values(evaluation.missing).every((m) => !m?.length)
    && (!evaluation.date_review || !!decision.date_order)
    && (!evaluation.new_items?.needs_confirmation || decision.allow_new_skus != null);
}
```

- [ ] **Step 5: Add the two controls and the warnings**

Accept the new types in the file input, and update the drop hint:

```tsx
      <span className="text-xs text-content-subtle">CSV or Excel, old or new · up to 20 MB each · each file is planned on its own</span>
      <input id={inputId} ref={input} type="file" multiple accept=".csv,.tsv,.txt,.xls,.xlsx,.xlsm" className="sr-only"
```

In `PlanCard`, add above the `Update preview` row, after the `missing` alert:

```tsx
      {evaluation.date_review && <div className="rounded-xl border border-line-strong bg-surface p-3 text-xs">
        <Select label="How to read these dates" value={decision.date_order ?? ""}
          onChange={(e) => onEdit({ date_order: (e.target.value || null) as PlanDecision["date_order"] })}>
          <option value="">Choose one</option>
          <option value="dmy">Day first, like {evaluation.date_review.samples[0]?.value} = {evaluation.date_review.samples[0]?.dmy}</option>
          <option value="mdy">Month first, like {evaluation.date_review.samples[0]?.value} = {evaluation.date_review.samples[0]?.mdy}</option>
        </Select>
        <p className="mt-1 text-content-subtle">{evaluation.date_review.count} dates could be read either way, for example {evaluation.date_review.samples[0]?.value}.</p>
      </div>}
      {evaluation.new_items?.needs_confirmation && <div className="rounded-xl border border-line-strong bg-surface p-3 text-xs">
        <Select label="New items in this file"
          value={decision.allow_new_skus == null ? "" : decision.allow_new_skus ? "add" : "skip"}
          onChange={(e) => onEdit({ allow_new_skus: e.target.value === "" ? null : e.target.value === "add" })}>
          <option value="">Choose one</option>
          <option value="add">Add them to my catalogue</option>
          <option value="skip">Leave those rows out</option>
        </Select>
        <p className="mt-1 text-content-subtle">{evaluation.new_items.count} items are not in your catalogue yet, for example {evaluation.new_items.sample.slice(0, 3).join(", ")}. Check for spelling differences before adding them.</p>
      </div>}
      {plan.warnings.map((warning) => <p key={warning} className="flex gap-2 text-xs"><AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0" /><span>{warning}</span></p>)}
```

In the excluded rows drawer, handle the new reason:

```tsx
          <ul className="t-body space-y-1">{evaluation.exclusions.map((e) => <li key={e.row}>{e.reason === "new_item" ? `${e.row}: new item left out` : `Row ${e.row}: ${EXCLUSION[e.reason] ?? e.reason}`}</li>)}</ul>
```

In `frontend/src/api/integrations.ts`, widen the exclusion row type on `PlanEvaluation` so it can hold an item code. Leave the other `exclusions` type in that file alone:

```ts
  exclusions: { row: number | string; reason: string }[];
```

- [ ] **Step 6: Run the tests and type checks**

Run: `npx vitest run src/components/integrations/SmartImport.test.tsx`
Run: `npm run typecheck`
Expected: PASS. Existing fixtures have no `new_items` or `date_review`, and the optional types keep them valid.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/api/integrations.ts frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
git commit -m "feat(import): answer date order and new items on the card

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/api/integrations.ts frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
```

---

### Task 6: Verify the stage

**Files:** none.

- [ ] **Step 1: Run the import tests in full**

Run: `uv run pytest tests/test_smart_import.py tests/test_smart_import_api.py tests/test_import_plan.py tests/test_import_layout.py tests/test_import_confirmation.py tests/test_import_date_order.py tests/test_import_file_formats.py tests/test_ingestion_readiness.py -q`
Expected: PASS.

- [ ] **Step 2: Run the frontend checks**

Run: `npm run typecheck && npm run lint && npm test`
Expected: PASS.

- [ ] **Step 3: Check it in the running app**

Use the Browser pane with the isolated launcher pattern from the `preview-launcher-env-isolation` memory. Do not write to the main dev database. Upload a stock CSV with a new item and a sales CSV with `03/04/2026` dates, and confirm each reaches Import after its one answer. Then upload an `.xls` file and a UTF-16 CSV, and confirm both produce a card.

- [ ] **Step 4: Report**

State the commands run and their real output. List anything skipped. Do not call the stage finished on an unrun check.
