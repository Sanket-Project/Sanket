# Data Intake Agent, Plan 3: The Report Card

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show each file as a plain report: what we'll use, what we left out and why, and one question at a time when we're unsure. Remember the answers for next time.

**Architecture:** A new pure module, `import_report.py`, turns an `Understanding`, a decision and an evaluation into a report of closed codes. All wording lives in the frontend, so text inside a customer's file can never become something the agent says. An answer is a patch to the plan decision, which the server re-checks on preview. Answers are saved in `import_mapping_profiles` under a new `plan` kind.

**Tech Stack:** Python 3.11+, Alembic, pytest, React, TypeScript, Tailwind, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-02-data-intake-agent-design.md`

**Depends on:** Plans 1 and 2, including `Understanding`, `_understood`, `_workspace_names`, `_evaluate(table, decision, rules_identity, known, understanding)`, and `_verified` returning `(table, decision, claims)`.

## Global Constraints

- Work on branch `feature/data-intake-agent`. Nothing is pushed or merged.
- Commit by explicit path: `git add <paths>` then `git commit -m "..." -- <paths>`. End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Backend tests need Docker Desktop running. Run them from `backend/` with `uv run pytest`. Frontend commands run from `frontend/`.
- Migrations need `MIGRATION_DATABASE_URL`, and tests run the real chain. The current head is `0042`.
- Reports hold closed codes, never sentences. No text from a file or an AI answer is rendered as an instruction.
- At most 5 questions per file. `date_order` and `new_items` are always asked when they apply.
- Saved formats hold configuration only, never rows.
- Icons come only from `@/components/ui/icons`. Colours come from tokens.
- Copy is plain, short and specific. No jargon such as "SKU mapping" in the report itself.

---

### Task 1: Build the report

**Files:**
- Create: `backend/app/services/integrations/import_report.py`
- Test: `backend/tests/test_import_report.py` (create)

**Interfaces:**
- Consumes: `Understanding`, `planner.REQUIRED`, `planner.NUMBER_FIELDS`, `tx.parse_variant`, `normalize_size`.
- Produces: `build_report(columns, records, decision, understanding, evaluation, unusable_reason) -> dict` with keys `status`, `used`, `left_out`, `questions`, `notes`. `MAX_QUESTIONS = 5`.

- [ ] **Step 1: Write the failing tests**

Create `backend/tests/test_import_report.py`:

```python
from app.services.integrations import import_plan as planner
from app.services.integrations.import_layout import PhysicalColumn
from app.services.integrations.import_report import MAX_QUESTIONS, build_report


def setup(labels, rows, kinds=None):
    columns = [PhysicalColumn(f"c{i+1}", label, label) for i, label in enumerate(labels)]
    for column, kind in zip(columns, kinds or [], strict=False):
        column.kind = kind
    return columns, [dict(zip([c.id for c in columns], row, strict=True)) for row in rows]


def decide(mapping, destinations=("inventory",), **extra):
    return {"destinations": list(destinations), "mapping": mapping, "transforms": {"parse_variant": False, "group_pieces": False},
            "size_map": {}, "period": None, "currency": None, "date_order": None, "allow_new_skus": None,
            "skipped": [], "remember": True, **extra}


def evaluated(**extra):
    return {"missing": {}, "problems": [], "date_review": None,
            "new_items": {"count": 0, "sample": [], "needs_confirmation": False}, **extra}


def report_for(columns, records, decision=None, evaluation=None, reason=None, **kwargs):
    understanding = planner.understand(columns, records, **kwargs)
    decision = decision or decide(dict(understanding.mapping))
    return build_report(columns, records, decision, understanding, evaluation or evaluated(), reason)


def left(report):
    return {item["label"]: item for item in report["left_out"]}


def test_used_columns_say_how_they_were_recognised():
    columns, records = setup(("SKU", "Available Stock"), [("A-1", 4)])
    report = report_for(columns, records)
    assert report["used"] == [
        {"column_id": "c1", "label": "SKU", "field": "sku", "source": "alias"},
        {"column_id": "c2", "label": "Available Stock", "field": "available", "source": "alias"}]
    assert report["status"] == "ready"


def test_a_column_the_user_mapped_by_hand_is_marked_as_theirs():
    columns, records = setup(("SKU", "Available Stock", "Season"), [("A-1", 4, "Summer")])
    understanding = planner.understand(columns, records)
    decision = decide({**understanding.mapping, "brand": "c3"})
    report = build_report(columns, records, decision, understanding, evaluated(), None)
    assert report["used"][-1]["source"] == "user"


def test_every_unused_column_gets_a_reason():
    columns, records = setup(
        ("SKU", "Available Stock", "GST %", "Customer Phone", "Stock Code Copy", "Notes", "Batch No", "Weight"),
        [("A-1", 4, "5", "9876543210", "A-1", None, "B1", "n/a"),
         ("A-2", 5, "12", "9123456780", "A-2", None, "B2", "12"),
         ("A-3", 6, "5", "9988776655", "A-3", None, "B3", "13"),
         ("A-4", 7, "5", "9988776654", "A-4", None, "B4", "14")],
        kinds=["text", "integer", "integer", "text", "text", "unknown", "text", "integer"])
    items = left(report_for(columns, records))
    assert items["GST %"]["reason"] == "not_needed"
    assert items["Customer Phone"]["reason"] == "personal_details"
    assert items["Stock Code Copy"]["reason"] == "duplicate_of"
    assert items["Stock Code Copy"]["related_column_id"] == "c1"
    assert items["Notes"]["reason"] == "mostly_blank"
    assert items["Batch No"]["reason"] == "not_stored_yet"
    assert items["Weight"]["reason"] == "unreadable_values"
    assert items["Weight"]["fix"] == {"kind": "instruction", "code": "clean_numbers"}


def test_a_combined_variant_column_offers_a_one_click_split():
    columns, records = setup(("SKU", "Available Stock", "Variant Info"),
                             [("A-1", 4, "KURTA - BLUE - XL"), ("A-2", 5, "KURTA - RED - M")])
    fix = left(report_for(columns, records))["Variant Info"]["fix"]
    assert fix["kind"] == "action"
    assert fix["code"] == "split_variant"
    assert fix["patch"] == {"mapping": {"description": "c3", "size": "x_size", "color": "x_colour"},
                            "transforms": {"parse_variant": True}}


def test_an_unclear_column_becomes_a_question_with_samples_and_a_best_guess():
    columns, records = setup(("SKU", "Qty", "Amount"), [("A", 1, 500), ("B", 1, 700)])
    question = report_for(columns, records, decide({"sku": "c1", "quantity": "c2"}, ("sales",)))["questions"][0]
    assert question["id"] == "column:c3"
    assert question["kind"] == "column_meaning"
    assert question["label"] == "Amount"
    assert question["samples"] == ["500", "700"]
    assert question["preselected"] == "revenue"
    assert question["options"] == [
        {"code": "use_as", "field": "revenue", "patch": {"mapping": {"revenue": "c3"}}},
        {"code": "use_as", "field": "price", "patch": {"mapping": {"price": "c3"}}},
        {"code": "skip"}]


def test_personal_columns_never_become_questions_or_samples():
    columns, records = setup(("SKU", "Customer Phone"), [("A-1", "9876543210")])
    report = report_for(columns, records, decide({"sku": "c1"}, ("products",)))
    assert report["questions"] == []
    assert "samples" not in left(report)["Customer Phone"]


def test_an_open_question_holds_the_status_and_a_skip_closes_it():
    columns, records = setup(("SKU", "Qty", "Amount"), [("A", 1, 500), ("B", 1, 700)])
    mapping = {"sku": "c1", "quantity": "c2"}
    assert report_for(columns, records, decide(mapping, ("sales",)))["status"] == "needs_answers"
    skipped = report_for(columns, records, decide(mapping, ("sales",), skipped=["column:c3"]))
    assert skipped["questions"] == []
    assert skipped["status"] == "ready"
    assert left(skipped)["Amount"]["reason"] == "unclear"
    assert left(skipped)["Amount"]["fix"]["code"] == "use_as"


def test_a_field_already_taken_is_not_offered_again():
    columns, records = setup(("SKU", "Qty", "Amount", "Rate"), [("A", 1, 500, 500), ("B", 1, 700, 700)])
    report = report_for(columns, records, decide({"sku": "c1", "quantity": "c2", "price": "c4", "revenue": "c3"}, ("sales",)))
    assert report["questions"] == []


