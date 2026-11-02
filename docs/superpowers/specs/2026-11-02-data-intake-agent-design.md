# Data Intake Agent — design

Date: 2026-11-02 · Status: approved in chat section by section, spec awaiting review

Builds on `2026-10-27-ai-smart-import-design.md`. That spec's plan → preview →
confirm pipeline stays; this one changes how a plan is reached and explained.

## Problem

Customers rarely use our templates, and sending templates is slow. Smart Import
already reads messy report exports, but it sits behind an option on Integrations,
unused columns vanish without explanation, and the user is told almost nothing
about what to change or what else to upload. Other gaps found while reading the code:

- Inventory, Products and SKUs still lead with a template upload.
- Column meaning comes from header names only. Nothing reads the values.
- `merge_ai` discards the AI's per-column confidence.
- AI is off unless a workspace enables `ai_enabled` and `ai_import_plan`, and pharma
  defaults to sharing `disabled`. A feature that depends on AI would miss most customers.

Four problems must be fixed before every upload goes through this path. Stage 1
and 2 each start from a failing test.

1. **Date dead end.** `import_rows` calls `resolve_dates(..., None)`, which refuses any
   file with `03/04/2026`-style dates, even when another row such as `25/04/2026` proves
   the order. Smart Import has no way to choose an order, so the user is stuck.
   Confirmed by running `resolve_dates`. An earlier draft of this spec called this a
   silent misread; that was wrong for the sales path, because this guard exists.
2. **New SKU dead end.** `confirm_plan` calls `import_rows` and `_get_or_create_sku`
   without allowing new SKUs, so a stock or sales file with unknown codes and no
   `products` destination is refused, and Smart Import has no review for it.
3. **Weak price aliases.** `amount`, `rate`, `cost`, `costprice` and `unitcost` all
   alias to `price`, so a row total or a cost can be stored as a selling price.
   Confirmed by running `rules_mapping`.
4. **Personal details are stored.** `_source_columns` keeps every unmapped column on
   the row, so a customer phone number in an upload is saved in `source_columns`.
   Confirmed by running `map_product_row` and `map_inventory_row`.

Two more gaps decide what "one door" can replace:

- Smart Import cannot store `unit_cost`, `lead_time_days`, `moq`, `safety_stock` or
  `reorder_point`, although `skus` has these columns, the SKU template carries them and
  the readiness check asks for cost and lead time. Today a `Cost Price` column is dropped.
- The Products and SKUs template path writes through `productsApi` and `skusApi`,
  including product-level fields (`subcategory`, `status`, `external_id`) that Smart
  Import does not write, and the Products modal holds the Single Product entry form.

## Goals

1. One **Add your data** screen behind every import button.
2. Accept any spreadsheet export without a template.
3. Recognise a column by its name or its contents, whatever it is called.
4. For every file, show what was used, what was left out and why, and what would
   make the left-out data usable.
5. Ask the user, one question at a time, only when an answer would change the numbers.
6. After import, say what the data switched on and what to upload next.
7. Work with AI off; do better with AI on.

Non-goals: chat with the agent; LLM-driven control flow; a server-side holding area
for unconfirmed rows; PDF, scans or photos; cross-file joins; pharma batch and expiry
or electronics serial numbers, which show as `not_stored_yet` until they exist;
changing what the AI may see; removing the template import path.

## Decisions taken

| Decision | Choice |
|---|---|
| Experience | Guided review per file, with pop-up questions |
| AI switch-on | Own checks for everyone; owner/admin gets a one-click offer when stuck |
| Placement | One door everywhere; template stays as a small link |
| File types | CSV, TSV, TXT, XLSX, XLSM and old XLS |
| Build approach | Grow Smart Import; no LLM-run process; no holding area |

## User experience

Each file gets a card with a status line, then:

- **What we'll use** — plain summary ("stock levels for 1,240 items across 6 stores"),
  mapped columns, before/after preview.
- **What we left out** — every unused column with a reason, and a fix where one exists.
- **Quick questions** — one at a time, with example values and a skip option.
- **Import this file** — nothing is written before this.

After an import, a **Next steps** panel shows what was switched on and what to add next.

A file with no usable table says why and which report to ask for. Each table detected
in a workbook gets its own card, so a second sheet is never silently ignored. Viewers
see the report but cannot import.

## How a column gets its meaning

Evaluated in order; each step only considers what is still unresolved.

1. **Saved answers** — the workspace's confirmed mapping for this table fingerprint,
   through the existing `_compatible` check.
2. **Column name** — shared aliases plus a longer planner list.
3. **Contents check** (new, local, no LLM) — see below.
4. **AI** — when policy allows. Existing `import_plan` task, input unchanged. It fills
   gaps and picks from the closed vocabulary. Its confidence is now kept.

