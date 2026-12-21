# Data Intake Agent, Plan 4: One Door

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put one Add your data screen behind every import button, after bringing across everything the old uploader does.

**Architecture:** Smart Import gains the remaining `ImportUploader` features, then `AddDataDialog` wraps it. Inventory, Products and SKUs open the dialog from their import buttons, and a "Prefer a template?" link opens the existing `ImportModal`, which stays unchanged. Onboarding and Integrations render `SmartImport` directly, and `ImportUploader` is deleted.

**Tech Stack:** Python 3.11+, FastAPI, pytest, React, TypeScript, Tailwind, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-02-data-intake-agent-design.md`

**Depends on:** Plans 1, 2 and 3, including `_understood`, `_saved_format`, `_remember`, `report`, `FileReport.tsx` and `importCopy.ts`.

## Global Constraints

- Work on branch `feature/data-intake-agent`. Nothing is pushed or merged.
- Commit by explicit path: `git add <paths>` then `git commit -m "..." -- <paths>`. End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Backend tests need Docker Desktop running. Run them from `backend/` with `uv run pytest`. Frontend commands run from `frontend/`.
- **`ImportModal` is not changed or removed.** It writes product-level fields the agent does not, and it holds the Single Product form.
- The old `/integrations/upload`, `/import/analyze` and `/integrations/v2/*` endpoints stay.
- `retail_v2` files keep their strict preview and confirm path.
- `expected` is used only in the browser. It never rejects a file.
- `ImportUploader` is deleted only in Task 8, after every parity item has shipped.
- Icons come only from `@/components/ui/icons`.

---

### Task 1: Sales identity and row exclusion

**Files:**
- Modify: `backend/app/services/integrations/smart_import.py`
- Test: `backend/tests/test_smart_import.py`

**Interfaces:**
- Produces: plan decision keys `identity: "transaction" | "period"` (default `"transaction"`) and `exclude_rows: list[int]`.

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/test_smart_import.py`:

```python
WEEKLY = b"SKU,Brand,Qty,Order Date\nA-1,Acme,2,2026-09-01\n"
TWO_ITEMS = b"SKU,Brand,Available Stock\nA-1,Acme,4\nA-2,Acme,6\n"


async def test_period_identity_lets_a_corrected_export_replace_a_day(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    ctx = await seed(app_role_db)
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("week.csv", WEEKLY)]))["files"][0]
    await confirm_plan(app_role_db, ctx, SECRET, "week.csv", WEEKLY, plan["plan_token"], {**plan["decision"], "identity": "period"})
    corrected = WEEKLY.replace(b",2,", b",5,")
    again = (await plan_files(app_role_db, None, ctx, SECRET, [("week.csv", corrected)]))["files"][0]
    assert again["decision"]["identity"] == "period"
    await confirm_plan(app_role_db, ctx, SECRET, "week.csv", corrected, again["plan_token"], again["decision"])
    assert await scalar(app_role_db, ctx, "SELECT count(*) FROM historical_sales WHERE tenant_id=:t") == 1
    assert await scalar(app_role_db, ctx, "SELECT sum(units_sold) FROM historical_sales WHERE tenant_id=:t") == 5


async def test_a_user_can_leave_rows_out(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files, preview_plan
    ctx = await seed(app_role_db)
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("stock.csv", TWO_ITEMS)]))["files"][0]
    decision = {**plan["decision"], "exclude_rows": [3]}
    preview = await preview_plan(app_role_db, ctx, SECRET, "stock.csv", TWO_ITEMS, plan["plan_token"], decision)
    assert preview["preview"]["output_rows"] == 1
    assert {"row": 3, "reason": "user_excluded"} in preview["exclusions"]
    await confirm_plan(app_role_db, ctx, SECRET, "stock.csv", TWO_ITEMS, plan["plan_token"], decision)
    assert await scalar(app_role_db, ctx, "SELECT count(*) FROM skus WHERE tenant_id=:t") == 1


async def test_rows_that_do_not_exist_cannot_be_left_out(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    ctx = await seed(app_role_db)
    plan = (await plan_files(app_role_db, None, ctx, SECRET, [("stock.csv", TWO_ITEMS)]))["files"][0]
    with pytest.raises(ValueError, match="row"):
        await confirm_plan(app_role_db, ctx, SECRET, "stock.csv", TWO_ITEMS, plan["plan_token"],
                           {**plan["decision"], "exclude_rows": [99]})
```

- [ ] **Step 2: Run them and watch them fail**

Run: `uv run pytest tests/test_smart_import.py -k "identity or leave_rows or left_out" -q`
Expected: FAIL with "Unknown plan decision fields".

- [ ] **Step 3: Extend the decision**

In `smart_import.py`, add `"identity"` and `"exclude_rows"` to `_DECISION_KEYS`. Add before the `return` of `_decision`:

```python
    identity = raw.get("identity") or "transaction"
    if identity not in ("transaction", "period"):
        raise ValueError("Invalid sales identity")
    exclude_rows = raw.get("exclude_rows") or []
    if not isinstance(exclude_rows, list) or len(exclude_rows) > 10_000 or any(type(n) is not int for n in exclude_rows):
        raise ValueError("Excluded rows must be a list of row numbers")
```

Add `"identity": identity, "exclude_rows": exclude_rows` to the returned dict.

- [ ] **Step 4: Apply them**

In `_apply`, add above the row loop:

```python
    left_out = set(decision["exclude_rows"])
    if not left_out <= set(table.row_numbers):
        raise ValueError("A row chosen to leave out is not in this file")
```

and make this the first branch of the loop:

```python
        if number in left_out:
            exclusions.append({"row": number, "reason": "user_excluded"})
        elif tx.is_summary_row(record, rules_identity or identity):
```

In `confirm_plan`, pass the identity for sales only:

```python
            stats = await import_rows(db=_BoundDB(session), tenant_id=ctx.tenant_id, industry=ctx.industry,
                                      kind=destination, headers=headers, records=rows, column_mapping=mapping,
                                      currency=decision["currency"], allow_new_skus=decision["allow_new_skus"] is True,
                                      identity=decision["identity"] if destination == "sales" else "transaction")
```

Add `"identity": decision["identity"]` to the `options` in `_remember`, and `"identity": options.get("identity")` to `_saved_decision`. The row list is not saved, because row numbers belong to one file.

- [ ] **Step 5: Run the tests**

Run: `uv run pytest tests/test_smart_import.py tests/test_smart_import_api.py -q`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/app/services/integrations/smart_import.py backend/tests/test_smart_import.py
git commit -m "feat(import): sales identity and row exclusion in smart import

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/smart_import.py backend/tests/test_smart_import.py
```

---

### Task 2: Give every table its own card

**Files:**
- Modify: `backend/app/services/integrations/smart_import.py`
- Test: `backend/tests/test_smart_import.py`, `backend/tests/test_messy_exports.py`

**Interfaces:**
- Produces: `_discover(filename, content, kind=None, overrides=None) -> list[tuple[ImportTable, str, list[str]]]`, best first. `_plan_table(db, ai, ctx, secret, filename, content, table, kind, lines, known, locations) -> dict`. Each slot gains `tables_in_file: int`.

- [ ] **Step 1: Write the failing test**

Append to `backend/tests/test_smart_import.py`:

```python
async def test_each_sheet_gets_its_own_card_and_token(app_role_db):
    from app.services.integrations.smart_import import confirm_plan, plan_files
    ctx = await seed(app_role_db)
    content = workbook({"Sales": [["SKU", "Qty", "Date"], ["A", 7, "2026-01-01"]],
                        "Stock": [["SKU", "Available Stock", "Warehouse"], ["A", 25, "ST1"]]})
    files = (await plan_files(app_role_db, None, ctx, SECRET, [("book.xlsx", content)]))["files"]
    by_sheet = {f["table"]["sheet"]: f for f in files}
    assert set(by_sheet) == {"Sales", "Stock"}
    assert {f["file_index"] for f in files} == {0}
    assert {f["tables_in_file"] for f in files} == {2}
    assert by_sheet["Stock"]["decision"]["destinations"] == ["inventory"]
    assert by_sheet["Sales"]["decision"]["destinations"] == ["sales"]
    stock = by_sheet["Stock"]
    await confirm_plan(app_role_db, ctx, SECRET, "book.xlsx", content, stock["plan_token"],
                       {**stock["decision"], "allow_new_skus": True})
    assert await scalar(app_role_db, ctx, "SELECT count(*) FROM inventory_levels WHERE tenant_id=:t") == 1
    assert await scalar(app_role_db, ctx, "SELECT count(*) FROM historical_sales WHERE tenant_id=:t") == 0
```

- [ ] **Step 2: Run it and watch it fail**

Run: `uv run pytest tests/test_smart_import.py -k each_sheet -q`
Expected: FAIL. Only one sheet is returned.

- [ ] **Step 3: Return every table from `_discover`**

Replace `_discover`:

```python
def _discover(filename: str, content: bytes, kind: str | None = None, overrides: dict | None = None):
    """Every table in the file, best first, each with the kind that read it best and its letterhead.

    The file is parsed once: large workbooks take seconds per openpyxl load.
    """
    sheets = import_layout._read(filename, content)
    best: dict[str, tuple] = {}
    for candidate in ([kind] if kind else _KINDS):
        try:
            tables = import_layout.discover_tables(filename, content, candidate, header_overrides=overrides,
                                                   sheets=sheets)
        except ValueError:
            continue
        for table in tables:
            if table.sheet not in best or table.score > best[table.sheet][0].score:
                best[table.sheet] = (table, candidate)
    if not best:
        raise ValueError("No data table found in this file")
    found = []
    for table, candidate in sorted(best.values(), key=lambda pair: pair[0].score, reverse=True):
        sheet_rows = next(rows for name, rows, _, _ in sheets if name == table.sheet)
        lines = list(dict.fromkeys(str(v) for row in sheet_rows[:table.header_start - 1] for v in row if v))
        found.append((table, candidate, lines))
    return found
```

- [ ] **Step 4: Plan each table**

Rename `_plan_one` to `_plan_table`, change its signature, and delete its first line (the `_discover` call):

```python
async def _plan_table(db, ai, ctx: AIContext, secret: str, filename: str, content: bytes, table, kind, lines,
                      known, locations) -> dict:
    saved, revision = await _saved_format(db, ctx, table)
```

Change `plan_files` to expand each file:

```python
async def plan_files(db, ai, ctx: AIContext, secret: str, files: list[tuple[str, bytes]], overrides=None) -> dict:
    if not 1 <= len(files) <= MAX_FILES:
        raise ValueError(f"Upload between 1 and {MAX_FILES} files")
    if overrides and len(files) != 1:
        raise ValueError("Choose header rows for one file at a time")
    async with db.session(str(ctx.tenant_id)) as session:
        await _member(session, ctx)
        known, locations = await _workspace_names(session, ctx)
    out = []
    for index, (filename, content) in enumerate(files):
        try:
            tables = await run_in_threadpool(_discover, filename, content, None, overrides)
            slots = [await _plan_table(db, ai, ctx, secret, filename, content, table, kind, lines, known, locations)
                     for table, kind, lines in tables]
            out.extend({"file_index": index, "tables_in_file": len(slots), **slot} for slot in slots)
        except (ValueError, UnicodeDecodeError) as exc:
            out.append({"file_index": index, "filename": filename, "error": str(exc) or "This file could not be read"})
    return {"files": out}
```

In `_verified`, find the token's table among those discovered:

```python
    table = next((found for found, _, _ in _discover(filename, content, kind, claims["overrides"])
                  if found.id in claims["tables"]), None)
    if table is None:
        raise ValueError("File analysis is stale or invalid; analyze this file again")
    return table, _decision(raw_decision, {c.id for c in table.columns}), claims
```

- [ ] **Step 5: Update the sample test helper**

In `backend/tests/test_messy_exports.py`, change `load`:

```python
    table, _, _ = _discover(name, (FIXTURES / name).read_bytes())[0]
```

- [ ] **Step 6: Run the tests**

Run: `uv run pytest tests/test_smart_import.py tests/test_smart_import_api.py tests/test_messy_exports.py -q`
Expected: PASS, including `test_each_file_is_parsed_once_per_request`.

- [ ] **Step 7: Commit**

```bash
git add backend/app/services/integrations/smart_import.py backend/tests/test_smart_import.py backend/tests/test_messy_exports.py
git commit -m "feat(import): give every table in a workbook its own card

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/smart_import.py backend/tests/test_smart_import.py backend/tests/test_messy_exports.py
```

---

### Task 3: Let the user set the header row

**Files:**
- Modify: `backend/app/routers/integrations_hub.py`
- Test: `backend/tests/test_smart_import_api.py`

**Interfaces:**
- Consumes: `plan_files(..., overrides=None)` from Task 2.
- Produces: `POST /integrations/import/plan` accepts an optional form field `overrides`, JSON `{sheet: [first_row, last_row]}`, for one file at a time.

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/test_smart_import_api.py`:

```python
HEADED = b"Report,Generated\nSKU,Available Stock\nA-1,4\n"


async def test_the_header_row_can_be_set_by_hand(client, signed_in_workspace):
    _, headers = await signed_in_workspace("fashion")
    upload = [("files", ("stock.csv", HEADED, "text/csv"))]
    planned = await client.post(PLAN, headers=headers, files=upload, data={"overrides": json.dumps({"CSV": [2, 2]})})
    assert planned.status_code == 200, planned.text
    slot = planned.json()["files"][0]
    assert slot["table"]["header_start"] == 2
    assert slot["decision"]["mapping"]["available"] == "c2"


async def test_header_rows_apply_to_one_file_at_a_time(client, signed_in_workspace):
    _, headers = await signed_in_workspace("fashion")
    upload = [("files", ("a.csv", HEADED, "text/csv")), ("files", ("b.csv", HEADED, "text/csv"))]
    response = await client.post(PLAN, headers=headers, files=upload, data={"overrides": json.dumps({"CSV": [2, 2]})})
    assert response.status_code == 400


async def test_bad_header_rows_are_refused(client, signed_in_workspace):
    _, headers = await signed_in_workspace("fashion")
    upload = [("files", ("stock.csv", HEADED, "text/csv"))]
    assert (await client.post(PLAN, headers=headers, files=upload, data={"overrides": "{nope"})).status_code == 400
```

- [ ] **Step 2: Run them and watch them fail**

Run: `uv run pytest tests/test_smart_import_api.py -k header -q`
Expected: FAIL. The form field is ignored, so the two-file request returns 200.

- [ ] **Step 3: Accept the field**

In `backend/app/routers/integrations_hub.py`, replace `plan_import`:

```python
@router.post("/import/plan")
async def plan_import(
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    tenant_industry: TenantIndustry,
    files: Annotated[list[UploadFile], File()],
    overrides: Annotated[str | None, Form(max_length=2000)] = None,
) -> dict[str, Any]:
    """Smart import, step 1: propose an editable plan for each table in up to 10 files. Writes nothing."""
    if not 1 <= len(files) <= MAX_FILES:
        raise HTTPException(status_code=400, detail=f"Upload between 1 and {MAX_FILES} files at once")
    contents = [(f.filename or f"file-{i + 1}", await _read_upload(f)) for i, f in enumerate(files)]
    header_rows = _decision_json(overrides) if overrides else None
    try:
        return await plan_files(request.app.state.db, getattr(request.app.state, "ai", None),
                                AIContext(tenant_id, user_id, tenant_industry), get_settings().jwt_secret, contents,
                                overrides=header_rows)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
```

- [ ] **Step 4: Run the tests**

Run: `uv run pytest tests/test_smart_import_api.py -q`
Expected: PASS. A header row outside the file returns an `error` slot for that file, which the card shows.

- [ ] **Step 5: Commit**

```bash
git add backend/app/routers/integrations_hub.py backend/tests/test_smart_import_api.py
git commit -m "feat(import): let the user set the header row in smart import

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/routers/integrations_hub.py backend/tests/test_smart_import_api.py
```

---

### Task 4: Add the parity controls to the card

**Files:**
- Modify: `frontend/src/api/integrations.ts`
- Modify: `frontend/src/components/integrations/SmartImport.tsx`
- Test: `frontend/src/components/integrations/SmartImport.test.tsx`

**Interfaces:**
- Consumes: decision keys `identity`, `exclude_rows`, slot key `tables_in_file`, `planImport` overrides.
- Produces: `integrationsApi.planImport(files, overrides?)`. `SmartImport` cards keyed by file and sheet.

- [ ] **Step 1: Write the failing tests**

Append to `SmartImport.test.tsx`:

```tsx
it("shows a card per sheet, named by sheet", async () => {
  api.planImport.mockResolvedValue({ files: [
    { ...stock, tables_in_file: 2, table: { ...stock.table, sheet: "Stock" } },
    { ...stock, tables_in_file: 2, table: { ...stock.table, sheet: "Sales" } },
  ] });
  const { container } = render(<SmartImport />);
  await userEvent.upload(container.querySelector('input[type="file"]')!, [new File(["a"], "stock.csv")]);
  expect(await screen.findByRole("region", { name: "stock.csv · Stock" })).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "stock.csv · Sales" })).toBeInTheDocument();
});

it("sends the sales identity and currency", async () => {
  const card = await planOne({ decision: { ...stock.decision, destinations: ["sales"] } });
  await userEvent.click(within(card).getByLabelText(/Daily or weekly totals/));
  await userEvent.selectOptions(within(card).getByLabelText("Currency of prices"), "INR");
  await userEvent.click(within(card).getByRole("button", { name: "Import this file" }));
  await waitFor(() => expect(api.confirmPlan).toHaveBeenCalled());
  expect(api.confirmPlan.mock.calls[0][2]).toMatchObject({ identity: "period", currency: "INR" });
});

it("leaves chosen rows out", async () => {
  const card = await planOne({});
  await userEvent.type(within(card).getByLabelText("Leave out these rows"), "12, 40");
  await userEvent.tab();
  await userEvent.click(within(card).getByRole("button", { name: "Update preview" }));
  await waitFor(() => expect(api.previewPlan).toHaveBeenCalled());
  expect(api.previewPlan.mock.calls[0][2].exclude_rows).toEqual([12, 40]);
});

it("reads the file again from a chosen header row", async () => {
  const card = await planOne({});
  api.planImport.mockResolvedValue({ files: [{ ...stock, file_index: 0, table: { ...stock.table, header_start: 3, header_end: 3 } }] });
  const first = within(card).getByLabelText("First header row");
  await userEvent.clear(first);
  await userEvent.type(first, "3");
  const last = within(card).getByLabelText("Last header row");
  await userEvent.clear(last);
  await userEvent.type(last, "3");
  await userEvent.click(within(card).getByRole("button", { name: "Read the file again" }));
  await waitFor(() => expect(api.planImport).toHaveBeenLastCalledWith([expect.any(File)], { CSV: [3, 3] }));
  expect(await within(card).findByText(/header row 3/)).toBeInTheDocument();
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run src/components/integrations/SmartImport.test.tsx`
Expected: the four new tests FAIL.

- [ ] **Step 3: Extend the API**

In `frontend/src/api/integrations.ts`, add to `PlanDecision`:

```ts
  identity?: "transaction" | "period" | null;
  exclude_rows?: number[];
```

Add to `FilePlan`:

```ts
  tables_in_file?: number;
```

Replace `planImport`:

```ts
  /** Smart import: one editable plan per table (up to 10 files). Writes nothing. */
  planImport: (files: File[], overrides?: Record<string, [number, number]>) => {
    const form = new FormData();
    files.forEach((file) => form.append("files", file));
    if (overrides) form.append("overrides", JSON.stringify(overrides));
    return apiClient
      .post<{ files: FilePlanSlot[] }>("/integrations/import/plan", form, {
        headers: { "Content-Type": "multipart/form-data" }, timeout: LONG_IMPORT_MS,
      })
      .then((r) => r.data);
  },