def test_questions_needed_for_import_come_first_and_stop_at_the_limit():
    labels = ("SKU", "A1", "A2", "A3", "A4", "A5", "Moved")
    columns, records = setup(labels, [("X", "2026-09-01", "2026-09-02", "2026-09-03", "2026-09-04", "2026-09-05", 4)],
                             kinds=["text", "date", "date", "date", "date", "date", "integer"])
    understanding = planner.understand(columns, records)
    understanding.pending = {f"c{i}": [{"field": f, "confidence": "medium", "source": "contents"}]
                             for i, f in ((2, "brand"), (3, "category"), (4, "color"), (5, "size"), (6, "region"), (7, "available"))}
    report = build_report(columns, records, decide({"sku": "c1"}, ("inventory",)), understanding, evaluated(), None)
    assert len(report["questions"]) == MAX_QUESTIONS
    assert report["questions"][0]["id"] == "column:c7"
    assert "column:c6" not in [q["id"] for q in report["questions"]]
    assert left(report)["A5"]["reason"] == "unclear"


def test_date_order_is_asked_with_how_each_order_reads():
    columns, records = setup(("SKU", "Qty", "Date"), [("A", 2, "03/04/2026")])
    review = {"count": 1, "samples": [{"row": 2, "value": "03/04/2026", "dmy": "2026-04-03", "mdy": "2026-03-04"}]}
    question = report_for(columns, records, decide({"sku": "c1", "quantity": "c2", "timestamp": "c3"}, ("sales",)),
                          evaluated(date_review=review))["questions"][0]
    assert question["id"] == "date_order"
    assert question["examples"] == {"value": "03/04/2026", "dmy": "2026-04-03", "mdy": "2026-03-04"}
    assert [o["code"] for o in question["options"]] == ["dmy", "mdy", "skip"]
    assert question["options"][0]["patch"] == {"date_order": "dmy"}


def test_skipping_the_date_order_blocks_rather_than_guesses():
    columns, records = setup(("SKU", "Qty", "Date"), [("A", 2, "03/04/2026")])
    review = {"count": 1, "samples": [{"row": 2, "value": "03/04/2026", "dmy": "2026-04-03", "mdy": "2026-03-04"}]}
    decision = decide({"sku": "c1", "quantity": "c2", "timestamp": "c3"}, ("sales",), skipped=["date_order"])
    assert report_for(columns, records, decision, evaluated(date_review=review))["status"] == "blocked"


def test_new_items_are_asked_until_answered():
    columns, records = setup(("SKU", "Available Stock"), [("A-1", 4)])
    new_items = {"count": 3, "sample": ["A-1"], "needs_confirmation": True}
    mapping = {"sku": "c1", "available": "c2"}
    question = report_for(columns, records, decide(mapping), evaluated(new_items=new_items))["questions"][0]
    assert question["kind"] == "new_items"
    assert question["count"] == 3
    assert [o.get("patch") for o in question["options"]] == [{"allow_new_skus": True}, {"allow_new_skus": False}]
    assert report_for(columns, records, decide(mapping, allow_new_skus=True), evaluated(new_items=new_items))["questions"] == []


def test_a_missing_period_is_asked():
    columns, records = setup(("SKU", "Qty"), [("A-1", 4)])
    report = report_for(columns, records, decide({"sku": "c1", "quantity": "c2"}, ("period_sales",)))
    assert report["questions"][0]["kind"] == "period"


def test_blocked_and_unusable_are_told_apart():
    columns, records = setup(("SKU", "Qty"), [("A-1", 4)])
    missing = evaluated(missing={"inventory": ["available"]})
    assert report_for(columns, records, decide({"sku": "c1"}), missing)["status"] == "blocked"
    assert report_for(columns, records, decide({}, ()), reason="no_item_column")["status"] == "unusable"
    assert report_for(columns, records, decide({"sku": "c1"}), evaluated(problems=["bad"]))["status"] == "blocked"
```

- [ ] **Step 2: Run them and watch them fail**

Run: `uv run pytest tests/test_import_report.py -q`
Expected: FAIL with `ModuleNotFoundError`.

- [ ] **Step 3: Write the module**

Create `backend/app/services/integrations/import_report.py`:

```python
"""The plain report a user reads for one file: used, left out, questions, status.

Pure. Every reason, fix and question here is a closed code. The frontend owns the
wording, so nothing from a file or an AI answer becomes text the agent says.
"""
from __future__ import annotations

import re

from app.services.fashion_sizes import normalize_size
from app.services.integrations import import_plan as planner
from app.services.integrations import import_transforms as tx
from app.services.integrations.file_import import _norm

MAX_QUESTIONS = 5
_MOSTLY_BLANK = 0.05
_SAMPLES = 3
_VARIANT_ROWS = 50
_VARIANT_SHARE = 0.8
_NOT_STORED = re.compile(r"batch|lotno|expiry|expdate|mfgdate|manufacturedate|imei|serial")


def _samples(records, column) -> list[str]:
    seen: list[str] = []
    for record in records:
        text = str(record.get(column) or "").strip()
        if text and text not in seen:
            seen.append(text)
            if len(seen) == _SAMPLES:
                break
    return seen


def _used(columns, decision, understanding) -> list[dict]:
    labels = {c.id: c.display_label for c in columns}
    return [{"column_id": column, "label": labels[column], "field": field,
             "source": understanding.sources.get(column, "user")}
            for field, column in decision["mapping"].items() if column in labels]


def _open_options(column_id, decision, understanding) -> list[dict]:
    return [o for o in understanding.pending.get(column_id, []) if o["field"] not in decision["mapping"]]


def _looks_like_variant(records, column_id) -> bool:
    values = [record.get(column_id) for record in records[:_VARIANT_ROWS] if record.get(column_id)]
    sizes = [normalize_size(tx.parse_variant(value)[1]) for value in values]
    return bool(values) and sum(size is not None for size in sizes) / len(values) >= _VARIANT_SHARE


def _left_out_item(column, records, decision, understanding, digests) -> dict:
    profile = understanding.profiles[column.id]
    item: dict = {"column_id": column.id, "label": column.display_label}
    options = _open_options(column.id, decision, understanding)
    if profile.personal:
        item["reason"] = "personal_details"
    elif profile.filled < _MOSTLY_BLANK:
        item["reason"] = "mostly_blank"
    elif profile.digest in digests:
        item.update(reason="duplicate_of", related_column_id=digests[profile.digest])
    elif column.id in understanding.pending:
        item["reason"] = "unclear"
        if options:
            field = options[0]["field"]
            item["fix"] = {"kind": "action", "code": "use_as", "field": field, "patch": {"mapping": {field: column.id}}}
    elif column.kind in ("integer", "decimal") and 0.2 <= profile.numeric < planner._MIN_NUMERIC:
        item.update(reason="unreadable_values", fix={"kind": "instruction", "code": "clean_numbers"})
    elif _NOT_STORED.search(_norm(column.label)):
        item["reason"] = "not_stored_yet"
    else:
        item["reason"] = "not_needed"
        if "size" not in decision["mapping"] and _looks_like_variant(records, column.id):
            item["fix"] = {"kind": "action", "code": "split_variant",
                           "patch": {"mapping": {"description": column.id, "size": "x_size", "color": "x_colour"},
                                     "transforms": {"parse_variant": True}}}
    return item


def _left_out(columns, records, decision, understanding) -> list[dict]:
    used = set(decision["mapping"].values())
    digests = {understanding.profiles[c].digest: c for c in used if c in understanding.profiles}
    return [_left_out_item(c, records, decision, understanding, digests) for c in columns if c.id not in used]


def _column_questions(columns, records, decision, understanding) -> list[dict]:
    mapped, skipped = set(decision["mapping"].values()), set(decision["skipped"])
    questions = []
    for column in columns:
        qid = f"column:{column.id}"
        options = _open_options(column.id, decision, understanding)
        if column.id in mapped or qid in skipped or not options:
            continue
        questions.append({"id": qid, "kind": "column_meaning", "column_id": column.id, "label": column.display_label,
                          "samples": _samples(records, column.id), "preselected": options[0]["field"],
                          "options": [*({"code": "use_as", "field": o["field"],
                                         "patch": {"mapping": {o["field"]: column.id}}} for o in options),
                                      {"code": "skip"}]})
    required = {f for d in decision["destinations"] for group in planner.REQUIRED[d] for f in group}

    def rank(question):
        fields = {o["field"] for o in question["options"] if "field" in o}
        return (not fields & required, not fields & planner.NUMBER_FIELDS)
    return sorted(questions, key=rank)


def _fixed_questions(decision, evaluation) -> list[dict]:
    questions = []
    review = evaluation["date_review"]
    if review and not decision["date_order"] and "date_order" not in decision["skipped"]:
        first = review["samples"][0]
        questions.append({"id": "date_order", "kind": "date_order", "count": review["count"], "preselected": None,
                          "samples": [s["value"] for s in review["samples"]],
                          "examples": {"value": first["value"], "dmy": first["dmy"], "mdy": first["mdy"]},
                          "options": [{"code": "dmy", "patch": {"date_order": "dmy"}},
                                      {"code": "mdy", "patch": {"date_order": "mdy"}}, {"code": "skip"}]})
    new_items = evaluation["new_items"]
    if new_items["needs_confirmation"] and decision["allow_new_skus"] is None:
        questions.append({"id": "new_items", "kind": "new_items", "count": new_items["count"], "preselected": None,
                          "samples": new_items["sample"][:_SAMPLES],
                          "options": [{"code": "add", "patch": {"allow_new_skus": True}},
                                      {"code": "skip", "patch": {"allow_new_skus": False}}]})
    if "period_sales" in decision["destinations"] and not decision["period"] and "period" not in decision["skipped"]:
        questions.append({"id": "period", "kind": "period", "samples": [], "preselected": None,
                          "options": [{"code": "skip"}]})
    return questions