### Contents check (`column_profiler.py`)

Pure functions over a table plus the workspace's known SKU codes and locations.

| Signal | Suggests |
|---|---|
| ≥ 95% of values match known SKU codes | `sku` |
| Mostly unique, code-shaped values | `sku` (medium) |
| Valid GTIN check digit | `gtin` |
| Values parse as dates | `timestamp` |
| Values matching known locations | `warehouse` |
| Recognised size or colour words | `size` / `color` |
| Phone, email, PAN, Aadhaar, GSTIN patterns | excluded as personal details |

Barcodes are checked first, and purely numeric personal patterns (phone, Aadhaar) also
need a supporting label or checksum, so a 12-digit barcode column is not dropped as
personal data.

**Maths checks** compare columns across rows. If quantity × A ≈ B on at least 95% of
rows, within 1%, then A is unit price and B is line revenue. Thresholds are tuned on
the sample set and fixed by tests. A failing check does not prove a mapping wrong, but
it removes "sure" from a weak price alias.

### Outcome for each column

- **Sure** — used, listed under What we'll use, editable.
- **Two plausible meanings** — asked, with the best guess preselected.
- **No idea** — left out with a reason.

### Number-column rule

`quantity, available, reserved, inbound, price, revenue, cogs, discount, returns,
timestamp` are never auto-applied from contents or AI alone. They need a strong name
match (any alias not listed as weak below), a saved answer, a passing maths check, or
the user's answer. Otherwise they become a question, with the suggestion preselected.
This changes two current behaviours: `merge_ai` no longer auto-applies these fields,
and the first date column is no longer assumed to be `timestamp` without asking.

A preselected guess is display only. It stays out of `decision.mapping` until the user
confirms it, so the server can never write an unanswered guess. Because each question
offers skip, an open question costs one click.

`amount`, `rate`, `cost`, `costprice` and `unitcost` stop meaning selling price in the
planner only. The shared map used by other imports is unchanged in this project.
`amount` and `rate` become questions unless a maths check settles them. The cost names
map to `unit_cost` instead.

### Catalogue fields

The `products` destination gains `unit_cost`, `lead_time_days`, `moq`, `safety_stock` and
`reorder_point`, written to the existing `skus` columns. Blank means "not in this file"
and keeps the stored value, matching how `unit_price` behaves. All five follow the
number-column rule.

## The report

`_plan_one` and `_evaluate` add a `report`. All user-facing copy lives in the frontend,
keyed by these closed codes. Neither column labels nor AI output become instructions
or free text, so text inside a customer's file cannot shape what the agent says.

```
report: {
  status: ready | needs_answers | blocked | unusable,
  used:      [{column_id, label, field, source}],
  left_out:  [{column_id, label, reason, related_column_id?, fix?}],
  questions: [{id, kind, column_id?, samples, options: [{code, field?, patch?}], preselected}],
  notes:     [code]
}
```

- `source`: `saved | alias | contents | maths | ai | user`
- `reason`: `not_needed | personal_details | duplicate_of | mostly_blank |
  unreadable_values | unclear | not_stored_yet`
- `fix`: `{kind: action, code, field?, patch}` for a one-click fix, or
  `{kind: instruction, code}` for something the customer must change at source
- question `kind`: `column_meaning | date_order | new_items | period`

`samples` holds up to 3 cell values from the file, shown only to the signed-in user.
`personal_details` columns never carry samples. Unless the user maps one on purpose,
they are removed from the rows before import, so `source_columns` does not keep them,
and they are removed from both `columns` and `rows` before any AI call, including
`redacted_samples`.

An answer is a `patch` to the existing plan decision, so there is no new server state.
`_decision` gains `date_order`, `allow_new_skus` (`true` adds new items, `false` leaves
those rows out, `null` is unanswered), `skipped` (question ids), `remember`, `identity`
and `exclude_rows`. `/import/plan/preview` re-evaluates after each answer. AI suggestions
travel in the signed plan token, so preview gives the same questions without a new AI
call.

**Limits.** At most 5 questions per file, ordered: fields a destination requires,
then number columns, then the rest. Anything beyond the limit stays left out as
`unclear` and can be reviewed by hand. `date_order` and `new_items` are always asked
when they apply, because import cannot be correct without them.

**Status.** `needs_answers` means a question is open, and the Import button waits for
each one to be answered or skipped. `blocked` means something required is still missing
after that, such as any item identifier. `ready` means Import is available.

## Foundations (`import_layout._read`)

- **XLS:** sniff bytes rather than trust the extension. OLE2 goes to `xlrd` (new
  dependency); ZIP to openpyxl; HTML table exports to a bounded `html.parser` reader;
  plain text to the CSV path. Anything else gets a clear "save as .xlsx" message.
  Existing cell, column and size limits apply to all of them.