```

- [ ] **Step 4: Name and key the cards by sheet**

In `SmartImport.tsx`, add:

```tsx
function cardName(plan: FilePlan) {
  return (plan.tables_in_file ?? 1) > 1 ? `${plan.filename} · ${plan.table.sheet}` : plan.filename;
}
```

Use it for the `aria-label` on the card section and for its `<h4>`, and for the toast and drawer titles. Change the `map` key:

```tsx
    {cards.map((card, index) => <PlanCard key={`${card.plan.file_index}:${card.plan.table.sheet}`} card={card} canImport={canImport}
```

- [ ] **Step 5: Add `reread`**

Inside `SmartImport`:

```tsx
  async function reread(index: number, start: number, end: number) {
    const card = cards[index];
    patch(index, { busy: true, error: null });
    try {
      const { files } = await integrationsApi.planImport([card.file], { [card.plan.table.sheet]: [start, end] });
      const slot = files.find((s): s is FilePlan => !("error" in s) && s.table.sheet === card.plan.table.sheet);
      if (!slot) { patch(index, { busy: false, error: "We couldn't find a table at those rows." }); return; }
      const plan = { ...slot, file_index: card.plan.file_index };
      patch(index, { plan, decision: plan.decision, evaluation: plan, stale: false, busy: false });
    } catch (e) {
      patch(index, { busy: false, error: getErrorMessage(e, "Could not read those rows.") });
    }
  }
```

Pass `onReread={(start, end) => void reread(index, start, end)}` to `PlanCard`, and add `onReread: (start: number, end: number) => void` to its props.

- [ ] **Step 6: Add the controls**

Add this component to `SmartImport.tsx`:

```tsx
function FileOptions({ card, onEdit, onReread }: {
  card: Card; onEdit: (c: Partial<PlanDecision>) => void; onReread: (start: number, end: number) => void;
}) {
  const { decision, plan } = card;
  const [rows, setRows] = useState((decision.exclude_rows ?? []).join(", "));
  const [first, setFirst] = useState(plan.table.header_start);
  const [last, setLast] = useState(plan.table.header_end);
  return <div className="space-y-3">
    {decision.destinations.includes("sales") && <fieldset className="space-y-1"><legend className="mb-1 font-medium">If this file is uploaded again</legend>
      <label className="block"><input type="radio" name={`identity-${plan.plan_token}`} checked={(decision.identity ?? "transaction") === "transaction"}
        onChange={() => onEdit({ identity: "transaction" })} /> Individual sales (identical rows are skipped)</label>
      <label className="block"><input type="radio" name={`identity-${plan.plan_token}`} checked={decision.identity === "period"}
        onChange={() => onEdit({ identity: "period" })} /> Daily or weekly totals (corrections replace)</label>
    </fieldset>}
    <Select label="Currency of prices" value={decision.currency ?? ""} onChange={(e) => onEdit({ currency: e.target.value || null })}>
      <option value="">Workspace default</option><option value="INR">INR</option><option value="USD">USD</option>
    </Select>
    <label className="flex flex-col gap-1">Leave out these rows
      <input className="input" value={rows} placeholder="For example 12, 40" onChange={(e) => setRows(e.target.value)}
        onBlur={() => onEdit({ exclude_rows: rows.split(",").map((n) => Number(n.trim())).filter((n) => Number.isInteger(n) && n > 0) })} />
    </label>
    <div className="grid gap-2 sm:grid-cols-3 sm:items-end">
      <label className="flex flex-col gap-1">First header row<input className="input" type="number" min={1} value={first}
        onChange={(e) => setFirst(Number(e.target.value))} /></label>
      <label className="flex flex-col gap-1">Last header row<input className="input" type="number" min={first} value={last}
        onChange={(e) => setLast(Number(e.target.value))} /></label>
      <Button size="sm" variant="secondary" disabled={card.busy} onClick={() => onReread(first, last)}>Read the file again</Button>
    </div>
  </div>;
}
```

Render `<FileOptions card={card} onEdit={onEdit} onReread={onReread} />` at the end of the `Review or change the details` block. Add `key={plan.plan_token}` so its local state resets after a re-read.

Add `user_excluded: "you left this out"` to the `EXCLUSION` map.

- [ ] **Step 7: Run the tests and type checks**

Run: `npx vitest run src/components/integrations && npm run typecheck`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/api/integrations.ts frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
git commit -m "feat(import): sheets, identity, currency, row and header controls

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/api/integrations.ts frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
```

---

### Task 5: Keep the strict path for `retail_v2` files

**Files:**
- Create: `frontend/src/components/integrations/RetailV2Card.tsx`
- Modify: `frontend/src/components/integrations/SmartImport.tsx`
- Test: `frontend/src/components/integrations/SmartImport.test.tsx`

**Interfaces:**
- Consumes: `integrationsApi.v2Preview(file)`, `integrationsApi.v2Confirm(file, token)`.
- Produces: `RetailV2Card({ file, canImport, onImported })`. `isRetailV2(file) -> Promise<boolean>`.

- [ ] **Step 1: Write the failing test**

In `SmartImport.test.tsx`, add `v2Preview: vi.fn(), v2Confirm: vi.fn()` to the hoisted `api`, then append:

```tsx
it("sends retail_v2 files down their strict path", async () => {
  api.v2Preview.mockResolvedValue({ schema: "retail_v2.0.inventory", row_count: 4, headers: [], errors: [], can_confirm: true, preview_token: "v2-tok" });
  api.v2Confirm.mockResolvedValue({ rows: 4, inserted: 4, skipped: 0 });
  api.planImport.mockResolvedValue({ files: [] });
  const onImported = vi.fn();
  const { container } = render(<SmartImport onImported={onImported} />);
  const file = new File(["# retail_v2.0.inventory\nsku,qty\nA,1\n"], "stock.csv");
  await userEvent.upload(container.querySelector('input[type="file"]')!, [file]);
  const card = await screen.findByRole("region", { name: "stock.csv" });
  await within(card).findByText(/retail_v2.0.inventory · 4 rows/);
  expect(api.planImport).not.toHaveBeenCalled();
  await userEvent.click(within(card).getByRole("button", { name: "Import this file" }));
  await waitFor(() => expect(api.v2Confirm).toHaveBeenCalledWith(file, "v2-tok"));
  await waitFor(() => expect(onImported).toHaveBeenCalledWith({ destinations: { inventory: { inventory_rows: 4 } }, rows_excluded: 0 }));
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx vitest run src/components/integrations/SmartImport.test.tsx -t retail_v2`
Expected: FAIL.

- [ ] **Step 3: Write the card**

Create `frontend/src/components/integrations/RetailV2Card.tsx`:

```tsx
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { integrationsApi, type PlanConfirmResult, type V2Preview } from "@/api/integrations";
import { Button } from "@/components/ui/Button";
import { getErrorMessage } from "@/utils/errors";

export async function isRetailV2(file: File): Promise<boolean> {
  if (!/\.(csv|tsv)$/i.test(file.name)) return false;
  const probe = file.slice(0, 512);
  return typeof probe.text === "function" && (await probe.text()).includes("retail_v2.0.");
}

function asResult(schema: string, inserted: number, skipped: number): PlanConfirmResult {
  if (schema.endsWith(".inventory")) return { destinations: { inventory: { inventory_rows: inserted } }, rows_excluded: 0 };
  return { destinations: { sales: { sales_rows: inserted + skipped } }, rows_excluded: 0 };
}

/** Versioned retail_v2 files are checked against their contract, not planned. */
export function RetailV2Card({ file, canImport, onImported }: {
  file: File; canImport: boolean; onImported?: (result: PlanConfirmResult) => void;
}) {
  const [preview, setPreview] = useState<V2Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    integrationsApi.v2Preview(file)
      .then((next) => { if (active) setPreview(next); })
      .catch((e) => { if (active) setError(getErrorMessage(e, "This file could not be checked.")); });
    return () => { active = false; };
  }, [file]);

  async function confirm() {
    if (!preview) return;
    setBusy(true); setError(null);
    try {
      const confirmed = await integrationsApi.v2Confirm(file, preview.preview_token);
      const inserted = Number(confirmed.inserted ?? 0);
      const skipped = Number(confirmed.skipped ?? 0);
      setDone(`Imported ${inserted} rows, ${skipped} already there`);
      toast.success(`${file.name}: imported`);
      onImported?.(asResult(preview.schema, inserted, skipped));
    } catch (e) {
      setError(getErrorMessage(e, "Import failed. No records were posted."));
    } finally {
      setBusy(false);
    }
  }

  return <section aria-label={file.name} className="space-y-2 rounded-xl border border-line bg-surface-2 p-3 text-xs">
    <h4 className="text-sm font-medium text-content">{file.name}</h4>
    {preview && <p className="font-medium">{preview.schema} · {preview.row_count} rows</p>}
    {preview && (preview.errors.length > 0
      ? <ul role="alert" className="space-y-1">{preview.errors.map((item) => <li key={`${item.row}-${item.code}`}>Row {item.row}: {item.message}</li>)}</ul>
      : <p>Workspace references and financial checks passed.</p>)}
    {error && <p role="alert">{error}</p>}
    {done ? <p role="status">{done}</p> : <Button size="sm" variant="secondary" loading={busy} onClick={() => void confirm()}
      disabled={!canImport || busy || !preview?.can_confirm}>Import this file</Button>}
  </section>;
}
```

- [ ] **Step 4: Split them off in `SmartImport`**

Add state and change the top of `plan`:

```tsx
  const [retail, setRetail] = useState<File[]>([]);
```

```tsx
  async function plan(list: File[]) {
    if (!list.length) return;
    if (list.length > MAX_FILES) { setError(`Choose at most ${MAX_FILES} files at once.`); return; }
    setPlanning(true); setError(null); setCards([]); setFailed([]); setRetail([]);
    try {
      const checks = await Promise.all(list.map(isRetailV2));
      const planned = list.filter((_, i) => !checks[i]);
      setRetail(list.filter((_, i) => checks[i]));
      if (!planned.length) return;
      const { files } = await integrationsApi.planImport(planned);
      setCards(files.filter((s): s is FilePlan => !("error" in s)).map((plan) => ({
        file: planned[plan.file_index], plan, decision: plan.decision, evaluation: plan, stale: false,
        busy: false, error: null, result: null,
      })));
      setFailed(files.filter((s): s is Extract<FilePlanSlot, { error: string }> => "error" in s));
```

Render the cards above the planned ones:

```tsx
    {retail.map((file) => <RetailV2Card key={file.name} file={file} canImport={canImport} onImported={onImported} />)}
```

Change the prop type on `SmartImport`:

```tsx
export function SmartImport({ onImported }: { onImported?: (result: PlanConfirmResult) => void }) {
```

and in `confirm`, call `onImported?.(result);`.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run src/components/integrations && npm run typecheck`
Expected: PASS. If jsdom's `File.slice(...).text` is missing, the test needs a polyfill in the test file for that one case. Keep the guard in `isRetailV2`.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/integrations/RetailV2Card.tsx frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
git commit -m "feat(import): keep the strict path for retail_v2 files

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/components/integrations/RetailV2Card.tsx frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
```

---

### Task 6: Build the Add your data dialog

**Files:**
- Create: `frontend/src/components/integrations/AddDataDialog.tsx`
- Test: `frontend/src/components/integrations/AddDataDialog.test.tsx` (create)
- Modify: `frontend/src/components/integrations/SmartImport.tsx`

**Interfaces:**
- Produces: `AddDataDialog({ open, onClose, expected, onImported, onUseTemplate })`. `type ExpectedData = "sales" | "inventory" | "products"`, exported from `SmartImport.tsx`. `SmartImport` gains `expected?: ExpectedData`.

- [ ] **Step 1: Write the failing tests**

Create `frontend/src/components/integrations/AddDataDialog.test.tsx`:

```tsx
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { AddDataDialog } from "./AddDataDialog";
import { useAuthStore } from "@/stores/auth";

const api = vi.hoisted(() => ({ planImport: vi.fn(), previewPlan: vi.fn(), confirmPlan: vi.fn() }));
vi.mock("@/api/integrations", () => ({ integrationsApi: api }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const slot = (filename: string, destinations: string[], file_index = 0) => ({
  file_index, filename, plan_token: filename, plan_source: "rules", ai_state: "disabled",
  table: { sheet: "CSV", header_start: 1, header_end: 1, rows_total: 2 }, columns: [], provenance: {},
  decision: { destinations, mapping: {}, transforms: { parse_variant: false, group_pieces: false }, size_map: {}, period: null, currency: null },
  unusable_reason: null, warnings: [], exclusions: [], size_codes: [], missing: {},
  preview: { source_rows: 2, excluded_rows: 0, output_rows: 2, items: 2, locations: 0, conflicts: 0, before: [], after: [] },
  report: { status: "ready", used: [], left_out: [], questions: [], notes: [] },
});

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ role: "owner" } as never);
});

async function upload(names: string[]) {
  await userEvent.upload(screen.getByLabelText(/Drop up to 10 report files/), names.map((name) => new File(["a"], name)));
}

it("offers the template only when the page has one", async () => {
  const useTemplate = vi.fn();
  const { rerender } = render(<AddDataDialog open onClose={vi.fn()} onUseTemplate={useTemplate} />);
  await userEvent.click(screen.getByRole("button", { name: "Use our template" }));
  expect(useTemplate).toHaveBeenCalled();
  rerender(<AddDataDialog open onClose={vi.fn()} />);
  expect(screen.queryByRole("button", { name: "Use our template" })).toBeNull();
});

it("renders nothing while closed", () => {
  render(<AddDataDialog open={false} onClose={vi.fn()} />);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("says so when a file is not what the page expected, and still imports it", async () => {
  api.planImport.mockResolvedValue({ files: [slot("stock.csv", ["inventory"])] });
  render(<AddDataDialog open onClose={vi.fn()} expected="sales" />);
  await upload(["stock.csv"]);
  const card = await screen.findByRole("region", { name: "stock.csv" });
  expect(card).toHaveTextContent("This looks like stock levels, not sales. We'll import it as stock levels.");
  expect(within(card).getByRole("button", { name: "Import this file" })).toBeEnabled();
});

it("says nothing when the file matches", async () => {
  api.planImport.mockResolvedValue({ files: [slot("sales.csv", ["period_sales"])] });
  render(<AddDataDialog open onClose={vi.fn()} expected="sales" />);
  await upload(["sales.csv"]);
  const card = await screen.findByRole("region", { name: "sales.csv" });
  expect(card).not.toHaveTextContent("This looks like");
});

it("puts matching files first", async () => {
  api.planImport.mockResolvedValue({ files: [slot("sales.csv", ["sales"], 0), slot("stock.csv", ["inventory"], 1)] });
  render(<AddDataDialog open onClose={vi.fn()} expected="inventory" />);
  await upload(["sales.csv", "stock.csv"]);
  await screen.findByRole("region", { name: "stock.csv" });
  expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual(["stock.csv", "sales.csv"]);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run src/components/integrations/AddDataDialog.test.tsx`
Expected: FAIL, because the module does not exist.

- [ ] **Step 3: Add `expected` to `SmartImport`**

In `SmartImport.tsx`, add above the component:

```tsx
export type ExpectedData = "sales" | "inventory" | "products";

const EXPECTED: Record<ExpectedData, { label: string; destinations: PlanDestination[] }> = {
  sales: { label: "sales", destinations: ["sales", "period_sales"] },
  inventory: { label: "stock levels", destinations: ["inventory"] },
  products: { label: "a product list", destinations: ["products"] },
};
const NAMES: Record<PlanDestination, string> = {
  sales: "sales", period_sales: "sales", inventory: "stock levels", products: "a product list",
};

function matches(expected: ExpectedData | undefined, destinations: PlanDestination[]) {
  return !expected || destinations.some((d) => EXPECTED[expected].destinations.includes(d));
}
```

Change the signature:

```tsx
export function SmartImport({ onImported, expected }: { onImported?: (result: PlanConfirmResult) => void; expected?: ExpectedData }) {
```

Sort cards when they arrive, by replacing the `setCards(...)` call's array:

```tsx
      setCards(files.filter((s): s is FilePlan => !("error" in s)).map((plan) => ({
        file: planned[plan.file_index], plan, decision: plan.decision, evaluation: plan, stale: false,
        busy: false, error: null, result: null,
      })).sort((a, b) => Number(matches(expected, b.decision.destinations)) - Number(matches(expected, a.decision.destinations))));
```

Pass `expected={expected}` to `PlanCard`, add `expected?: ExpectedData` to its props, and render this right after the status line:

```tsx
    {!unusable && !matches(expected, decision.destinations) && <p className="text-xs text-content-muted">
      This looks like {NAMES[decision.destinations[0]]}, not {EXPECTED[expected!].label}. We'll import it as {NAMES[decision.destinations[0]]}.
    </p>}
```

- [ ] **Step 4: Write the dialog**

Create `frontend/src/components/integrations/AddDataDialog.tsx`:

```tsx
import type { PlanConfirmResult } from "@/api/integrations";
import { Drawer } from "@/components/ui/Drawer";
import { SmartImport, type ExpectedData } from "./SmartImport";

export function AddDataDialog({ open, onClose, expected, onImported, onUseTemplate }: {
  open: boolean;
  onClose: () => void;
  expected?: ExpectedData;
  onImported?: (result: PlanConfirmResult) => void;
  /** Opens the page's own template import, which stays as it is. */
  onUseTemplate?: () => void;
}) {
  return <Drawer open={open} onClose={onClose} width="lg" title="Add your data"
    description="Drop in any export. We'll work out what's in it, and ask if we're not sure.">
    <SmartImport expected={expected} onImported={onImported} />
    {onUseTemplate && <p className="mt-4 text-xs text-content-muted">Prefer a template?{" "}
      <button type="button" className="underline" onClick={onUseTemplate}>Use our template</button></p>}
  </Drawer>;
}
```

- [ ] **Step 5: Run the tests**

Run: `npx vitest run src/components/integrations && npm run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/integrations/AddDataDialog.tsx frontend/src/components/integrations/AddDataDialog.test.tsx frontend/src/components/integrations/SmartImport.tsx
git commit -m "feat(import): add the Add your data dialog

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/components/integrations/AddDataDialog.tsx frontend/src/components/integrations/AddDataDialog.test.tsx frontend/src/components/integrations/SmartImport.tsx
```

---

### Task 7: Open it from Inventory, Products and SKUs

**Files:**
- Modify: `frontend/src/pages/Inventory.tsx`, `frontend/src/pages/Inventory.test.tsx`
- Modify: `frontend/src/pages/Products.tsx`
- Modify: `frontend/src/pages/Skus.tsx`

**Interfaces:**
- Consumes: `AddDataDialog`. `ImportModal` keeps every prop it has today.

- [ ] **Step 1: Update the Inventory tests first**

In `Inventory.test.tsx`, the two tests at lines 190 and 205 click `Import stock` and then reach the mocked modal. Add one click between them:

```tsx
  fireEvent.click(await screen.findByRole("button", { name: "Import stock" }));
  fireEvent.click(await screen.findByRole("button", { name: "Use our template" }));
  fireEvent.click(screen.getByRole("button", { name: "Parse test file" }));
```

Append:

```tsx
it("opens the agent from the import button, expecting stock", async () => {
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "Import stock" }));
  expect(await screen.findByRole("dialog", { name: "Add your data" })).toBeInTheDocument();
});
```

Use whatever setup helper the neighbouring tests in that file use in place of `setup()`.

Run: `npx vitest run src/pages/Inventory.test.tsx`
Expected: FAIL, because no `Use our template` button exists yet.

- [ ] **Step 2: Switch Inventory**

In `frontend/src/pages/Inventory.tsx`:

```tsx
import { AddDataDialog } from "@/components/integrations/AddDataDialog";
```

Add beside `importOpen`:

```tsx
  const [templateOpen, setTemplateOpen] = useState(false);
```

Replace the `ImportModal` line with:

```tsx
    <AddDataDialog open={importOpen} onClose={() => setImportOpen(false)} expected="inventory"
      onImported={() => void qc.invalidateQueries()}
      onUseTemplate={() => { setImportOpen(false); setTemplateOpen(true); }} />
    <ImportModal open={templateOpen} onClose={() => setTemplateOpen(false)} title="Import warehouse stock" description="Upload current quantities for each SKU and store" requiredColumns={REQUIRED_COLUMNS} optionalColumns={OPTIONAL_COLUMNS} tip="Use the same store names as your sales history. Re-importing updates the existing SKU/store position." onParse={handleParse} onImport={handleImport} onDownloadTemplate={downloadInventoryTemplate} />
```

- [ ] **Step 3: Run the Inventory tests**

Run: `npx vitest run src/pages/Inventory.test.tsx`
Expected: PASS.

- [ ] **Step 4: Switch SKUs**

In `frontend/src/pages/Skus.tsx`, import `AddDataDialog` and add:

```tsx
  const [templateOpen, setTemplateOpen] = useState(false);
```

Rename the button at line 271:

```tsx
            <Button variant="secondary" icon={<Upload size={14} aria-hidden="true" />} onClick={() => setImportOpen(true)}>Import data</Button>
```

Add above the `ImportModal`, and point the modal at the template state:

```tsx
      <AddDataDialog open={importOpen} onClose={() => setImportOpen(false)} expected="products"
        onImported={() => void qc.invalidateQueries()}
        onUseTemplate={() => { setImportOpen(false); setTemplateOpen(true); }} />
      <ImportModal
        open={templateOpen}
        onClose={() => setTemplateOpen(false)}
```

The rest of the modal's props stay the same.

- [ ] **Step 5: Switch Products**

In `frontend/src/pages/Products.tsx`, import `AddDataDialog`, and add:

```tsx
  const [addDataOpen, setAddDataOpen] = useState(false);
```

Change the `Import CSV` button at line 293:

```tsx
            <Button variant="secondary" icon={<Upload size={14} aria-hidden="true" />} onClick={() => setAddDataOpen(true)}>Import data</Button>
```

Add above the `ImportModal`, which stays as it is for Single Product and for the template:

```tsx
      <AddDataDialog open={addDataOpen} onClose={() => setAddDataOpen(false)} expected="products"
        onImported={() => void qc.invalidateQueries()}
        onUseTemplate={() => { setAddDataOpen(false); setModalTab("import"); setAddProductOpen(true); }} />
```

- [ ] **Step 6: Run the page tests and type checks**

Run: `npx vitest run src/pages && npm run typecheck`
Expected: PASS. Fix any test that looked for `Import CSV` by name.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/pages/Inventory.tsx frontend/src/pages/Inventory.test.tsx frontend/src/pages/Products.tsx frontend/src/pages/Skus.tsx
git commit -m "feat(import): open the agent from every catalogue import button

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/pages/Inventory.tsx frontend/src/pages/Inventory.test.tsx frontend/src/pages/Products.tsx frontend/src/pages/Skus.tsx
```

---

### Task 8: Move Integrations and onboarding across, and remove the old uploader

**Files:**
- Modify: `frontend/src/pages/Integrations.tsx`, `frontend/src/pages/Integrations.test.tsx`
- Modify: `frontend/src/pages/onboarding/StepData.tsx`, `frontend/src/pages/onboarding/StepData.test.tsx`
- Delete: `frontend/src/components/integrations/ImportUploader.tsx`, `frontend/src/components/integrations/ImportUploader.test.tsx`

**Interfaces:**
- Consumes: `SmartImport` with `onImported(result: PlanConfirmResult)`.

- [ ] **Step 1: Rewrite the Integrations tests**

In `Integrations.test.tsx`, change the hoisted mock and replace the first two tests:

```tsx
const api = vi.hoisted(() => ({ planImport: vi.fn(), previewPlan: vi.fn(), confirmPlan: vi.fn(), success: vi.fn(), catalog: vi.fn(), disconnect: vi.fn() }));
```

```tsx
  const slot = { file_index: 0, filename: "sales.csv", plan_token: "t", plan_source: "rules", ai_state: "disabled",
    table: { sheet: "CSV", header_start: 1, header_end: 1, rows_total: 1 }, columns: [], provenance: {},
    decision: { destinations: ["sales"], mapping: {}, transforms: { parse_variant: false, group_pieces: false }, size_map: {}, period: null, currency: null },
    unusable_reason: null, warnings: [], exclusions: [], size_codes: [], missing: {},
    preview: { source_rows: 1, excluded_rows: 0, output_rows: 1, items: 1, locations: 0, conflicts: 0, before: [], after: [] },
    report: { status: "ready", used: [], left_out: [], questions: [], notes: [] } };

  it("has one upload path, with no kind to choose", async () => {
    render(<QueryClientProvider client={new QueryClient()}><UploadPanel /></QueryClientProvider>);
    expect(screen.getByText(/Drop up to 10 report files/)).toBeInTheDocument();
    expect(screen.queryByText("What are you importing?")).toBeNull();
  });

  it("refreshes the workspace after an import", async () => {
    api.planImport.mockResolvedValue({ files: [slot] });
    api.confirmPlan.mockResolvedValue({ destinations: { sales: { sales_rows: 1 } }, rows_excluded: 0 });
    const client = new QueryClient();
    client.setQueryData(["dashboard-forecast", "fashion"], { rows: [{ p50: 10 }] });
    client.setQueryData(["dashboard-history", "fashion"], { series: [] });
    const { container } = render(<QueryClientProvider client={client}><UploadPanel /></QueryClientProvider>);
    const user = userEvent.setup();
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, new File(["sku,qty,date"], "sales.csv"));
    const card = await screen.findByRole("region", { name: "sales.csv" });
    await user.click(within(card).getByRole("button", { name: "Import this file" }));
    await waitFor(() => expect(client.getQueryState(["dashboard-forecast", "fashion"])?.isInvalidated).toBe(true));
    expect(client.getQueryState(["dashboard-history", "fashion"])?.isInvalidated).toBe(true);
  });
```

- [ ] **Step 2: Rewrite the StepData tests**

Replace `StepData.test.tsx`:

```tsx
import { createRef } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StepData } from "./StepData";
import type { StepHandle } from "./types";
import { useAuthStore } from "@/stores/auth";