def _status(decision, evaluation, questions, unusable_reason) -> str:
    if not decision["destinations"]:
        return "unusable" if unusable_reason else "blocked"
    if questions:
        return "needs_answers"
    stuck = (evaluation["problems"] or any(evaluation["missing"].values())
             or (evaluation["date_review"] and not decision["date_order"]))
    return "blocked" if stuck else "ready"


def build_report(columns, records, decision, understanding, evaluation, unusable_reason) -> dict:
    fixed = _fixed_questions(decision, evaluation)
    asked = _column_questions(columns, records, decision, understanding)
    questions = fixed + asked[:max(0, MAX_QUESTIONS - len(fixed))]
    return {"status": _status(decision, evaluation, questions, unusable_reason),
            "used": _used(columns, decision, understanding),
            "left_out": _left_out(columns, records, decision, understanding),
            "questions": questions, "notes": []}
```

- [ ] **Step 4: Run the tests**

Run: `uv run pytest tests/test_import_report.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/services/integrations/import_report.py backend/tests/test_import_report.py
git commit -m "feat(import): build a plain report for each file

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/import_report.py backend/tests/test_import_report.py
```

---

### Task 2: Return the report from plan and preview

**Files:**
- Modify: `backend/app/services/integrations/smart_import.py`
- Test: `backend/tests/test_smart_import.py`

**Interfaces:**
- Consumes: `build_report`.
- Produces: plan decision keys `skipped: list[str]` and `remember: bool` (default `True`). Evaluation key `report`.

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/test_smart_import.py`:

```python
UNSURE = b"SKU,Qty,Amount,Date\nA-1,1,500,2026-09-01\nA-2,1,700,2026-09-02\n"


async def test_plan_and_preview_return_a_report_and_answers_close_questions(app_role_db):
    from app.services.integrations.smart_import import plan_files, preview_plan
    ctx = await seed(app_role_db)
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("x.csv", UNSURE)]))["files"][0]
    report = plan["report"]
    assert report["status"] == "needs_answers"
    assert [q["id"] for q in report["questions"]] == ["new_items", "column:c3"]
    assert {u["field"] for u in report["used"]} == {"sku", "quantity", "timestamp"}

    decision = {**plan["decision"], "allow_new_skus": True, "skipped": ["column:c3"]}
    preview = await preview_plan(app_role_db, ctx, SECRET, "x.csv", UNSURE, plan["plan_token"], decision)
    assert preview["report"]["questions"] == []
    assert preview["report"]["status"] == "ready"
    assert preview["decision"]["skipped"] == ["column:c3"]


async def test_a_decision_cannot_smuggle_bad_skips(app_role_db):
    from app.services.integrations.smart_import import preview_plan, plan_files
    ctx = await seed(app_role_db)
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("x.csv", UNSURE)]))["files"][0]
    for bad in ({"skipped": "column:c3"}, {"skipped": [1]}, {"remember": "yes"}):
        with pytest.raises(ValueError):
            await preview_plan(app_role_db, ctx, SECRET, "x.csv", UNSURE, plan["plan_token"], {**plan["decision"], **bad})
```

- [ ] **Step 2: Run them and watch them fail**

Run: `uv run pytest tests/test_smart_import.py -k "report or smuggle" -q`
Expected: FAIL with `KeyError: 'report'`.

- [ ] **Step 3: Extend the decision**

In `smart_import.py`, add `"skipped"` and `"remember"` to `_DECISION_KEYS`. Add before the `return` of `_decision`:

```python
    skipped = raw.get("skipped") or []
    if not isinstance(skipped, list) or len(skipped) > 210 or any(not isinstance(s, str) for s in skipped):
        raise ValueError("Skipped questions must be a list of question ids")
    remember = raw.get("remember", True)
    if type(remember) is not bool:
        raise ValueError("Remember must be true or false")
```

and add `"skipped": skipped, "remember": remember` to the returned dict.

- [ ] **Step 4: Build the report in `_evaluate`**

Add the import:

```python
from app.services.integrations.import_report import build_report
```

Replace the `return` of `_evaluate`:

```python
    mapped = set(decision["mapping"].values())
    result = {"preview": preview, "exclusions": exclusions[:_LISTED_EXCLUSIONS], "size_codes": codes,
              "missing": _missing(decision), "problems": problems, "new_items": new_items,
              "date_review": _date_review(table, decision),
              "pending": {c: options for c, options in understanding.pending.items() if c not in mapped}}
    reason = planner.rules_destinations(understanding.best_guess(), table.columns)[1]
    return {**result, "report": build_report(table.columns, table.records, decision, understanding, result, reason)}
```

- [ ] **Step 5: Run the tests**

Run: `uv run pytest tests/test_smart_import.py tests/test_smart_import_api.py -q`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/app/services/integrations/smart_import.py backend/tests/test_smart_import.py
git commit -m "feat(import): return the report from plan and preview

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/smart_import.py backend/tests/test_smart_import.py
```

---

### Task 3: Remember answers per workspace

**Files:**
- Create: `backend/alembic/versions/0043_import_plan_formats.py`
- Modify: `backend/app/services/integrations/smart_import.py`
- Test: `backend/tests/test_smart_import.py`

**Interfaces:**
- Consumes: `load_profile`, `save_profile`, `_compatible`, `issue_analysis(profile_revisions=...)`.
- Produces: `_understood(table, known, locations, suggestion, saved=None)`. `_saved_format(db, ctx, table) -> tuple[dict | None, int]`. `plan_source` may be `"saved"`.

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/test_smart_import.py`:

```python
LEDGER = b"Ref,Posted,Moved\nKT-1001,2026-09-01,4\nKT-1002,2026-09-02,2\n"
LEDGER_NEXT_MONTH = b"Ref,Posted,Moved\nKT-1001,2026-10-01,9\nKT-1002,2026-10-02,3\n"
ANSWERS = {"sku": "c1", "timestamp": "c2", "quantity": "c3"}


async def answered(db, ctx, content):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    plan = (await plan_files(db, None, ctx, SECRET, [("ledger.csv", content)]))["files"][0]
    decision = {**plan["decision"], "mapping": ANSWERS, "allow_new_skus": True}
    await confirm_plan(db, ctx, SECRET, "ledger.csv", content, plan["plan_token"], decision)
    return plan


async def test_next_months_report_asks_nothing(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    ctx = await seed(app_role_db)
    first = await answered(app_role_db, ctx, LEDGER)
    assert first["report"]["status"] == "needs_answers"
    second = (await plan_files(app_role_db, None, ctx, SECRET, [("ledger.csv", LEDGER_NEXT_MONTH)]))["files"][0]
    assert second["plan_source"] == "saved"
    assert second["report"]["questions"] == []
    assert second["report"]["status"] == "ready"
    assert second["decision"]["mapping"] == ANSWERS
    assert {u["source"] for u in second["report"]["used"]} == {"saved"}
    result = await confirm_plan(app_role_db, ctx, SECRET, "ledger.csv", LEDGER_NEXT_MONTH, second["plan_token"], second["decision"])
    assert result["destinations"]["sales"]["sales_rows"] == 2


async def test_saved_answers_do_not_cross_workspaces(app_role_db):
    from app.services.integrations.smart_import import plan_files
    ctx, other = await seed(app_role_db), await seed(app_role_db)
    await answered(app_role_db, ctx, LEDGER)
    plan = (await plan_files(app_role_db, None, other, SECRET, [("ledger.csv", LEDGER)]))["files"][0]
    assert plan["plan_source"] == "rules"
    assert plan["report"]["status"] == "needs_answers"


async def test_a_changed_column_type_asks_again(app_role_db):
    from app.services.integrations.smart_import import plan_files
    ctx = await seed(app_role_db)
    await answered(app_role_db, ctx, LEDGER)
    changed = b"Ref,Posted,Moved\nKT-1001,2026-10-01,many\nKT-1002,2026-10-02,few\n"
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("ledger.csv", changed)]))["files"][0]
    assert plan["plan_source"] == "rules"


async def test_not_remembering_saves_nothing(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    ctx = await seed(app_role_db)
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("ledger.csv", LEDGER)]))["files"][0]
    decision = {**plan["decision"], "mapping": ANSWERS, "allow_new_skus": True, "remember": False}
    await confirm_plan(app_role_db, ctx, SECRET, "ledger.csv", LEDGER, plan["plan_token"], decision)
    assert await scalar(app_role_db, ctx, "SELECT count(*) FROM import_mapping_profiles WHERE tenant_id=:t") == 0


async def test_saved_formats_hold_no_rows(app_role_db):
    ctx = await seed(app_role_db)
    await answered(app_role_db, ctx, LEDGER)
    stored = await scalar(app_role_db, ctx, "SELECT (mapping::text || options::text) FROM import_mapping_profiles WHERE tenant_id=:t")
    assert "KT-1001" not in stored


async def test_a_grouped_file_keeps_its_derived_columns_when_remembered(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    ctx = await seed(app_role_db)
    first = (await plan_files(app_role_db, None, ctx, SECRET, [("stock.csv", STOCK)]))["files"][0]
    await confirm_plan(app_role_db, ctx, SECRET, "stock.csv", STOCK, first["plan_token"], {**first["decision"], "size_map": {"0L": "L"}})
    second = (await plan_files(app_role_db, None, ctx, SECRET, [("stock.csv", STOCK)]))["files"][0]
    assert second["plan_source"] == "saved"
    assert second["decision"]["mapping"]["sku"] == "x_sku"
    assert second["decision"]["transforms"]["group_pieces"] is True
    assert second["decision"]["size_map"] == {"0L": "L"}
```