- **Encodings:** try UTF-8 with BOM, UTF-16 by BOM, then Windows-1252, with a warning
  on the last. Today non-UTF-8 CSVs fail.
- **Confirm:** `confirm_plan` runs `resolve_dates` for `sales`, and passes
  `allow_new_skus` only when the decision says so. It refuses unresolved ambiguous
  dates and unconfirmed new SKUs with a message that names the fix; preview reports
  the same conditions as questions.

## One door

`AddDataDialog` hosts the agent. The import buttons on Inventory, Products and SKUs open
it, and it replaces `ImportUploader` in onboarding and Integrations.

- It takes an optional `expected` value from the opening page, used only in the browser:
  matching cards come first, and if stock data arrives on the sales page, the card says
  so and imports it as stock. It never rejects a file.
- **`ImportModal` stays.** The "Prefer a template?" link on those three pages opens it
  unchanged, because it writes product-level fields the agent does not, and it holds the
  Single Product form. The template path is not removed.
- Files with the `retail_v2.0.` prefix keep their strict `v2Preview` / `v2Confirm` path,
  including returns.

**Parity needed before `ImportUploader` is removed:** saved formats and "remember this
format" (via `import_mapping_profiles`, extending its `kind` CHECK with a migration),
row exclusion (`exclude_rows`), sales identity (transaction / period), currency, manual
header-row override, multi-table workbooks, `retail_v2`. The old endpoints stay for API
compatibility.

## Next steps panel

`GET /onboarding/readiness` already evaluates milestones against real rows. The panel
reuses it and adds file-level notes ("this file had no dates, so we stored totals
only"). Nothing is marked done because a button was pressed.

## AI offer

When a file has unresolved questions and AI is off, an owner or admin sees an offer
that says exactly what the workspace's current sharing level would share. Accepting
calls `PolicyStore.configure` with `ai_enabled` and `ai_import_plan` on and every other
setting preserved, including the sharing level; this is already audited. The plan then
re-runs.

The offer is shown only when `ai_enabled` has never been set and the sharing level is
not `disabled`. That excludes workspaces that turned AI off on purpose, and pharma by
default, whose sharing level is `disabled`. Those admins can still use AI Settings.
Dismissal is remembered per viewer in browser storage.

## Failure behaviour

| Situation | Behaviour |
|---|---|
| AI off, slow or failing | Own checks continue; card notes AI was not used |
| A file cannot be read | That card explains; other files continue |
| Import fails partway | One transaction per file; nothing saved; rows named |
| Bad values in a number column | Rows listed; never coerced to zero |
| Report shape changed | Saved answers fail `_compatible`; agent asks again |
| Plan token expires (30 min) | Re-analyse and reapply the browser's decision |
| Page closed before import | Start again; nothing was saved |

## Security

RLS is unchanged and covers saved answers. Import stays limited to owner, admin and
analyst. No raw rows are persisted before confirm, and saved formats hold configuration
only. The AI payload still passes through `project_input`.

## Build stages

Each stage ships and is tested separately.

1. **Foundations** — date order, new item confirmation, XLS, encodings.
2. **Understanding** — `column_profiler`, longer aliases, catalogue fields, price
   aliases, kept confidence, number-column rule, personal details stripped.
3. **Report card** — `import_report`, card UI, questions, fixes, remembered answers.
4. **One door** — parity items, `AddDataDialog`, callers switched, template link.
5. **Next steps and AI offer.**

## Testing

Test-first at every stage.

- **pytest:** one failing test for each of the four problems; profiler signals; maths checks; number-column rule; report building; the 5-question limit;
  `_decision` patches; XLS, HTML-disguised XLS and encoding fixtures; AI off and on;
  personal details never reach `project_input`; RLS for saved plan formats.
- **Sample set:** made-up messy files shaped like real exports, committed under
  `backend/tests/fixtures/`, each with its expected mapping.
- **Real exports:** checked locally, never committed. Sai Balaji must still reconcile
  to 38,419 stock units and 28,923 net period units.
- **Vitest:** report card, question stepper, patches sent, dialog, expiry retry.
- **Browser pane:** one door from each import button, AI on and off, each file type.
  This stands in for a Playwright spec, because the end-to-end stack needs a seeded
  subscription and adds little over these checks for this flow.

**Pass mark:** across the sample set, zero number columns mapped wrongly, and an
average of 2 questions or fewer per file.

## Build baseline

The working tree holds uncommitted import work this design depends on, including
untracked `file_limits.py`, which `import_layout.py` now imports, and the
`resolve_dates` guard inside `import_rows`. Decision: snapshot that work on
`design/premium-minimal-pass-2` after a secrets and client-data check, then build on a
new branch cut from the snapshot. Nothing is pushed or merged.