const api = vi.hoisted(() => ({ planImport: vi.fn(), previewPlan: vi.fn(), confirmPlan: vi.fn(), success: vi.fn() }));
vi.mock("@/api/integrations", () => ({ integrationsApi: api }));
vi.mock("react-hot-toast", () => ({ default: { success: api.success, error: vi.fn() } }));

const slot = { file_index: 0, filename: "items.csv", plan_token: "t", plan_source: "rules", ai_state: "disabled",
  table: { sheet: "CSV", header_start: 1, header_end: 1, rows_total: 2 }, columns: [], provenance: {},
  decision: { destinations: ["products", "sales"], mapping: {}, transforms: { parse_variant: false, group_pieces: false }, size_map: {}, period: null, currency: null },
  unusable_reason: null, warnings: [], exclusions: [], size_codes: [], missing: {},
  preview: { source_rows: 2, excluded_rows: 0, output_rows: 2, items: 2, locations: 0, conflicts: 0, before: [], after: [] },
  report: { status: "ready", used: [], left_out: [], questions: [], notes: [] } };

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ role: "owner" } as never);
  api.planImport.mockResolvedValue({ files: [slot] });
  api.confirmPlan.mockResolvedValue({ destinations: { products: { skus_created: 2 }, sales: { sales_rows: 40 } }, rows_excluded: 0 });
});