- [ ] **Step 2: Run them and watch them fail**

Run: `uv run pytest tests/test_smart_import.py -k "next_months or saved or remember" -q`
Expected: FAIL. `second["plan_source"]` is `"rules"`.

- [ ] **Step 3: Allow the `plan` kind**

Create `backend/alembic/versions/0043_import_plan_formats.py`:

```python
"""Smart import answers share the saved format table."""
from alembic import op

revision = "0043"
down_revision = "0042"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TABLE import_mapping_profiles DROP CONSTRAINT import_mapping_profiles_kind_check")
    op.execute("""ALTER TABLE import_mapping_profiles ADD CONSTRAINT import_mapping_profiles_kind_check
        CHECK (kind IN ('sales','inventory','products','plan'))""")


def downgrade():
    op.execute("DELETE FROM import_mapping_profiles WHERE kind='plan'")
    op.execute("ALTER TABLE import_mapping_profiles DROP CONSTRAINT import_mapping_profiles_kind_check")
    op.execute("""ALTER TABLE import_mapping_profiles ADD CONSTRAINT import_mapping_profiles_kind_check
        CHECK (kind IN ('sales','inventory','products'))""")
```

Row-level security on this table already covers the new kind.

- [ ] **Step 4: Load saved answers while planning**

In `smart_import.py`, extend the imports:

```python
from app.services.integrations.import_profiles import issue_analysis, load_profile, save_profile, verify_analysis
from app.services.integrations.import_review import _BoundDB, _compatible, _member
```

Change `_understood`, and add the two helpers beside it:

```python
def _understood(table, known, locations, suggestion, saved=None):
    understanding = planner.understand(table.columns, table.records, known_skus=known, known_locations=locations,
                                       saved=saved)
    if suggestion:
        planner.apply_suggestion(understanding, suggestion)
    return understanding


async def _saved_format(db, ctx: AIContext, table) -> tuple[dict | None, int]:
    """This workspace's confirmed answers for a file of this shape, and the revision to save over."""
    async with db.session(str(ctx.tenant_id)) as session:
        profile = await load_profile(session, ctx.tenant_id, "plan", table.fingerprint)
    if profile is None:
        return None, 0
    return (profile if _compatible(profile, table) else None), profile["revision"]


def _saved_decision(profile, period) -> dict:
    options = profile["options"]
    return {"destinations": options["destinations"], "mapping": {**profile["mapping"], **options.get("derived", {})},
            "transforms": options["transforms"], "size_map": options.get("size_map", {}), "period": period,
            "currency": options.get("currency"), "date_order": options.get("date_order"),
            "skipped": options.get("skipped", [])}
```

Change `_plan_one`. Its signature gains `db`, and everything from the top through `decision = _decision(...)` becomes:

```python
async def _plan_one(db, ai, ctx: AIContext, secret: str, filename: str, content: bytes, known, locations) -> dict:
    table, kind, lines = await run_in_threadpool(_discover, filename, content)
    saved, revision = await _saved_format(db, ctx, table)
    understanding = await run_in_threadpool(_understood, table, known, locations, None, saved and saved["mapping"])
    suggestion, ai_state, compact, source = None, "disabled", None, "saved" if saved else "rules"
    if not saved:
        suggestion, ai_state = await _ai_suggestion(ai, ctx, table, understanding.personal)
        compact = planner.compact_suggestion(suggestion)
        if compact:
            added = planner.apply_suggestion(understanding, compact)
            source = "ai" if added or compact["destinations"] else "rules"
    destinations, reason = planner.rules_destinations(understanding.best_guess(), table.columns)
    if compact and compact["destinations"]:
        destinations = compact["destinations"]
    if suggestion:
        reason = None if destinations else (suggestion.get("reason") or reason)
    found = tx.parse_period(lines)
    period = found and {"start": found[0].isoformat(), "end": found[1].isoformat()}
    if saved:
        raw = _saved_decision(saved, period)
        reason = None
    else:
        mapping = dict(understanding.mapping)
        fashion = ctx.industry == IndustryCode.fashion
        parse = bool(fashion and "description" in mapping and "size" not in mapping)
        group = bool(parse and "sales" not in destinations)
        if parse:
            mapping.setdefault("size", "x_size")
            mapping.setdefault("color", "x_colour")
        if group:
            mapping["sku"] = "x_sku"
        raw = {"destinations": destinations, "mapping": mapping, "period": period,
               "transforms": {"parse_variant": parse, "group_pieces": group}}
    decision = _decision(raw, {c.id for c in table.columns})
```

Pass the revision to the token:

```python
    token = issue_analysis(secret, ctx.tenant_id, ctx.user_id, f"plan:{kind}", content, [table.id],
                           overrides={table.sheet: [table.header_start, table.header_end]}, suggestion=compact,
                           profile_revisions={table.id: revision})
```

Update its call in `plan_files`:

```python
            slot = await _plan_one(db, ai, ctx, secret, filename, content, known, locations)
```

- [ ] **Step 5: Use saved answers in preview, and save at confirm**

In `preview_plan`, replace the `understanding = ...` line:

```python
    saved, _ = await _saved_format(db, ctx, table)
    understanding = await run_in_threadpool(_understood, table, known, locations, claims.get("suggestion"),
                                            saved and saved["mapping"])
```

Add above `confirm_plan`:

```python
async def _remember(session, ctx: AIContext, table, decision, claims) -> None:
    """Save the confirmed answers for this file shape. Configuration only, never rows."""
    source = {f: c for f, c in decision["mapping"].items() if c not in DERIVED}
    derived = {f: c for f, c in decision["mapping"].items() if c in DERIVED}
    await save_profile(session, ctx.tenant_id, "plan", table.fingerprint, source, {c.id: c.kind for c in table.columns},
                       expected_revision=claims["profiles"][table.id],
                       options={"destinations": decision["destinations"], "derived": derived,
                                "transforms": decision["transforms"], "size_map": decision["size_map"],
                                "date_order": decision["date_order"], "currency": decision["currency"],
                                "skipped": decision["skipped"]})
```

In `confirm_plan`, keep the claims from `_verified`, and call `_remember` just before `audit.record`:

```python
    table, decision, claims = await run_in_threadpool(_verified, ctx, secret, filename, content, token, raw_decision)
```

```python
        if decision["remember"]:
            await _remember(session, ctx, table, decision, claims)
```

- [ ] **Step 6: Run the tests**

Run: `uv run pytest tests/test_smart_import.py tests/test_smart_import_api.py tests/test_import_confirmation.py -q`
Expected: PASS. A re-planned file now arrives as `plan_source == "saved"`, and `test_gross_profit_becomes_period_sales_and_reimport_replaces` must still pass, because the period is re-read from the file.

- [ ] **Step 7: Commit**

```bash
git add backend/alembic/versions/0043_import_plan_formats.py backend/app/services/integrations/smart_import.py backend/tests/test_smart_import.py
git commit -m "feat(import): remember answers for files of the same shape

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/alembic/versions/0043_import_plan_formats.py backend/app/services/integrations/smart_import.py backend/tests/test_smart_import.py
```

---

### Task 4: Check the question pass mark

**Files:**
- Test: `backend/tests/test_messy_exports.py`

- [ ] **Step 1: Write the test**

Append to `backend/tests/test_messy_exports.py`:

```python
async def test_the_sample_set_asks_two_questions_or_fewer_on_average(app_role_db):
    from test_import_confirmation import SECRET, seed

    from app.services.integrations.smart_import import plan_files
    ctx = await seed(app_role_db)
    files = [(name, (FIXTURES / name).read_bytes()) for name in sorted(EXPECTED)]
    slots = (await plan_files(app_role_db, None, ctx, SECRET, files))["files"]
    counts = {slot["filename"]: len(slot["report"]["questions"]) for slot in slots}
    assert sum(counts.values()) / len(counts) <= 2, counts
```

