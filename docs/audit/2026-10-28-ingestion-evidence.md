# Ingestion remediation evidence

Date: 2026-10-28. Approved design and plan: adjacent production-readiness
documents. Workstream B, tasks 17–22; no customer database or source file modified.
Final review resumed on 2026-10-29.

## Implemented behaviors

- Numeric representation preserves scientific notation and accounting negatives.
  Boolean, nonfinite, malformed grouping, arbitrary text and percentages are not
  silently stripped into plausible quantities. INTEGER sales/returns reject
  fractions and int32 overflow. Supplied invalid sales money is a row error.
  Inherently ambiguous text such as `1,234` or `1.234` is refused instead of
  guessing. Typed numeric spreadsheet cells, canonical dot-decimal scientific
  notation, ungrouped values, and unambiguous mixed-separator formats remain
  usable. Invalid supplied catalogue prices and optional inventory quantities
  now raise row errors instead of silently becoming missing values or zero.
- Every `import_rows(kind="sales")` caller now uses the existing reviewed-date
  resolver. Ambiguous numeric dates require explicit order; numeric timestamps
  are supported; conflicting numeric date orders in one file are rejected.
  The signed review flow resolves selected dates to ISO before the shared import.
- Sales mapping errors abort before opening a write transaction. Currency
  mismatches and duplicate period totals abort the transaction, including any
  newly created SKUs. Real PostgreSQL regressions verify zero partial writes.
- File size, archive members, expanded bytes, 100:1 expansion ratio, sheet count,
  dimensions, row/column/cell counts and UTF-8 decoding are bounded. A shared
  validator covers legacy, reviewed and V2 CSV entry points. Workbook XML uses
  defusedxml, declared as a direct dependency, before openpyxl materialization.
  Entity declarations and sparse dimension bombs are rejected before loading.
  Preflight examines all XML parts, custom worksheet filenames, and individual
  sparse-cell coordinates, even when no dimension is declared. The potential
  materialized cell grid shares one workbook-wide budget across sheets.
- Unreviewed sales/inventory cannot invent catalogue entries. Analysis exposes
  capped new-SKU lists and total counts. Reviewed confirmation requires a strict
  `allow_new_skus: true` choice. Products import is explicit catalogue creation.
  The UI shows new codes, requires consent, and resets consent after mapping edits.
- Case variants resolve to the existing canonical SKU; existing collisions require
  repair. The tenant import lock spans lookup and creation. Product reimport
  preserves archived state. Low-level SKU creation requires explicit authority,
  including callers that bypass `import_rows`.
- Direct CSV duplicate/blank headers require the physical-column reviewed flow;
  extra cells cannot silently disappear beyond the header width.
  CSV normalization collisions and duplicate Excel headers also require that
  review, so a second physical column cannot overwrite the first in a row dict.

## RED → GREEN record

All production changes were preceded by behavior regressions in
`backend/tests/test_ingestion_readiness.py` or the uploader component test.

1. Initial parser/sales-boundary suite: 15 failed, 4 passed. Confirmed exponent,
   sign, truncation, invalid returns, ambiguous dates and premature writes.
   Two boundary fakes were tightened to fail explicitly if a write was reached;
   those failed for the intended boundary violation before implementation.
2. After parser/date changes, existing file/date tests plus new tests: 66 passed.
3. Resource and malformed-money regressions: 11 failed, 19 passed. After changes:
   77 passed including neighboring parser/date tests.
4. Cross-route resource tests: 3 failed, 1 passed. After sharing guards across
   legacy/reviewed/V2: 104 tests passed in the focused parser/layout/V2 set.
5. SKU regressions failed for missing case-safe resolver, implicit creation,
   archive reactivation and case fragmentation. After fixes: 40 new tests passed
   against real PostgreSQL, including explicit reviewed creation and rollback.
6. Low-level creation authority regression failed, then passed after enforcing
   the default deny rule. Wrapper case lookup regression failed, then passed.
7. Currency/period all-or-nothing regressions: both failed before targeted fixes.
8. XML entity preflight regression failed by reaching openpyxl; switched to
   defusedxml. Mixed date-order and duplicate-header regressions both failed
   before the final boundary fixes.
9. Uploader new-SKU consent test failed because no review existed; all 12 uploader
   tests passed after implementation (8.04 seconds).
10. Final review added eight failing numeric/optional-field regressions (with
    two typed-numeric controls already passing). They pass after conservative
    ambiguity rejection and strict optional-field mapping. The legacy unit test
    that expected guessed `1,200` was updated to the new explicit refusal.
11. Three workbook regressions failed before fixes: custom worksheet parts
    escaped inspection, and out-of-range sparse cells bypassed absent dimension
    declarations. After fixing preflight, 128 focused tests passed. A fourth
    failing regression then demonstrated per-sheet sparse grids bypassing the
    workbook-wide cell budget; aggregate grid accounting fixes that case.
12. Two direct-parser header-collision regressions failed before the normalized
    CSV and duplicate Excel header guards.