it("takes one upload for everything and records what arrived", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const ref = createRef<StepHandle>();
  const { container } = render(<QueryClientProvider client={new QueryClient()}>
    <StepData ref={ref} thisStep="data" save={save} /></QueryClientProvider>);
  await userEvent.upload(container.querySelector('input[type="file"]') as HTMLInputElement, new File(["a"], "items.csv"));
  const card = await screen.findByRole("region", { name: "items.csv" });
  await userEvent.click(within(card).getByRole("button", { name: "Import this file" }));
  await waitFor(() => expect(api.confirmPlan).toHaveBeenCalled());
  await within(card).findByText(/Imported/);
  await ref.current!.submit();
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ step_meta: { skus: 2, sales_rows: 40 } }));
});
```

- [ ] **Step 3: Run them and watch them fail**

Run: `npx vitest run src/pages/Integrations.test.tsx src/pages/onboarding/StepData.test.tsx`
Expected: FAIL.

- [ ] **Step 4: Switch Integrations**

In `frontend/src/pages/Integrations.tsx`, delete `UPLOAD_KINDS` and the `ImportUploader` and `SegmentedControl` imports if nothing else uses them, and replace `UploadPanel`:

```tsx
export function UploadPanel() {
  const queryClient = useQueryClient();
  return <SmartImport onImported={() => void queryClient.invalidateQueries()} />;
}
```

At line 683, change the call:

```tsx
              <UploadPanel />