- [ ] **Step 2: Run it**

Run: `uv run pytest tests/test_messy_exports.py -q`
Expected: PASS. If it fails, print `counts` and find out why before changing anything. Do not raise the limit: it is the agreed pass mark.

- [ ] **Step 3: Commit**

```bash
git add backend/tests/test_messy_exports.py
git commit -m "test(import): hold the sample set to two questions per file

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/tests/test_messy_exports.py
```

---

### Task 5: Write the words and the patch logic

**Files:**
- Modify: `frontend/src/api/integrations.ts`
- Create: `frontend/src/components/integrations/importCopy.ts`
- Create: `frontend/src/components/integrations/planPatch.ts`
- Test: `frontend/src/components/integrations/importCopy.test.ts` (create)

**Interfaces:**
- Produces: types `PlanReport`, `PlanQuestion`, `PlanOption`, `LeftOutColumn`, `PlanFix`. `answerQuestion(decision, question, option)`, `applyFix(decision, fix)`, `questionTitle(question)`, `optionLabel(question, option)`, `statusLine(report)`, `summaryLine(destinations, preview)`, `leftOutReason(item, report)`, `FIELD_LABELS`, `SOURCE_LABELS`, `FIX_LABELS`.

- [ ] **Step 1: Add the types**

In `frontend/src/api/integrations.ts`, add above `PlanEvaluation`:

```ts
export interface PlanFix {
  kind: "action" | "instruction";
  code: string;
  field?: string;
  patch?: PlanPatch;
}

export type PlanPatch = Omit<Partial<PlanDecision>, "transforms"> & { transforms?: Partial<PlanDecision["transforms"]> };

export interface LeftOutColumn {
  column_id: string;
  label: string;
  reason: "not_needed" | "personal_details" | "duplicate_of" | "mostly_blank" | "unreadable_values" | "unclear" | "not_stored_yet";
  related_column_id?: string;
  fix?: PlanFix;
}

export interface PlanOption {
  code: string;
  field?: string;
  patch?: PlanPatch;
}

export interface PlanQuestion {
  id: string;
  kind: "column_meaning" | "date_order" | "new_items" | "period";
  column_id?: string;
  label?: string;
  count?: number;
  samples: string[];
  examples?: { value: string; dmy: string; mdy: string };
  options: PlanOption[];
  preselected: string | null;
}

export interface PlanReport {
  status: "ready" | "needs_answers" | "blocked" | "unusable";
  used: { column_id: string; label: string; field: string; source: string }[];
  left_out: LeftOutColumn[];
  questions: PlanQuestion[];
  notes: string[];
}
```

Add to `PlanDecision`:

```ts
  skipped?: string[];
  remember?: boolean;
```

Add `report: PlanReport;` to `PlanEvaluation`, and widen the source:

```ts
  plan_source: "rules" | "ai" | "saved";
```

- [ ] **Step 2: Write the failing tests**

Create `frontend/src/components/integrations/importCopy.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { LeftOutColumn, PlanDecision, PlanQuestion, PlanReport } from "@/api/integrations";
import { leftOutReason, optionLabel, questionTitle, statusLine, summaryLine } from "./importCopy";
import { answerQuestion, applyFix } from "./planPatch";

const decision: PlanDecision = {
  destinations: ["inventory"], mapping: { sku: "c1" }, transforms: { parse_variant: false, group_pieces: false },
  size_map: {}, period: null, currency: null, skipped: [],
};
const report = (over: Partial<PlanReport>): PlanReport => ({ status: "ready", used: [], left_out: [], questions: [], notes: [], ...over });
const money: PlanQuestion = {
  id: "column:c3", kind: "column_meaning", column_id: "c3", label: "Rate", samples: ["450"], preselected: "price",
  options: [{ code: "use_as", field: "price", patch: { mapping: { price: "c3" } } },
    { code: "use_as", field: "revenue", patch: { mapping: { revenue: "c3" } } }, { code: "skip" }],
};

describe("questions", () => {
  it("asks the unit or total question in plain words", () => {
    expect(questionTitle(money)).toBe('Is "Rate" the price of one piece, or the total for the row?');
    expect(money.options.map((o) => optionLabel(money, o))).toEqual(["Price of one piece", "Total for the row", "Skip this column"]);
  });

  it("asks a yes or no question when there is one meaning", () => {
    const date: PlanQuestion = { ...money, label: "Posted", options: [{ code: "use_as", field: "timestamp" }, { code: "skip" }] };
    expect(questionTitle(date)).toBe('Is "Posted" the date of the sale?');
    expect(optionLabel(date, date.options[0])).toBe("Yes, use it");
  });

  it("shows how each date order reads", () => {
    const dates: PlanQuestion = { id: "date_order", kind: "date_order", samples: ["03/04/2026"], count: 12, preselected: null,
      examples: { value: "03/04/2026", dmy: "2026-04-03", mdy: "2026-03-04" },
      options: [{ code: "dmy" }, { code: "mdy" }, { code: "skip" }] };
    expect(questionTitle(dates)).toBe("12 dates could be read two ways. What does 03/04/2026 mean?");
    expect(optionLabel(dates, dates.options[0])).toBe("3 April 2026");
    expect(optionLabel(dates, dates.options[1])).toBe("4 March 2026");
    expect(optionLabel(dates, dates.options[2])).toBe("Not sure");
  });

  it("asks about new items with the count", () => {
    const items: PlanQuestion = { id: "new_items", kind: "new_items", samples: ["N-1"], count: 412, preselected: null,
      options: [{ code: "add" }, { code: "skip" }] };
    expect(questionTitle(items)).toBe("412 items aren't in your catalogue yet. Add them?");
    expect(optionLabel(items, items.options[1])).toBe("Leave those rows out");
  });
});

describe("patches", () => {
  it("adds an answer to the mapping and keeps what was there", () => {
    expect(answerQuestion(decision, money, money.options[0]).mapping).toEqual({ sku: "c1", price: "c3" });
  });

  it("records a skip", () => {
    expect(answerQuestion(decision, money, money.options[2]).skipped).toEqual(["column:c3"]);
  });

  it("merges transforms from a one-click fix", () => {
    const next = applyFix(decision, { kind: "action", code: "split_variant",
      patch: { mapping: { description: "c4", size: "x_size" }, transforms: { parse_variant: true } } });
    expect(next.transforms).toEqual({ parse_variant: true, group_pieces: false });
    expect(next.mapping).toEqual({ sku: "c1", description: "c4", size: "x_size" });
  });
});

describe("summaries", () => {
  const preview = { source_rows: 9, excluded_rows: 0, output_rows: 9, items: 1240, locations: 6, conflicts: 0, before: [], after: [] };

  it("says what will be imported", () => {
    expect(summaryLine(["inventory"], preview)).toBe("stock levels for 1,240 items across 6 stores");
    expect(summaryLine(["products", "sales"], { ...preview, locations: 0 })).toBe("catalogue details and dated sales for 1,240 items");
  });

  it("counts open questions in the status", () => {
    expect(statusLine(report({ status: "needs_answers", questions: [money] }))).toBe("1 quick question before importing");
    expect(statusLine(report({ status: "needs_answers", questions: [money, money] }))).toBe("2 quick questions before importing");
    expect(statusLine(report({ status: "ready" }))).toBe("Ready to import");
  });

  it("names the matching column for a duplicate", () => {
    const item: LeftOutColumn = { column_id: "c5", label: "Copy", reason: "duplicate_of", related_column_id: "c1" };
    const used = report({ used: [{ column_id: "c1", label: "Barcode", field: "gtin", source: "alias" }] });
    expect(leftOutReason(item, used)).toBe("Same as Barcode, which we're already using.");
  });
});
```

- [ ] **Step 3: Run them and watch them fail**

Run: `npx vitest run src/components/integrations/importCopy.test.ts`
Expected: FAIL, because the modules do not exist.

- [ ] **Step 4: Write the patch logic**

Create `frontend/src/components/integrations/planPatch.ts`:

```ts
import type { PlanDecision, PlanFix, PlanOption, PlanPatch, PlanQuestion } from "@/api/integrations";

function applyPatch(decision: PlanDecision, patch?: PlanPatch): PlanDecision {
  if (!patch) return decision;
  return { ...decision, ...patch, mapping: { ...decision.mapping, ...patch.mapping },
    transforms: { ...decision.transforms, ...patch.transforms } };
}

/** An answer is an edit to the plan. The server re-checks it on preview and on import. */
export function answerQuestion(decision: PlanDecision, question: PlanQuestion, option: PlanOption): PlanDecision {
  const next = applyPatch(decision, option.patch);
  return option.code === "skip" ? { ...next, skipped: [...(next.skipped ?? []), question.id] } : next;
}

export function applyFix(decision: PlanDecision, fix: PlanFix): PlanDecision {
  return applyPatch(decision, fix.patch);
}
```