Existing fixture setup now passes explicit creation authority where the test is
about downstream forecasting/replay. HTTP replay tests register the catalogue
first. Reviewed confirmation fixtures explicitly consent. Currency and duplicate
period tests now assert atomic refusal instead of partial acceptance. Default-deny
tests retain absent/false consent. SQL/push fixtures and endpoints are owned and
verified by the security workstream.

## Verification

- Frontend `npm run typecheck`: PASS.
- Frontend `npm run lint`: PASS.
- `npm test -- src/components/integrations/ImportUploader.test.tsx`: 12 passed
  again after final review (10.99 seconds, 2026-10-29).
- Ruff over six ingestion source files and the new regression file: PASS.
- Mypy over six ingestion source files: `Success: no issues found in 6 source files`.
- Earlier broad integration run: 185 passed, 2 failed. Both failures were the
  known push fixtures expecting implicit catalogue creation; security updated
  those fixtures and the endpoint error mapping. The recorded follow-up log
  `2026-10-28-ingestion-integration.log` shows 189 passed (58.32 seconds).
- Final reviewed run: 187 passed, 1 existing dependency deprecation warning in
  75.37 seconds. It exercises thirteen files, including real PostgreSQL replay,
  confirmation atomicity, currency checks, upload endpoints and V2 flow. See
  `2026-10-28-ingestion-final.log`. Command from `backend/`:

  ```text
  uv run pytest -q tests/test_ingestion_readiness.py tests/test_file_import.py tests/test_import_date_review.py tests/test_import_layout.py tests/test_import_confirmation.py tests/test_import_analysis_api.py tests/test_v2_contracts.py tests/test_v2_upload_flow.py tests/test_sales_import_replay.py tests/test_sales_currency.py tests/test_zero_demand_import.py tests/test_upload_api_replay.py tests/test_integrations_hub_db.py --tb=short
  ```

- Final Ruff: `All checks passed!` for the six ingestion source files and new
  regression file. Final mypy: `Success: no issues found in 6 source files`.
- Scoped `git diff --check`: PASS.

## Remaining limitations and release gates

- Finding 19's ambiguity is handled by conservative refusal. A per-file numeric
  locale selector is not implemented; users must remove ambiguous grouping
  separators or provide typed numeric workbook cells. Decimal-quantity schema
  support remains a separate product/migration decision; the INTEGER sales
  contract refuses fractions rather than truncating them.
- Finding 7 is partially repaired here: malformed/partial sales uploads now fail
  atomically. A file can still omit entire periods with no malformed row.
  Forecast loader coverage handling must distinguish those unknown weeks from
  observed zero demand; that belongs to the primary ML workstream.
- Existing archived-SKU history may be imported but never silently reactivated.
  Catalogue activation remains an explicit product action.
- Private source connections must use the security workstream's explicit
  deployment allow-list. No connector should bypass the new catalogue checks.
- This evidence demonstrates implementation correctness, not real-client forecast
  accuracy, interval calibration, backup restore, credential rotation or a 9/10
  production-readiness rating.

## Backend CI type follow-up (2026-10-29)

The final full-backend type check exposed pre-existing typing errors outside the
original ingestion file set. Behavior-preserving repairs now cover seven files:

- `import_plan.py`: explicitly typed the normalized label-to-column mapping.
- `smart_import.py`: validated the dynamic field list at the Pydantic boundary
  instead of pretending computed strings have a statically known Literal type.
- `period_projection.py`: explicitly narrowed missing units before numeric
  conversion; missing units already returned unavailable through the exception
  path, and continue to do so.
- `roi.py`: declared the optional money-line value once, without redefining it.
- `sales_analytics.py`: corrected catalogue metadata typing to its actual three
  fields, including possibly unknown currency.
- `v2/event_registry.py`: narrowed the SQL INSERT's concrete CursorResult type
  before reading rowcount, without changing the SQL or deduplication behavior.
- `company_trends.py`: typed the heterogeneous no-history response dictionary.

The ROI review also found a substantive baseline bug. A real PostgreSQL
regression reported 20% forecast improvement despite no baseline observation
before the forecast origin. ROI had treated that absence as zero, then used
later observed weeks for the remainder of the horizon. ROI now reuses the same
baseline implementation as production accuracy, applies the requested ROI time
window, freezes each rule at its own forecast origin, excludes missing history,
and retains the caveat that late-import availability is not independently
verified. The test demonstrating use of the latest forecast now compares it
with a valid frozen baseline instead of a hindsight rolling baseline.

A second regression demonstrated that a perfect naive rule was wrongly
explained as insufficient history despite eight matched points. Relative
improvement stays unavailable, with the correct zero-error denominator reason.

Verification before the final perfect-baseline reason refinement: 70 affected
tests passed (30.12 seconds), covering ROI, period projections, smart import,
import plans and currencies. After all changes, scoped Ruff passes and mypy
reports `Success: no issues found in 7 source files`. No type ignores or runtime
fallbacks were added. Final targeted verification is recorded in
`2026-10-29-ingestion-types-final.log`: 22 passed, two dependency deprecation
warnings in 30.39 seconds. Final command from `backend/`:

```text
uv run pytest -q tests/test_roi_tiers.py tests/test_company_trends.py tests/test_v2_event_registry.py --tb=short
```
