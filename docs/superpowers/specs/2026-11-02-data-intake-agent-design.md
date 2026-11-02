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

Three correctness problems must be fixed before every upload goes through this
path. All three come from reading the code; stage 1 reproduces each in a failing
test first.

1. **Silent date order.** `confirm_plan` never calls `resolve_dates`, so `_to_datetime`
   picks by format order: `03/04/2026` is day-first, but `03/04/2026 10:30` is
   month-first, because `%d/%m/%Y` precedes `%m/%d/%Y` and `%m/%d/%Y %H:%M` precedes
   `%d/%m/%Y %H:%M`.
2. **New SKU dead end.** `confirm_plan` calls `import_rows` without `allow_new_skus`,
   so a stock or sales file with unknown codes and no `products` destination raises
   "new SKU(s) require explicit creation review", and Smart Import has no such review.
3. **Weak price aliases.** `amount`, `rate`, `cost`, `costprice` and `unitcost` all
   alias to `price`, so a row total or a cost can be stored as a selling price.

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
for unconfirmed rows; PDF, scans or photos; cross-file joins; new catalogue fields
(pharma batch and expiry, electronics serial numbers), which show as
`not_stored_yet` until they exist; changing what the AI may see.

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
| Few repeating text values matching known locations | `warehouse` |
| Few repeating text values | `brand` / `category` / `channel` candidates |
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

`amount`, `rate`, `cost`, `costprice` and `unitcost` become **weak** aliases in the
planner only. The shared map used by other imports is unchanged in this project.

## The report

`_plan_one` and `_evaluate` add a `report`. All user-facing copy lives in the frontend,
keyed by these closed codes. Neither column labels nor AI output become instructions
or free text, so text inside a customer's file cannot shape what the agent says.

```
report: {
  status: ready | needs_answers | blocked | unusable,
  used:      [{column_id, label, field, source, confidence}],
  left_out:  [{column_id, label, reason, related_column_id?, fix?}],
  questions: [{id, kind, column_id?, samples, options: [{code, patch}], preselected}],
  new_items: {count, sample}
}
```

- `source`: `saved | alias | contents | maths | ai | user`
- `reason`: `not_needed | personal_details | duplicate_of | mostly_blank |
  unreadable_values | unclear | not_stored_yet`
- `fix`: `{kind: action, patch}` for a one-click fix, or `{kind: instruction, code}`
  for something the customer must change at source
- question `kind`: `column_meaning | date_order | new_items | period`

`samples` holds up to 3 cell values from the file, shown only to the signed-in user.
`personal_details` columns never carry samples. Their values are not stored, and they
are removed from `rows` before any AI call, including `redacted_samples`.

An answer is a `patch` to the existing plan decision, so there is no new server state.
`_decision` gains `date_order` and `allow_new_skus`, and `/import/plan/preview`
re-evaluates after each answer. Skipping removes the column from the mapping.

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

`AddDataDialog` hosts the agent and replaces `ImportModal` in Inventory, Products and
SKUs, and `ImportUploader` in onboarding and Integrations.

- It takes an optional `expected` hint from the opening page. A hint ranks candidates;
  it never rejects a file. If stock data arrives on the sales page, the card says so
  and imports it as stock.
- The template link stays. A filled template is a perfect file, raises no questions and
  needs no separate path. Files with the `retail_v2.0.` prefix keep their strict
  `v2Preview` / `v2Confirm` path, including returns.

**Parity needed before old uploaders are removed from the UI:** saved formats and
"remember this format" (via `import_mapping_profiles`, extending its `kind` CHECK with
a migration), row review (`review_rows`, `exclude_rows`), sales identity
(transaction / period), currency, manual header-row override, multi-table workbooks.
The old endpoints stay for API compatibility.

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
2. **Understanding** — `column_profiler`, longer aliases, weak aliases, kept
   confidence, number-column rule.
3. **Report card** — `import_report`, card UI, questions, fixes, remembered answers.
4. **One door** — parity items, `AddDataDialog`, callers switched, template link.
5. **Next steps and AI offer.**

## Testing

Test-first at every stage.

- **pytest:** one failing test for each of the three correctness problems; profiler
  signals; maths checks; number-column rule; report building; the 5-question limit;
  `_decision` patches; XLS, HTML-disguised XLS and encoding fixtures; AI off and on;
  personal details never reach `project_input`; RLS for saved plan formats.
- **Sample set:** made-up messy files shaped like real exports, committed under
  `backend/tests/fixtures/`, each with its expected mapping.
- **Real exports:** checked locally, never committed. Sai Balaji must still reconcile
  to 38,419 stock units and 28,923 net period units.
- **Vitest:** report card, question stepper, patches sent, dialog from every caller.
- **Playwright and Browser pane:** one door from each import button, AI on and off,
  each file type.

**Pass mark:** across the sample set, zero number columns mapped wrongly, and an
average of 2 questions or fewer per file.

## Build baseline

The working tree holds uncommitted import work this design depends on, including
untracked `file_limits.py`, which `import_layout.py` now imports. A branch cut from
HEAD would not have it, so that baseline has to be settled before stage 1.