- [ ] **Step 5: Write the words**

Create `frontend/src/components/integrations/importCopy.ts`:

```ts
import type { LeftOutColumn, PlanDestination, PlanEvaluation, PlanOption, PlanQuestion, PlanReport } from "@/api/integrations";

export const FIELD_LABELS: Record<string, string> = {
  sku: "Item code", name: "Item name", brand: "Brand", category: "Category", description: "Description",
  gtin: "Barcode", price: "Selling price", size: "Size", color: "Colour", currency: "Currency", style: "Style number",
  unit_cost: "Cost price", lead_time_days: "Lead time", moq: "Minimum order", safety_stock: "Safety stock",
  reorder_point: "Reorder point", available: "Stock on hand", reserved: "Reserved stock", inbound: "Stock on the way",
  warehouse: "Store or warehouse", quantity: "Units sold", timestamp: "Date of the sale", revenue: "Sale total",
  discount: "Discount", channel: "Sales channel", region: "Region", order_id: "Order number", line_id: "Order line",
  in_stock: "In stock", stockout: "Out of stock", returns: "Returns", cogs: "Cost of goods sold",
};

export const SOURCE_LABELS: Record<string, string> = {
  saved: "Your saved answer", alias: "Column name", contents: "What's in the column", maths: "The numbers add up",
  ai: "AI suggestion", user: "You chose this",
};

export const FIX_LABELS: Record<string, string> = {
  split_variant: "Split into colour and size",
  clean_numbers: "Remove text such as NA or - from this column, then upload the file again.",
};

const REASONS: Record<LeftOutColumn["reason"], string> = {
  not_needed: "We don't use this, so there's nothing for you to do.",
  personal_details: "Personal details, so we left this out on purpose.",
  duplicate_of: "Same as another column we're already using.",
  mostly_blank: "Almost empty, so there's nothing to read.",
  unreadable_values: "Some values here aren't numbers.",
  unclear: "We're not sure what this means.",
  not_stored_yet: "We don't use this yet.",
};

const ANSWERS: Record<string, string> = {
  price: "Price of one piece", revenue: "Total for the row", available: "Stock on hand", quantity: "Units sold",
};

const DESTINATIONS: Record<PlanDestination, string> = {
  products: "catalogue details", inventory: "stock levels", sales: "dated sales", period_sales: "period sales totals",
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function longDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

export function leftOutReason(item: LeftOutColumn, report: PlanReport): string {
  const related = report.used.find((u) => u.column_id === item.related_column_id);
  return item.reason === "duplicate_of" && related ? `Same as ${related.label}, which we're already using.` : REASONS[item.reason];
}

export function questionTitle(question: PlanQuestion): string {
  const fields = question.options.flatMap((o) => (o.field ? [o.field] : []));
  switch (question.kind) {
    case "date_order": return `${question.count} dates could be read two ways. What does ${question.examples?.value} mean?`;
    case "new_items": return `${question.count} items aren't in your catalogue yet. Add them?`;
    case "period": return "Which dates do these totals cover?";
    default:
      if (fields.length === 1) return `Is "${question.label}" the ${(FIELD_LABELS[fields[0]] ?? fields[0]).toLowerCase()}?`;
      if (fields.includes("price") && fields.includes("revenue")) return `Is "${question.label}" the price of one piece, or the total for the row?`;
      return `What is in "${question.label}"?`;
  }
}

export function optionLabel(question: PlanQuestion, option: PlanOption): string {
  if (question.kind === "date_order") {
    if (option.code === "skip") return "Not sure";
    return longDate(option.code === "dmy" ? question.examples!.dmy : question.examples!.mdy);
  }
  if (question.kind === "new_items") return option.code === "add" ? "Add them" : "Leave those rows out";
  if (option.code === "skip") return question.kind === "period" ? "Skip this for now" : "Skip this column";
  const fields = question.options.filter((o) => o.field);
  if (fields.length === 1) return "Yes, use it";
  return ANSWERS[option.field!] ?? FIELD_LABELS[option.field!] ?? option.field!;
}

export function statusLine(report: PlanReport): string {
  const open = report.questions.length;
  switch (report.status) {
    case "needs_answers": return `${open} quick question${open === 1 ? "" : "s"} before importing`;
    case "ready": return "Ready to import";
    case "blocked": return "Something needs fixing before this can import";
    default: return "We can't use this file";
  }
}

export function summaryLine(destinations: PlanDestination[], preview: PlanEvaluation["preview"]): string {
  const what = destinations.map((d) => DESTINATIONS[d]).join(" and ");
  const where = preview.locations ? ` across ${preview.locations.toLocaleString()} store${preview.locations === 1 ? "" : "s"}` : "";
  return `${what} for ${preview.items.toLocaleString()} item${preview.items === 1 ? "" : "s"}${where}`;
}
```

- [ ] **Step 6: Run the tests**

Run: `npx vitest run src/components/integrations/importCopy.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/api/integrations.ts frontend/src/components/integrations/importCopy.ts frontend/src/components/integrations/importCopy.test.ts frontend/src/components/integrations/planPatch.ts
git commit -m "feat(import): plain wording and answer patches for the report

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/api/integrations.ts frontend/src/components/integrations/importCopy.ts frontend/src/components/integrations/importCopy.test.ts frontend/src/components/integrations/planPatch.ts
```

---

### Task 6: Show the report card and ask the questions

**Files:**
- Create: `frontend/src/components/integrations/FileReport.tsx`
- Modify: `frontend/src/components/integrations/SmartImport.tsx`
- Test: `frontend/src/components/integrations/SmartImport.test.tsx`

**Interfaces:**
- Consumes: everything from Task 5.
- Produces: `UsedColumns`, `LeftOutColumns`, `QuestionStep` components. `SmartImport` keeps `onImported`.

- [ ] **Step 1: Update the fixtures and write the failing tests**

In `SmartImport.test.tsx`, add a `report` to the shared `evaluation`, and give the unusable file its own:

```tsx
const report = { status: "ready", questions: [], notes: [],
  used: [{ column_id: "c2", label: "Stock No", field: "style", source: "alias" }],
  left_out: [{ column_id: "c9", label: "GST %", reason: "not_needed" }] };
const evaluation = {
  preview: { source_rows: 3, excluded_rows: 1, output_rows: 2, items: 2, locations: 2, conflicts: 0,
    before: [{ c1: "ALWAL", c2: "S1" }], after: [{ sku: "SUKANYA-49159-WHITE-L", available: 2 }] },
  exclusions: [{ row: 5, reason: "summary_row" }],
  size_codes: [{ code: "0L", count: 2594, suggestion: null }, { code: "XL", count: 494, suggestion: "XL" }],
  missing: { products: [], inventory: [] }, report,
};
```

```tsx
const dsr = {
  ...stock, file_index: 1, filename: "sales.xlsx", plan_token: "tok-2",
  decision: { ...stock.decision, destinations: [], mapping: {} }, unusable_reason: "no_item_column",
  missing: {}, report: { ...report, status: "unusable" },
};
```

Delete the `planOne` helper and the three tests added in Plan 1 Task 5, and the test added in Plan 2 Task 6, then append:

```tsx
const rate = {
  id: "column:c3", kind: "column_meaning", column_id: "c3", label: "Rate", samples: ["450", "120"], preselected: "price",
  options: [{ code: "use_as", field: "price", patch: { mapping: { price: "c3" } } },
    { code: "use_as", field: "revenue", patch: { mapping: { revenue: "c3" } } }, { code: "skip" }],
};
const asking = { ...report, status: "needs_answers", questions: [rate] };

async function planOne(overrides: Record<string, unknown>) {
  api.planImport.mockResolvedValue({ files: [{ ...stock, ...overrides }] });
  const { container } = render(<SmartImport />);
  await userEvent.upload(container.querySelector('input[type="file"]')!, [new File(["a"], "stock.csv")]);
  return screen.findByRole("region", { name: "stock.csv" });
}

it("reports what it will use and why it left columns out", async () => {
  const card = await planOne({ report: { ...report, left_out: [
    { column_id: "c9", label: "GST %", reason: "not_needed" },
    { column_id: "c8", label: "Customer Phone", reason: "personal_details" },
  ] } });
  expect(card).toHaveTextContent("Ready to import");
  expect(card).toHaveTextContent(/stock levels|catalogue details/);
  const leftOut = within(card).getByRole("group", { name: "What we left out" });
  expect(within(leftOut).getByText("GST %")).toBeInTheDocument();
  expect(within(leftOut).getByText("Personal details, so we left this out on purpose.")).toBeInTheDocument();
});