```

The panel used to close after one import. It now stays open, so a customer can finish several files. If `closeAndRefresh` is left unused, remove it.

- [ ] **Step 5: Switch onboarding**

Replace the top half of `frontend/src/pages/onboarding/StepData.tsx`:

```tsx
import clsx from "clsx";
import { Plug } from "@/components/ui/icons";
import { forwardRef, useImperativeHandle, useState } from "react";

import type { PlanConfirmResult } from "@/api/integrations";
import { SmartImport } from "@/components/integrations/SmartImport";
import { OnboardingHelper } from "@/components/ai/OnboardingHelper";
import type { StepHandle, StepProps } from "./types";

export const StepData = forwardRef<StepHandle, StepProps>(function StepData(
  { nextStep, thisStep, save },
  ref,
) {
  const [counts, setCounts] = useState({ skus: 0, sales_rows: 0 });

  const onImported = ({ destinations }: PlanConfirmResult) =>
    setCounts((c) => ({
      skus: c.skus + Number(destinations.products?.skus_created ?? 0),
      sales_rows: c.sales_rows + Number(destinations.sales?.sales_rows ?? 0),
    }));

  useImperativeHandle(ref, () => ({
    submit: async () => {
      await save({ mark_step: thisStep, current_step: nextStep, step_meta: counts });
      return true;
    },
  }));

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-line bg-surface p-5">
        <h3 className="font-heading text-sm font-semibold text-content">Add your data</h3>
        <p className="mb-3 text-xs text-content-subtle">Product lists, stock and sales. Any export works, in any order.</p>
        <SmartImport onImported={onImported} />
      </div>
```

Keep the existing `<OnboardingHelper />` and the "Prefer a live feed?" note below it unchanged.

- [ ] **Step 6: Delete the old uploader**

```bash
git rm frontend/src/components/integrations/ImportUploader.tsx frontend/src/components/integrations/ImportUploader.test.tsx
```

Search for leftovers. `src/utils/uploadSummary.ts` and `integrationsApi.analyze` or `upload` may now be unused by the UI. The endpoints stay, so leave the API methods, and remove only code `npm run lint` reports as unused.

- [ ] **Step 7: Run all frontend checks**

Run: `npm run typecheck && npm run lint && npm test`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/pages/Integrations.tsx frontend/src/pages/Integrations.test.tsx frontend/src/pages/onboarding/StepData.tsx frontend/src/pages/onboarding/StepData.test.tsx
git commit -m "feat(import): one upload path in integrations and onboarding

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/pages/Integrations.tsx frontend/src/pages/Integrations.test.tsx frontend/src/pages/onboarding/StepData.tsx frontend/src/pages/onboarding/StepData.test.tsx frontend/src/components/integrations/ImportUploader.tsx frontend/src/components/integrations/ImportUploader.test.tsx
```

---

### Task 9: Verify the stage

**Files:** none.

- [ ] **Step 1: Run the checks**

Run from `backend/`: `uv run pytest tests/test_smart_import.py tests/test_smart_import_api.py tests/test_import_plan.py tests/test_import_report.py tests/test_messy_exports.py tests/test_import_confirmation.py tests/test_ingestion_readiness.py -q`
Run from `frontend/`: `npm run typecheck && npm run lint && npm test`
Expected: PASS.

- [ ] **Step 2: Walk every door in the running app**

Use the Browser pane with the isolated launcher pattern. Open the import from Inventory, Products, SKUs, Integrations and onboarding. On Inventory, Products and SKUs, confirm that `Use our template` opens the original modal and that Single Product still works on Products. Upload a two-sheet workbook and a `retail_v2` file. On the Sales path, confirm the "If this file is uploaded again" choice appears. Check at phone width. Take a screenshot as proof.

- [ ] **Step 3: Report**

State the commands run and their real output, and list any check that was skipped.