it("asks one question at a time and imports only after it is answered", async () => {
  const card = await planOne({ report: asking });
  expect(card).toHaveTextContent("1 quick question before importing");
  expect(card).toHaveTextContent('Is "Rate" the price of one piece, or the total for the row?');
  expect(within(card).getByText("450")).toBeInTheDocument();
  const importButton = within(card).getByRole("button", { name: "Import this file" });
  expect(importButton).toBeDisabled();
  api.previewPlan.mockResolvedValue({ decision: { ...stock.decision, mapping: { ...stock.decision.mapping, price: "c3" } }, ...evaluation });
  await userEvent.click(within(card).getByRole("button", { name: "Price of one piece" }));
  await waitFor(() => expect(api.previewPlan).toHaveBeenCalled());
  expect(api.previewPlan.mock.calls[0][2].mapping).toMatchObject({ price: "c3" });
  await waitFor(() => expect(importButton).toBeEnabled());
});

it("marks the best guess as the suggested answer", async () => {
  const card = await planOne({ report: asking });
  expect(within(card).getByRole("button", { name: "Price of one piece" })).toHaveAttribute("data-suggested", "true");
  expect(within(card).getByRole("button", { name: "Total for the row" })).toHaveAttribute("data-suggested", "false");
});

it("records a skip", async () => {
  const card = await planOne({ report: asking });
  await userEvent.click(within(card).getByRole("button", { name: "Skip this column" }));
  await waitFor(() => expect(api.previewPlan).toHaveBeenCalled());
  expect(api.previewPlan.mock.calls[0][2].skipped).toEqual(["column:c3"]);
});

it("collects the period for period totals", async () => {
  const period = { id: "period", kind: "period", samples: [], preselected: null, options: [{ code: "skip" }] };
  const card = await planOne({ report: { ...report, status: "needs_answers", questions: [period] } });
  await userEvent.type(within(card).getByLabelText("First day"), "2026-01-01");
  await userEvent.type(within(card).getByLabelText("Last day"), "2026-10-25");
  await userEvent.click(within(card).getByRole("button", { name: "Save dates" }));
  await waitFor(() => expect(api.previewPlan).toHaveBeenCalled());
  expect(api.previewPlan.mock.calls[0][2].period).toEqual({ start: "2026-01-01", end: "2026-10-25" });
});

it("runs a one-click fix", async () => {
  const fix = { kind: "action", code: "split_variant", patch: { mapping: { description: "c4" }, transforms: { parse_variant: true } } };
  const card = await planOne({ report: { ...report, left_out: [{ column_id: "c4", label: "Variant Info", reason: "not_needed", fix }] } });
  await userEvent.click(within(card).getByRole("button", { name: "Split into colour and size" }));
  await waitFor(() => expect(api.previewPlan).toHaveBeenCalled());
  expect(api.previewPlan.mock.calls[0][2].transforms.parse_variant).toBe(true);
});

it("shows a plain instruction when the customer has to change the file", async () => {
  const fix = { kind: "instruction", code: "clean_numbers" };
  const card = await planOne({ report: { ...report, left_out: [{ column_id: "c4", label: "Weight", reason: "unreadable_values", fix }] } });
  expect(card).toHaveTextContent("Remove text such as NA or - from this column, then upload the file again.");
});

it("says when saved answers were used", async () => {
  const card = await planOne({ plan_source: "saved" });
  expect(card).toHaveTextContent("Using your saved answers");
});

it("lets the user choose not to remember this file", async () => {
  const card = await planOne({});
  await userEvent.click(within(card).getByRole("checkbox", { name: /Remember my answers/ }));
  await userEvent.click(within(card).getByRole("button", { name: "Import this file" }));
  await waitFor(() => expect(api.confirmPlan).toHaveBeenCalled());
  expect(api.confirmPlan.mock.calls[0][2].remember).toBe(false);
});

it("shows warnings from reading the file", async () => {
  const card = await planOne({ warnings: ["This file is not saved as UTF-8, so some special characters may look wrong."] });
  expect(card).toHaveTextContent("not saved as UTF-8");
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run src/components/integrations/SmartImport.test.tsx`
Expected: the new tests FAIL. The existing tests should still pass with the new fixtures, unless they looked for controls removed in the next steps.

- [ ] **Step 3: Write the report components**

Create `frontend/src/components/integrations/FileReport.tsx`:

```tsx
import { useState } from "react";
import type { LeftOutColumn, PlanDecision, PlanOption, PlanQuestion, PlanReport } from "@/api/integrations";
import { Button } from "@/components/ui/Button";
import { FIELD_LABELS, FIX_LABELS, SOURCE_LABELS, leftOutReason, optionLabel, questionTitle } from "./importCopy";

export function UsedColumns({ report }: { report: PlanReport }) {
  if (!report.used.length) return null;
  return <details className="text-xs">
    <summary className="cursor-pointer">Columns we'll use ({report.used.length})</summary>
    <ul className="mt-2 grid gap-1 sm:grid-cols-2">{report.used.map((u) =>
      <li key={`${u.column_id}-${u.field}`} className="min-w-0">
        <span className="font-medium text-content">{u.label}</span>
        <span className="text-content-muted"> → {FIELD_LABELS[u.field] ?? u.field}</span>
        <span className="block text-content-subtle">{SOURCE_LABELS[u.source] ?? u.source}</span>
      </li>)}</ul>
  </details>;
}

function FixControl({ item, onFix }: { item: LeftOutColumn; onFix: (item: LeftOutColumn) => void }) {
  if (!item.fix) return null;
  if (item.fix.kind === "instruction") return <p className="text-content-muted">{FIX_LABELS[item.fix.code]}</p>;
  const label = item.fix.code === "use_as" ? `Use as ${(FIELD_LABELS[item.fix.field!] ?? item.fix.field!).toLowerCase()}` : FIX_LABELS[item.fix.code];
  return <Button size="sm" variant="ghost" onClick={() => onFix(item)}>{label}</Button>;
}

export function LeftOutColumns({ report, onFix }: { report: PlanReport; onFix: (item: LeftOutColumn) => void }) {
  if (!report.left_out.length) return null;
  return <fieldset className="text-xs">
    <legend className="mb-1 font-medium text-content">What we left out</legend>
    <ul className="space-y-2">{report.left_out.map((item) =>
      <li key={item.column_id} className="min-w-0">
        <span className="font-medium text-content">{item.label}</span>
        <span className="block text-content-muted">{leftOutReason(item, report)}</span>
        <FixControl item={item} onFix={onFix} />
      </li>)}</ul>
  </fieldset>;
}

function PeriodStep({ onSave, busy }: { onSave: (period: NonNullable<PlanDecision["period"]>) => void; busy: boolean }) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  return <div className="grid gap-2 sm:grid-cols-3 sm:items-end">
    <label className="flex flex-col gap-1">First day<input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
    <label className="flex flex-col gap-1">Last day<input className="input" type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
    <Button size="sm" disabled={busy || !start || !end || start > end} onClick={() => onSave({ start, end })}>Save dates</Button>
  </div>;
}

export function QuestionStep({ question, total, busy, onAnswer, onPeriod }: {
  question: PlanQuestion; total: number; busy: boolean;
  onAnswer: (question: PlanQuestion, option: PlanOption) => void;
  onPeriod: (period: NonNullable<PlanDecision["period"]>) => void;
}) {
  const suggested = (option: PlanOption) => !!question.preselected && option.field === question.preselected;
  return <section aria-label="Quick question" className="space-y-2 rounded-xl border border-line-strong bg-surface p-3 text-xs">
    <p className="t-label">Quick question{total > 1 ? ` · ${total} left` : ""}</p>
    <p className="text-sm font-medium text-content">{questionTitle(question)}</p>
    {question.samples.length > 0 && <p className="text-content-muted">Examples from your file:{" "}
      {question.samples.map((sample, index) => <span key={sample}>{index > 0 && ", "}<span className="font-mono">{sample}</span></span>)}</p>}
    {question.kind === "period" && <PeriodStep onSave={onPeriod} busy={busy} />}
    <div className="flex flex-wrap gap-2">{question.options.map((option) =>
      <Button key={`${option.code}-${option.field ?? ""}`} size="sm" disabled={busy} data-suggested={suggested(option)}
        variant={suggested(option) ? "primary" : option.code === "skip" ? "ghost" : "secondary"}
        onClick={() => onAnswer(question, option)}>{optionLabel(question, option)}</Button>)}</div>
  </section>;
}
```

If `Button` does not pass unknown props such as `data-suggested` through to its `<button>`, extend its props with the standard button attributes rather than wrapping it.

- [ ] **Step 4: Connect them in `SmartImport.tsx`**

Update the imports:

```tsx
import { LeftOutColumns, QuestionStep, UsedColumns } from "./FileReport";
import { statusLine, summaryLine } from "./importCopy";
import { answerQuestion, applyFix } from "./planPatch";
```

Add `LeftOutColumn`, `PlanOption` and `PlanQuestion` to the type imports. Replace `ready`:

```tsx
function ready(card: Card) {
  return !card.result && card.evaluation.report.status === "ready" && !card.evaluation.problems?.length;
}
```

Let `refresh` take a decision, and add the two answer handlers:

```tsx
  async function refresh(index: number, decision: PlanDecision = cards[index].decision) {
    const card = cards[index];
    patch(index, { busy: true, error: null, decision });
    try {
      const next = await integrationsApi.previewPlan(card.file, card.plan.plan_token, decision);
      patch(index, { evaluation: next, decision: next.decision, stale: false, busy: false });
    } catch (e) {
      patch(index, { busy: false, error: getErrorMessage(e, "Preview failed.") });
    }
  }
```

Pass handlers to `PlanCard`:

```tsx
    {cards.map((card, index) => <PlanCard key={card.plan.file_index} card={card} canImport={canImport}
      onEdit={(c) => edit(index, c)} onRefresh={() => void refresh(index)} onConfirm={() => void confirm(index)}
      onAnswer={(question, option) => void refresh(index, answerQuestion(card.decision, question, option))}
      onPeriod={(period) => void refresh(index, { ...card.decision, period })}
      onFix={(item) => void refresh(index, applyFix(card.decision, item.fix!))} />)}
```

Extend the `PlanCard` props:

```tsx
function PlanCard({ card, canImport, onEdit, onRefresh, onConfirm, onAnswer, onPeriod, onFix }: {
  card: Card; canImport: boolean; onEdit: (c: Partial<PlanDecision>) => void; onRefresh: () => void; onConfirm: () => void;
  onAnswer: (question: PlanQuestion, option: PlanOption) => void;
  onPeriod: (period: NonNullable<PlanDecision["period"]>) => void;
  onFix: (item: LeftOutColumn) => void;
}) {
```

In the header, replace the plan source badge text:

```tsx
        <Sparkles size={12} aria-hidden="true" />{plan.plan_source === "saved" ? "Using your saved answers" : plan.plan_source === "ai" ? "AI-assisted plan" : "Plan from your file"}
```

Right after the `</header>`, add the status and the report:

```tsx
    <p role="status" className="t-card">{statusLine(evaluation.report)}</p>
    {!unusable && <>
      <p className="text-sm text-content"><span className="font-medium">What we'll use:</span> {summaryLine(decision.destinations, preview)}</p>
      <UsedColumns report={evaluation.report} />
    </>}
    <LeftOutColumns report={evaluation.report} onFix={onFix} />
    {!unusable && evaluation.report.questions[0] && <QuestionStep question={evaluation.report.questions[0]}
      total={evaluation.report.questions.length} busy={card.busy} onAnswer={onAnswer} onPeriod={onPeriod} />}
    {plan.warnings.map((warning) => <p key={warning} className="flex gap-2 text-xs"><AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0" /><span>{warning}</span></p>)}
```

Wrap the destinations fieldset, the reshape fieldset, the period fieldset and the column mapping in one collapsed section:

```tsx
      <details className="text-xs"><summary className="cursor-pointer">Review or change the details</summary>
        <div className="mt-2 space-y-3">
          {/* the existing Import into, Reshape, Period and Column mapping controls, unchanged */}
        </div>
      </details>
```

Delete these, because the questions replace them: the `date_review` panel, the `new_items` panel, the `plan.warnings` line added in Plan 1, and the "Not sure about" line added in Plan 2.

Add the remember choice above the Import button row:

```tsx
      {!card.result && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={decision.remember !== false}
        onChange={(e) => onEdit({ remember: e.target.checked })} />Remember my answers for this report</label>}
```

- [ ] **Step 5: Run the tests and type checks**

Run: `npx vitest run src/components/integrations && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/integrations/FileReport.tsx frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
git commit -m "feat(import): show the report card and ask questions one at a time

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/components/integrations/FileReport.tsx frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
```

---

### Task 7: Keep answers when a plan expires

Plan tokens last 30 minutes. A user who takes longer must not lose their answers.

**Files:**
- Modify: `frontend/src/components/integrations/SmartImport.tsx`
- Test: `frontend/src/components/integrations/SmartImport.test.tsx`

**Interfaces:**
- Consumes: `integrationsApi.planImport`, the server message "File analysis is stale or invalid; analyze this file again".
- Produces: `withFreshPlan(index, run)` inside `SmartImport`.

- [ ] **Step 1: Write the failing tests**

Append to `SmartImport.test.tsx`:

```tsx
const stale = Object.assign(new Error("400"), {
  response: { data: { detail: "File analysis is stale or invalid; analyze this file again" } },
});

it("reads the file again and keeps the answers when a plan expires during preview", async () => {
  const card = await planOne({ report: asking });
  api.planImport.mockResolvedValue({ files: [{ ...stock, plan_token: "tok-new", report: asking }] });
  api.previewPlan.mockRejectedValueOnce(stale).mockResolvedValueOnce({ decision: stock.decision, ...evaluation });
  await userEvent.click(within(card).getByRole("button", { name: "Price of one piece" }));
  await waitFor(() => expect(api.previewPlan).toHaveBeenCalledTimes(2));
  const [, retriedToken, retriedDecision] = api.previewPlan.mock.calls[1];
  expect(retriedToken).toBe("tok-new");
  expect(retriedDecision.mapping).toMatchObject({ price: "c3" });
});

it("reads the file again when a plan expires at import", async () => {
  const card = await planOne({});
  api.planImport.mockResolvedValue({ files: [{ ...stock, plan_token: "tok-new" }] });
  api.confirmPlan.mockRejectedValueOnce(stale).mockResolvedValueOnce({ destinations: { inventory: { inventory_rows: 2 } }, rows_excluded: 0 });
  await userEvent.click(within(card).getByRole("button", { name: "Import this file" }));
  await waitFor(() => expect(api.confirmPlan).toHaveBeenCalledTimes(2));
  expect(api.confirmPlan.mock.calls[1][1]).toBe("tok-new");
  expect(await within(card).findByText(/Imported/)).toBeInTheDocument();
});

it("gives up with a message when reading the file again also fails", async () => {
  const card = await planOne({ report: asking });
  api.planImport.mockRejectedValue(new Error("offline"));
  api.previewPlan.mockRejectedValueOnce(stale);
  await userEvent.click(within(card).getByRole("button", { name: "Price of one piece" }));
  expect(await within(card).findByRole("alert")).toHaveTextContent("Please upload this file again");
  expect(api.previewPlan).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run src/components/integrations/SmartImport.test.tsx -t "expires"`
Expected: FAIL, because `previewPlan` is called only once.

- [ ] **Step 3: Retry once with a fresh token**

In `SmartImport.tsx`, add inside the component, above `refresh`:

```tsx
  /** Plans last 30 minutes. A stale one is re-read once, and the user's decision is kept. */
  async function withFreshPlan<T>(index: number, run: (token: string) => Promise<T>): Promise<T> {
    const card = cards[index];
    try {
      return await run(card.plan.plan_token);
    } catch (e) {
      if (!getErrorMessage(e, "").includes("stale or invalid")) throw e;
      let plan: FilePlan | undefined;
      try {
        const { files } = await integrationsApi.planImport([card.file]);
        plan = files.find((s): s is FilePlan => !("error" in s) && s.table.sheet === card.plan.table.sheet);
      } catch {
        plan = undefined;
      }
      if (!plan) throw new Error("This plan expired and we couldn't read the file again. Please upload this file again.");
      const fresh = { ...plan, file_index: card.plan.file_index };
      patch(index, { plan: fresh });
      return run(fresh.plan_token);
    }
  }
```

Use it in `refresh`:

```tsx
      const next = await withFreshPlan(index, (token) => integrationsApi.previewPlan(card.file, token, decision));
```

and in `confirm`:

```tsx
      const result = await withFreshPlan(index, (token) => integrationsApi.confirmPlan(card.file, token, card.decision));
```

`getErrorMessage` returns a plain `Error`'s message for the final failure. If it returns the fallback text instead, throw an object shaped like the API error it reads.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/components/integrations && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
git commit -m "feat(import): keep answers when a plan expires

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
```

---

### Task 8: Verify the stage

**Files:** none.

- [ ] **Step 1: Run the backend checks**

Run: `uv run pytest tests/test_smart_import.py tests/test_smart_import_api.py tests/test_import_plan.py tests/test_import_report.py tests/test_column_profiler.py tests/test_messy_exports.py tests/test_import_confirmation.py tests/test_ingestion_readiness.py -q`
Expected: PASS.

- [ ] **Step 2: Run the frontend checks**

Run: `npm run typecheck && npm run lint && npm test`
Expected: PASS.

- [ ] **Step 3: Walk through it in the running app**

Use the Browser pane with the isolated launcher pattern, not the main dev database. Upload `warehouse_ledger.csv` from the sample set, answer each question, and import. Upload it again and confirm that no questions appear. Upload `electronics_sales.csv` and confirm `Customer Mobile` shows as personal details. Check the card at phone width. Take a screenshot as proof.

- [ ] **Step 4: Report**

State the commands run and their real output, and list any check that was skipped.
